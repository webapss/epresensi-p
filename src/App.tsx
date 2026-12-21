import { useEffect, useState } from 'react';
import {
  AdminTabId,
  AppDatabase,
  HariLibur,
  InstansiSettings,
  JadwalSemua,
  LisensiItem,
  LokasiTitik,
  Pegawai,
  PresensiRecord,
  StatusPresensi,
  TukinItem,
  UserProfile,
  WaLogItem,
  WaSettings,
  WaTemplate,
} from './types/epresensi';
import { loadDatabase, saveDatabase } from './lib/store';
import { ABSEN_STATUS, formatTanggalID, renderWaTemplate } from './lib/attendanceLogic';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { KioskView } from './components/KioskView';
import { AuthPanel } from './components/AuthPanel';
import { AdminLayout } from './components/AdminLayout';
import { DashboardOverview } from './components/views/DashboardOverview';
import { EmployeesView } from './components/views/EmployeesView';
import { WhatsAppDashboard } from './components/views/WhatsAppDashboard';
import { UsersManagementView } from './components/views/UsersManagementView';
import { AttendanceRecapView } from './components/views/AttendanceRecapView';
import { ScheduleView } from './components/views/ScheduleView';
import { LocationView } from './components/views/LocationView';
import { TukinView } from './components/views/TukinView';
import { IdentityAndLicenseView } from './components/views/IdentityAndLicenseView';
import { MigrationGuideView } from './components/views/MigrationGuideView';

type Mode = 'kiosk' | 'login' | 'admin' | 'public_migration';

interface ToastState {
  msg: string;
  tone: 'info' | 'success' | 'error';
}

