import { AdminTabId, AppDatabase } from '../../types/epresensi';
import { formatTanggalID, getTodayISO, urutkanPegawai } from '../../lib/attendanceLogic';

interface DashboardOverviewProps {
  db: AppDatabase;
  onNavigate: (tab: AdminTabId) => void;
}

export function DashboardOverview({ db, onNavigate }: DashboardOverviewProps) {
  const today = getTodayISO(0);
  const activePegawai = urutkanPegawai(db.pegawai.filter((p) => p.aktif));
  const todayRecords = db.presensi.filter((r) => r.tanggal === today);
  const masukSet = new Set(todayRecords.filter((r) => r.jenis === 'Masuk').map((r) => r.nip));
  const hadirCount = todayRecords.filter((r) => r.status === 'Tepat waktu' || r.status === 'Terlambat').length;
  const telatCount = todayRecords.filter((r) => r.status === 'Terlambat').length;
  const absenCount = todayRecords.filter((r) => ['Izin', 'Sakit', 'Alpa'].includes(r.status)).length;
  const belumAbsen = activePegawai.filter((p) => !masukSet.has(p.nip));
  const waSiap = activePegawai.filter((p) => p.waAktif && p.noWa).length;
  const waTerkirim = db.waLogs.filter((l) => l.status === 'terkirim').length;

  return (
    <div className="space-y-6">
      {/* KPI strip */}
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-[#d8e2e0] bg-[#d8e2e0] lg:grid-cols-4">
        <div className="bg-white p-5">
          <p className="text-xs text-[#506663]">Pegawai Aktif</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#102624] tabular-nums">{activePegawai.length}</p>
          <p className="mt-1 text-xs text-[#506663]">{waSiap} nomor WA siap</p>
        </div>
        <div className="bg-white p-5">
          <p className="text-xs text-[#506663]">Hadir Hari Ini</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#15803d] tabular-nums">{hadirCount}</p>
          <p className="mt-1 text-xs text-[#506663]">{formatTanggalID(today)}</p>
        </div>
        <div className="bg-white p-5">
          <p className="text-xs text-[#506663]">Terlambat / Izin</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#b45309] tabular-nums">
            {telatCount} <span className="text-sm font-normal text-[#506663]">/ {absenCount}</span>
          </p>
          <p className="mt-1 text-xs text-[#506663]">{belumAbsen.length} belum presensi</p>
        </div>
        <div className="bg-white p-5">
          <p className="text-xs text-[#506663]">Notifikasi WA Terkirim</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-[#0f5e56] tabular-nums">{waTerkirim}</p>
          <p className="mt-1 text-xs text-[#506663]">{db.waLogs.filter((l) => l.status === 'antre').length} dalam antrean</p>
        </div>
      </div>

      {/* Main split */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Recent attendance */}
        <section className="lg:col-span-7 rounded-2xl border border-[#d8e2e0] bg-white">
          <div className="flex items-center justify-between border-b border-[#e8eeed] px-5 py-4">
            <h2 className="text-sm font-semibold text-[#102624]">Catatan Presensi Terbaru</h2>
            <button
              type="button"
              onClick={() => onNavigate('rekap')}
              className="text-xs font-medium text-[#0f5e56] hover:underline cursor-pointer"
            >
              Lihat semua rekap
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-xs text-[#506663]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Pegawai</th>
                  <th className="px-4 py-2.5 font-medium">Tanggal</th>
                  <th className="px-4 py-2.5 font-medium">Jam</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eeed]">
                {db.presensi.slice(0, 6).map((r) => (
                  <tr key={r.id} className="hover:bg-[#f9fbfa]">
                    <td className="px-5 py-3">
                      <div className="font-medium text-[#102624]">{r.nama}</div>
                      <div className="font-mono text-xs text-[#506663] tabular-nums">{r.nip}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#506663] tabular-nums whitespace-nowrap">{r.tanggal}</td>
                    <td className="px-4 py-3 font-mono text-xs text-[#102624] tabular-nums whitespace-nowrap">{r.jam}</td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <span
                        className={
                          r.status === 'Tepat waktu' || r.status === 'Pulang'
                            ? 'font-medium text-[#15803d]'
                            : r.status === 'Terlambat'
                              ? 'font-medium text-[#b45309]'
                              : r.status === 'Alpa'
                                ? 'font-medium text-[#b91c1c]'
                                : 'font-medium text-[#0369a1]'
                        }
                      >
                        {r.jenis} · {r.status}
                      </span>
                    </td>
                  </tr>
                ))}
                {db.presensi.length === 0 && (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-xs text-[#506663]">
                      Belum ada catatan presensi.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Belum absen & quick action */}
        <section className="lg:col-span-5 flex flex-col justify-between rounded-2xl border border-[#d8e2e0] bg-white">
          <div>
            <div className="flex items-center justify-between border-b border-[#e8eeed] px-5 py-4">
              <h2 className="text-sm font-semibold text-[#102624]">Belum Presensi Hari Ini</h2>
              <span className="font-mono text-xs text-[#506663] tabular-nums">{belumAbsen.length} orang</span>
            </div>
            <div className="divide-y divide-[#e8eeed]">
              {belumAbsen.slice(0, 5).map((p) => (
                <div key={p.nip} className="flex items-center justify-between px-5 py-3 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-[#102624]">{p.nama}</p>
                    <p className="truncate text-xs text-[#506663]">
                      Shift {p.shift} · {p.noWa ? `WA ${p.noWa}` : 'Belum ada nomor WA'}
                    </p>
                  </div>
                </div>
              ))}
              {belumAbsen.length === 0 && (
                <p className="px-5 py-8 text-center text-xs text-[#15803d]">
                  Seluruh pegawai aktif sudah tercatat presensi hari ini.
                </p>
              )}
            </div>
          </div>

          <div className="border-t border-[#e8eeed] bg-[#f9fbfa] px-5 py-4 rounded-b-2xl flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('whatsapp')}
              className="rounded-lg bg-[#0f5e56] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0d4f48] whitespace-nowrap cursor-pointer"
            >
              Kirim Pengingat WA
            </button>
            <button
              type="button"
              onClick={() => onNavigate('migrasi')}
              className="rounded-lg border border-[#d8e2e0] bg-white px-4 py-2 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
            >
              Buka Panduan Migrasi
            </button>
          </div>
        </section>
      </div>

      {/* Migration Readiness Checklist */}
      <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-[#102624]">Kesiapan Migrasi ke Supabase &amp; GitHub Pages</h2>
            <p className="mt-0.5 text-xs text-[#506663]">
              Daftar periksa komponen utama hasil migrasi dari Google Apps Script dan Google Sheets.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('migrasi')}
            className="text-xs font-semibold text-[#0f5e56] hover:underline cursor-pointer"
          >
            Salin SQL &amp; Deploy →
          </button>
        </div>
        <div className="mt-4 grid gap-4 border-t border-[#e8eeed] pt-4 sm:grid-cols-3 text-xs">
          <div>
            <p className="font-semibold text-[#102624]">1. Database PostgreSQL + RLS</p>
            <p className="mt-1 text-[#506663]">13 tabel, constraint foreign key, indeks, trigger anti-eskalasi role, dan private Storage bucket.</p>
          </div>
          <div>
            <p className="font-semibold text-[#102624]">2. Notifikasi WhatsApp Terjadwal</p>
            <p className="mt-1 text-[#506663]">Edge Function siap untuk Fonnte, Wablas, dan Meta Cloud API dengan token aman di Supabase Secrets.</p>
          </div>
          <div>
            <p className="font-semibold text-[#102624]">3. Deployment GitHub Pages</p>
            <p className="mt-1 text-[#506663]">Workflow GitHub Actions sudah disiapkan di .github/workflows/deploy-pages.yml.</p>
          </div>
        </div>
      </section>
    </div>
  );
}
