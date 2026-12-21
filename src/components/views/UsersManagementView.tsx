import { useState } from 'react';
import { UserPlus } from 'lucide-react';
import { AppDatabase, AppRole, UserProfile } from '../../types/epresensi';
import { generateSalt, normalisasiWA, sha256Salted } from '../../lib/attendanceLogic';
import { isSupabaseConfigured, supabase } from '../../lib/supabase';
import { ConfirmButton } from '../ConfirmButton';

interface UsersManagementViewProps {
  db: AppDatabase;
  currentUser: UserProfile;
  onSaveUser: (u: UserProfile, isEdit: boolean) => void;
  onDeleteUser: (id: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const ROLE_LABELS: Record<AppRole, string> = {
  superadmin: 'Superadmin',
  admin: 'Admin',
  operator: 'Operator',
  pegawai: 'Pegawai',
};

export function UsersManagementView({
  db,
  currentUser,
  onSaveUser,
  onDeleteUser,
  onNotify,
}: UsersManagementViewProps) {
  const [editId, setEditId] = useState('');
  const [email, setEmail] = useState('');
  const [nama, setNama] = useState('');
  const [role, setRole] = useState<AppRole>('operator');
  const [pegawaiNip, setPegawaiNip] = useState('');
  const [noWa, setNoWa] = useState('');
  const [password, setPassword] = useState('');
  const [aktif, setAktif] = useState(true);
  const [busy, setBusy] = useState(false);

  const canManageAdminRoles = currentUser.role === 'superadmin';

  const resetForm = () => {
    setEditId('');
    setEmail('');
    setNama('');
    setRole('operator');
    setPegawaiNip('');
    setNoWa('');
    setPassword('');
    setAktif(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !nama.trim()) {
      onNotify('Email dan nama lengkap wajib diisi.', 'error');
      return;
    }
    if (!editId && password.length < 8) {
      onNotify('Password akun baru minimal 8 karakter.', 'error');
      return;
    }
    if (editId && password && password.length < 8) {
      onNotify('Password baru minimal 8 karakter.', 'error');
      return;
    }
    if (!canManageAdminRoles && (role === 'superadmin' || role === 'admin')) {
      onNotify('Hanya superadmin yang dapat menetapkan peran admin atau superadmin.', 'error');
      return;
    }

    setBusy(true);
    try {
      const normWa = normalisasiWA(noWa);

      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.functions.invoke('admin-manage-user', {
          body: {
            action: editId ? 'update' : 'create',
            payload: {
              id: editId || undefined,
              email: cleanEmail,
              password: password || undefined,
              nama: nama.trim(),
              role,
              pegawai_nip: pegawaiNip || null,
              no_wa: normWa || null,
              aktif,
            },
          },
        });
        if (error) throw new Error(error.message);
      }

      const existing = db.users.find((u) => u.id === editId);
      if (!editId && db.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        throw new Error('Email sudah terdaftar.');
      }

      let salt = existing?.passwordSalt;
      let hash = existing?.passwordHash;
      if (password) {
        salt = generateSalt();
        hash = await sha256Salted(password, salt);
      }

      onSaveUser(
        {
          id: editId || crypto.randomUUID(),
          email: cleanEmail,
          nama: nama.trim(),
          role,
          pegawaiNip,
          noWa: normWa,
          aktif,
          lastLogin: existing?.lastLogin,
          passwordSalt: salt,
          passwordHash: hash,
        },
        Boolean(editId),
      );
      resetForm();
      onNotify('Akun pengguna berhasil disimpan.', 'success');
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Form User */}
      <form onSubmit={handleSubmit} className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-[#e8eeed] pb-4">
          <h2 className="text-sm font-semibold text-[#102624]">
            {editId ? 'Ubah Akun Pengguna' : 'Tambah Pengguna Baru'}
          </h2>
          <span className="text-xs text-[#506663]">
            Peran Anda: <span className="font-medium text-[#102624]">{ROLE_LABELS[currentUser.role]}</span>
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <input
            type="email"
            required
            readOnly={Boolean(editId)}
            placeholder="Email login"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm read-only:bg-[#f4f7f6] focus:border-[#0f5e56] focus:outline-none"
          />
          <input
            type="text"
            required
            placeholder="Nama lengkap"
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as AppRole)}
            className="rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          >
            <option value="operator">Operator (Presensi &amp; Kirim WA)</option>
            <option value="pegawai">Pegawai (Lihat Riwayat Pribadi)</option>
            {canManageAdminRoles && <option value="admin">Admin (Kelola Data Instansi)</option>}
            {canManageAdminRoles && <option value="superadmin">Superadmin (Akses Penuh &amp; Lisensi)</option>}
          </select>
          <select
            value={pegawaiNip}
            onChange={(e) => setPegawaiNip(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          >
            <option value="">Tautkan ke NIP Pegawai (opsional)</option>
            {db.pegawai.map((p) => (
              <option key={p.nip} value={p.nip}>
                {p.nama} ({p.nip})
              </option>
            ))}
          </select>
          <input
            type="tel"
            placeholder="No. WhatsApp (opsional)"
            value={noWa}
            onChange={(e) => setNoWa(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <input
            type="password"
            placeholder={editId ? 'Password baru (kosongkan jika tetap)' : 'Password (min. 8 karakter)'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-[#102624] cursor-pointer">
            <input
              type="checkbox"
              checked={aktif}
              onChange={(e) => setAktif(e.target.checked)}
              className="accent-[#0f5e56]"
            />
            Akun aktif (diizinkan masuk)
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-[#d8e2e0] bg-white px-4 py-2 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f5e56] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0d4f48] disabled:opacity-50 cursor-pointer"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {editId ? 'Simpan Perubahan' : 'Tambah Pengguna'}
            </button>
          </div>
        </div>
      </form>

      {/* Users Table */}
      <section className="rounded-2xl border border-[#d8e2e0] bg-white">
        <div className="border-b border-[#e8eeed] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#102624]">Daftar Akun Pengguna ({db.users.length})</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-xs text-[#506663]">
              <tr>
                <th className="px-5 py-2.5 font-medium">Nama &amp; Email</th>
                <th className="px-4 py-2.5 font-medium">Peran</th>
                <th className="px-4 py-2.5 font-medium">NIP Tertaut</th>
                <th className="px-4 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8eeed]">
              {db.users.map((u) => {
                const isSelf = u.id === currentUser.id;
                return (
                  <tr key={u.id} className="hover:bg-[#f9fbfa]">
                    <td className="px-5 py-3">
                      <div className="font-medium text-[#102624]">
                        {u.nama} {isSelf && <span className="text-xs text-[#0f5e56]">· Anda</span>}
                      </div>
                      <div className="text-xs text-[#506663]">{u.email}</div>
                    </td>
                    <td className="px-4 py-3 text-xs font-medium text-[#102624] whitespace-nowrap">
                      {ROLE_LABELS[u.role]}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#506663] tabular-nums whitespace-nowrap">
                      {u.pegawaiNip || '-'}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <span className={u.aktif ? 'font-medium text-[#15803d]' : 'font-medium text-[#b91c1c]'}>
                        {u.aktif ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditId(u.id);
                            setEmail(u.email);
                            setNama(u.nama);
                            setRole(u.role);
                            setPegawaiNip(u.pegawaiNip);
                            setNoWa(u.noWa);
                            setAktif(u.aktif);
                            setPassword('');
                          }}
                          className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
                        >
                          Edit
                        </button>
                        {!isSelf && canManageAdminRoles && (
                          <ConfirmButton
                            label="Hapus"
                            onConfirm={() => {
                              onDeleteUser(u.id);
                              onNotify('Akun pengguna dihapus.', 'info');
                            }}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Permission Matrix */}
      <section className="rounded-2xl border border-[#d8e2e0] bg-white">
        <div className="border-b border-[#e8eeed] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#102624]">Matriks Hak Akses (Ditegakkan oleh Supabase RLS)</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-[#506663]">
              <tr>
                <th className="px-5 py-2.5 font-medium">Akses Modul</th>
                <th className="px-4 py-2.5 font-medium">Superadmin</th>
                <th className="px-4 py-2.5 font-medium">Admin</th>
                <th className="px-4 py-2.5 font-medium">Operator</th>
                <th className="px-4 py-2.5 font-medium">Pegawai</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8eeed] text-[#102624]">
              {[
                ['Kelola Lisensi & Ubah Role Akun', 'Ya', 'Tidak', 'Tidak', 'Tidak'],
                ['Kelola Pegawai, Jadwal, Lokasi, Tukin', 'Ya', 'Ya', 'Baca saja', 'Pribadi'],
                ['Atur / Hapus Kehadiran & Unduh Rekap', 'Ya', 'Ya', 'Tambah/Lihat', 'Pribadi'],
                ['Kirim Notifikasi WhatsApp & Lihat Log', 'Ya', 'Ya', 'Ya', 'Tidak'],
                ['Lihat Audit Log Keamanan', 'Ya', 'Ya', 'Tidak', 'Tidak'],
              ].map((row) => (
                <tr key={row[0]}>
                  <td className="px-5 py-2.5 font-medium">{row[0]}</td>
                  {row.slice(1).map((cell, i) => (
                    <td key={i} className={`px-4 py-2.5 ${cell === 'Ya' ? 'text-[#15803d] font-medium' : 'text-[#506663]'}`}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Audit Log */}
      <section className="rounded-2xl border border-[#d8e2e0] bg-white">
        <div className="border-b border-[#e8eeed] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#102624]">Audit Log Aktivitas</h2>
        </div>
        <div className="divide-y divide-[#e8eeed] max-h-72 overflow-y-auto">
          {db.auditLogs.slice(0, 20).map((a) => (
            <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-xs">
              <div>
                <span className="font-medium text-[#102624]">{a.actorNama}</span>
                <span className="mx-1.5 text-[#506663]">·</span>
                <span className="font-mono text-[#0f5e56]">{a.aksi}</span>
                {a.target && <span className="ml-1.5 text-[#506663]">({a.target})</span>}
                {a.detail && <p className="mt-0.5 text-[#506663]">{a.detail}</p>}
              </div>
              <span className="font-mono text-[#506663] tabular-nums">
                {a.createdAt.slice(0, 19).replace('T', ' ')}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