export default function App() {
  const [db, setDb] = useState<AppDatabase>(() => loadDatabase());
  const [mode, setMode] = useState<Mode>('kiosk');
  const [activeTab, setActiveTab] = useState<AdminTabId>('overview');
  // Active session disimpan di memori React (bukan localStorage) demi keamanan sesi
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    saveDatabase(db);
  }, [db]);

  useEffect(() => {
    if (!toast?.msg) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const notify = (msg: string, tone: 'info' | 'success' | 'error' = 'info') => {
    if (!msg) return setToast(null);
    setToast({ msg, tone });
  };

  const appendAudit = (prev: AppDatabase, aksi: string, target: string, detail: string) => [
    {
      id: crypto.randomUUID(),
      actorNama: currentUser?.nama || 'Kiosk / Sistem',
      aksi,
      target,
      detail,
      createdAt: new Date().toISOString(),
    },
    ...prev.auditLogs,
  ].slice(0, 100);

  const handleRecordAttendance = (
    record: PresensiRecord,
    waPayload?: { pegawai: Pegawai; kategori: string; pesan: string },
  ) => {
    setDb((prev) => {
      const nextWaLogs: WaLogItem[] = waPayload
        ? [
            {
              id: crypto.randomUUID(),
              pegawaiNip: waPayload.pegawai.nip,
              namaPenerima: waPayload.pegawai.nama,
              noWa: waPayload.pegawai.noWa,
              kategori: waPayload.kategori,
              pesan: waPayload.pesan,
              status: 'antre',
              provider: prev.waSettings.provider,
              errorDetail: isSupabaseConfigured
                ? 'Menunggu Edge Function send-wa-notification.'
                : 'Masuk antrean lokal — buka menu Notifikasi WA untuk mengirim.',
              createdAt: new Date().toISOString(),
            },
            ...prev.waLogs,
          ]
        : prev.waLogs;

      return {
        ...prev,
        presensi: [record, ...prev.presensi],
        waLogs: nextWaLogs,
      };
    });
  };

  const handleSavePegawai = (emp: Pegawai, nipLama: string) => {
    setDb((prev) => {
      const existsIdx = prev.pegawai.findIndex((p) => p.nip === nipLama);
      const nextPegawai =
        existsIdx >= 0
          ? prev.pegawai.map((p, i) => (i === existsIdx ? emp : p))
          : [...prev.pegawai, emp];
      return {
        ...prev,
        pegawai: nextPegawai,
        auditLogs: appendAudit(prev, nipLama ? 'ubah_pegawai' : 'tambah_pegawai', emp.nip, emp.nama),
      };
    });
  };

  const handleDeletePegawai = (nip: string) => {
    setDb((prev) => ({
      ...prev,
      pegawai: prev.pegawai.filter((p) => p.nip !== nip),
      auditLogs: appendAudit(prev, 'hapus_pegawai', nip, 'Menghapus data pegawai.'),
    }));
  };

  const handleImportPegawai = (list: Pegawai[]) => {
    let tambah = 0;
    let ubah = 0;
    let gagal = 0;
    setDb((prev) => {
      const next = [...prev.pegawai];
      list.forEach((item) => {
        if (!/^\d{5,20}$/.test(item.nip) || !item.nama) {
          gagal++;
          return;
        }
        const i = next.findIndex((p) => p.nip === item.nip);
        if (i >= 0) {
          next[i] = {
            ...next[i],
            nama: item.nama || next[i].nama,
            jabatan: item.jabatan || next[i].jabatan,
            statusKepegawaian: item.statusKepegawaian || next[i].statusKepegawaian,
            jenisPtk: item.jenisPtk || next[i].jenisPtk,
            golongan: item.golongan || next[i].golongan,
            shift: item.shift || next[i].shift,
            noWa: item.noWa || next[i].noWa,
          };
          ubah++;
        } else {
          next.push(item);
          tambah++;
        }
      });
      return {
        ...prev,
        pegawai: next,
        auditLogs: appendAudit(prev, 'impor_pegawai', 'Excel/JSON', `${tambah} ditambah, ${ubah} diperbarui, ${gagal} dilewati.`),
      };
    });
    return { tambah, ubah, gagal };
  };

  const handleOverrideAttendance = (payload: {
    tanggal: string;
    nip: string;
    status: StatusPresensi;
    masuk: string;
    pulang: string;
    suratDataUrl?: string;
  }) => {
    setDb((prev) => {
      const peg = prev.pegawai.find((p) => p.nip === payload.nip);
      if (!peg) return prev;
      const isAbsen = (ABSEN_STATUS as readonly string[]).includes(payload.status);
      const filtered = prev.presensi.filter(
        (r) => !(r.tanggal === payload.tanggal && r.nip === payload.nip),
      );
      const added: PresensiRecord[] = [
        {
          id: crypto.randomUUID(),
          tanggal: payload.tanggal,
          jam: isAbsen ? '-' : `${payload.masuk}:00`,
          nip: peg.nip,
          nama: peg.nama,
          jenis: 'Masuk',
          status: payload.status,
          suratDataUrl: isAbsen && payload.status !== 'Alpa' ? payload.suratDataUrl : undefined,
          sumber: 'admin',
        },
      ];
      if (!isAbsen && payload.pulang) {
        added.push({
          id: crypto.randomUUID(),
          tanggal: payload.tanggal,
          jam: `${payload.pulang}:00`,
          nip: peg.nip,
          nama: peg.nama,
          jenis: 'Pulang',
          status: 'Pulang',
          sumber: 'admin',
        });
      }

      let nextWaLogs = prev.waLogs;
      if (isAbsen && prev.waSettings.autoAbsen && peg.waAktif && peg.noWa) {
        const tpl = prev.waTemplates.find((t) => t.kode === 'absen');
        if (tpl) {
          nextWaLogs = [
            {
              id: crypto.randomUUID(),
              pegawaiNip: peg.nip,
              namaPenerima: peg.nama,
              noWa: peg.noWa,
              kategori: 'absen',
              pesan: renderWaTemplate(tpl.isiPesan, {
                nama: peg.nama,
                nip: peg.nip,
                tanggal: formatTanggalID(payload.tanggal),
                jam: '-',
                jenis: 'Masuk',
                status: payload.status,
                sekolah: prev.instansi.nama,
              }),
              status: 'antre',
              provider: prev.waSettings.provider,
              createdAt: new Date().toISOString(),
            },
            ...prev.waLogs,
          ];
        }
      }

      return {
        ...prev,
        presensi: [...added, ...filtered],
        waLogs: nextWaLogs,
        auditLogs: appendAudit(prev, 'atur_presensi', `${payload.tanggal} / ${peg.nip}`, `Ubah status menjadi ${payload.status}.`),
      };
    });
  };

  const handleDeleteAttendance = (tanggal: string, nip: string, hanyaPulang: boolean) => {
    setDb((prev) => ({
      ...prev,
      presensi: prev.presensi.filter(
        (r) => !(r.tanggal === tanggal && r.nip === nip && (!hanyaPulang || r.jenis === 'Pulang')),
      ),
      auditLogs: appendAudit(
        prev,
        hanyaPulang ? 'reset_pulang' : 'hapus_presensi',
        `${tanggal} / ${nip}`,
        hanyaPulang ? 'Mereset absen pulang.' : 'Menghapus catatan kehadiran.',
      ),
    }));
  };

  const handleSaveUser = (user: UserProfile, isEdit: boolean) => {
    setDb((prev) => ({
      ...prev,
      users: isEdit ? prev.users.map((u) => (u.id === user.id ? user : u)) : [...prev.users, user],
      auditLogs: appendAudit(prev, isEdit ? 'ubah_user' : 'tambah_user', user.email, `Peran: ${user.role}`),
    }));
  };

  const handleDeleteUser = (id: string) => {
    setDb((prev) => ({
      ...prev,
      users: prev.users.filter((u) => u.id !== id),
      auditLogs: appendAudit(prev, 'hapus_user', id, 'Menghapus akun pengguna.'),
    }));
  };

  const handleLogout = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    setCurrentUser(null);
    setMode('kiosk');
  };

  const openAdminArea = () => {
    if (currentUser) {
      setMode('admin');
    } else {
      setMode('login');
    }
  };

  // Top bar for non-admin public views (3-zone contract)
  const renderPublicHeader = () => (
    <header className="sticky top-0 z-30 border-b border-[#d8e2e0] bg-white no-print">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6">
        <button
          type="button"
          onClick={() => setMode('kiosk')}
          className="text-lg font-bold tracking-tight text-[#102624] whitespace-nowrap shrink-0 cursor-pointer"
        >
          e-Presensi
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#506663]">
          <button
            type="button"
            onClick={() => setMode('kiosk')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              mode === 'kiosk' ? 'text-[#0f5e56]' : 'hover:text-[#102624]'
            }`}
          >
            Kiosk
          </button>
          <button
            type="button"
            onClick={() => setMode('public_migration')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              mode === 'public_migration' ? 'text-[#0f5e56]' : 'hover:text-[#102624]'
            }`}
          >
            Panduan Migrasi
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('whatsapp');
              openAdminArea();
            }}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#102624] cursor-pointer"
          >
            Notifikasi WA
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('users');
              openAdminArea();
            }}
            className="whitespace-nowrap shrink-0 transition-colors hover:text-[#102624] cursor-pointer"
          >
            Manajemen User
          </button>
        </nav>

        <button
          type="button"
          onClick={openAdminArea}
          className="rounded-lg bg-[#0f5e56] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#0d4f48] whitespace-nowrap shrink-0 cursor-pointer"
        >
          {currentUser ? 'Dashboard Admin' : 'Masuk Admin'}
        </button>
      </div>
    </header>
  );

  return (
    <div className="min-h-screen bg-[#f4f7f6] text-[#102624]">
      {/* Global feedback banner */}
      {toast?.msg && (
        <div className="fixed bottom-4 left-4 right-4 z-50 mx-auto max-w-lg no-print">
          <div
            role="status"
            onClick={() => setToast(null)}
            className={`cursor-pointer rounded-xl border px-4 py-3 text-xs font-medium shadow-sm ${
              toast.tone === 'error'
                ? 'border-red-200 bg-red-50 text-red-900'
                : toast.tone === 'success'
                  ? 'border-[#b8d8d4] bg-[#edf5f4] text-[#0b423c]'
                  : 'border-[#d8e2e0] bg-white text-[#102624]'
            }`}
          >
            {toast.msg}
          </div>
        </div>
      )}

      {mode === 'admin' && currentUser ? (
        <AdminLayout
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          instansiNama={db.instansi.nama}
          currentUser={currentUser}
          onOpenKiosk={() => setMode('kiosk')}
          onLogout={handleLogout}
        >
          {activeTab === 'overview' && <DashboardOverview db={db} onNavigate={setActiveTab} />}
          {activeTab === 'pegawai' && (
            <EmployeesView
              db={db}
              onSavePegawai={handleSavePegawai}
              onDeletePegawai={handleDeletePegawai}
              onImportPegawai={handleImportPegawai}
              onNotify={notify}
            />
          )}
          {activeTab === 'whatsapp' && (
            <WhatsAppDashboard
              db={db}
              onUpdateWaSettings={(waSettings: WaSettings) => setDb((prev) => ({ ...prev, waSettings }))}
              onUpdateWaTemplate={(tpl: WaTemplate) =>
                setDb((prev) => ({
                  ...prev,
                  waTemplates: prev.waTemplates.map((t) => (t.kode === tpl.kode ? tpl : t)),
                }))
              }
              onAppendWaLogs={(logs: WaLogItem[]) =>
                setDb((prev) => ({ ...prev, waLogs: [...logs, ...prev.waLogs].slice(0, 300) }))
              }
              onNotify={notify}
            />
          )}
          {activeTab === 'users' && (
            <UsersManagementView
              db={db}
              currentUser={currentUser}
              onSaveUser={handleSaveUser}
              onDeleteUser={handleDeleteUser}
              onNotify={notify}
            />
          )}
          {activeTab === 'rekap' && (
            <AttendanceRecapView
              db={db}
              onOverrideAttendance={handleOverrideAttendance}
              onDeleteAttendance={handleDeleteAttendance}
              onNotify={notify}
            />
          )}
          {activeTab === 'jadwal' && (
            <ScheduleView
              db={db}
              onSaveJadwal={(jadwal: JadwalSemua) =>
                setDb((prev) => ({
                  ...prev,
                  jadwal,
                  auditLogs: appendAudit(prev, 'ubah_jadwal', 'Jadwal 3 Shift', 'Jadwal presensi diperbarui.'),
                }))
              }
              onSaveLibur={(libur: HariLibur[]) => setDb((prev) => ({ ...prev, libur }))}
              onNotify={notify}
            />
          )}
          {activeTab === 'lokasi' && (
            <LocationView
              db={db}
              onSaveLokasi={(lokasi: LokasiTitik[]) =>
                setDb((prev) => ({
                  ...prev,
                  lokasi,
                  auditLogs: appendAudit(prev, 'ubah_lokasi', 'Geofencing', 'Titik lokasi presensi diperbarui.'),
                }))
              }
              onNotify={notify}
            />
          )}
          {activeTab === 'tukin' && (
            <TukinView
              db={db}
              onSaveTukin={(item: TukinItem) =>
                setDb((prev) => ({
                  ...prev,
                  tukin: [
                    ...prev.tukin.filter((t) => !(t.bulan === item.bulan && t.nip === item.nip)),
                    item,
                  ],
                }))
              }
              onDeleteTukin={(bulan, nip) =>
                setDb((prev) => ({
                  ...prev,
                  tukin: prev.tukin.filter((t) => !(t.bulan === bulan && t.nip === nip)),
                }))
              }
              onNotify={notify}
            />
          )}
          {activeTab === 'identitas' && (
            <IdentityAndLicenseView
              db={db}
              currentUser={currentUser}
              onSaveInstansi={(instansi: InstansiSettings) => setDb((prev) => ({ ...prev, instansi }))}
              onSaveLisensi={(lisensi: LisensiItem[]) => setDb((prev) => ({ ...prev, lisensi }))}
              onNotify={notify}
            />
          )}
          {activeTab === 'migrasi' && (
            <MigrationGuideView
              onImportLegacyPegawai={handleImportPegawai}
              onNotify={notify}
            />
          )}
        </AdminLayout>
      ) : (
        <>
          {renderPublicHeader()}
          {mode === 'kiosk' && (
            <KioskView
              db={db}
              onRecordAttendance={handleRecordAttendance}
              onNotify={notify}
              onOpenAdmin={openAdminArea}
              onOpenMigration={() => setMode('public_migration')}
            />
          )}
          {mode === 'login' && (
            <AuthPanel
              existingUsers={db.users}
              onAuthenticated={(user, updatedUsers) => {
                if (updatedUsers) {
                  setDb((prev) => ({
                    ...prev,
                    users: updatedUsers,
                    auditLogs: appendAudit(prev, 'setup_superadmin', user.email, 'Membuat akun superadmin pertama.'),
                  }));
                }
                setCurrentUser(user);
                setMode('admin');
              }}
              onCancel={() => setMode('kiosk')}
              onNotify={notify}
            />
          )}
          {mode === 'public_migration' && (
            <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
              <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[#102624]">
                    Panduan Migrasi e-Presensi
                  </h1>
                  <p className="mt-1 text-sm text-[#506663]">
                    Langkah lengkap migrasi aman dari Apps Script &amp; Google Sheets ke Supabase + GitHub Pages.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMode('kiosk')}
                  className="rounded-lg border border-[#d8e2e0] bg-white px-4 py-2 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
                >
                  Kembali ke Kiosk
                </button>
              </div>
              <MigrationGuideView onNotify={notify} />
            </main>
          )}
          <footer className="border-t border-[#e8eeed] bg-white py-5 mt-12 no-print">
            <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 sm:px-6 text-xs text-[#506663]">
              <span>{db.instansi.nama} · e-Presensi Pegawai</span>
              <span>Arsitektur Supabase PostgreSQL, RLS, Edge Functions &amp; GitHub Pages</span>
            </div>
          </footer>
        </>
      )}
    </div>
  );
}
