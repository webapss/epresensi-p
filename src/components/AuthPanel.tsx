import { useState } from 'react';
import { ArrowLeft, KeyRound, ShieldCheck } from 'lucide-react';
import { UserProfile } from '../types/epresensi';
import { generateSalt, sha256Salted } from '../lib/attendanceLogic';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface AuthPanelProps {
  existingUsers: UserProfile[];
  onAuthenticated: (user: UserProfile, updatedUsers?: UserProfile[]) => void;
  onCancel: () => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function AuthPanel({
  existingUsers,
  onAuthenticated,
  onCancel,
  onNotify,
}: AuthPanelProps) {
  const needsFirstRunSetup = !isSupabaseConfigured && existingUsers.length === 0;
  const [email, setEmail] = useState('');
  const [nama, setNama] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        throw new Error('Lengkapi email/username dan password.');
      }

      // 1. Live Supabase Auth mode
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw new Error(error.message);
        const { data: profile } = await supabase
          .from('profiles')
          .select('id, email, nama, role, pegawai_nip, no_wa, aktif')
          .eq('id', data.user.id)
          .single();
        if (!profile || !profile.aktif) {
          await supabase.auth.signOut();
          throw new Error('Akun tidak aktif atau belum memiliki profil.');
        }
        onAuthenticated({
          id: profile.id,
          email: profile.email || cleanEmail,
          nama: profile.nama,
          role: profile.role,
          pegawaiNip: profile.pegawai_nip || '',
          noWa: profile.no_wa || '',
          aktif: profile.aktif,
          lastLogin: new Date().toISOString(),
        });
        return;
      }

      // 2. First-run local preview setup (no hardcoded password!)
      if (needsFirstRunSetup) {
        if (!nama.trim() || password.length < 8) {
          throw new Error('Nama lengkap wajib diisi dan password minimal 8 karakter.');
        }
        const salt = generateSalt();
        const hash = await sha256Salted(password, salt);
        const newSuper: UserProfile = {
          id: crypto.randomUUID(),
          email: cleanEmail,
          nama: nama.trim(),
          role: 'superadmin',
          pegawaiNip: '',
          noWa: '',
          aktif: true,
          lastLogin: new Date().toISOString(),
          passwordSalt: salt,
          passwordHash: hash,
        };
        onAuthenticated(newSuper, [newSuper]);
        onNotify('Akun Superadmin lokal berhasil dibuat. Anda sekarang masuk ke dashboard.', 'success');
        return;
      }

      // 3. Subsequent local preview login verified against salted SHA-256 hash
      const found = existingUsers.find((u) => u.email.toLowerCase() === cleanEmail);
      if (!found || !found.aktif || !found.passwordHash || !found.passwordSalt) {
        throw new Error('Akun tidak ditemukan, nonaktif, atau belum memiliki password.');
      }
      const computed = await sha256Salted(password, found.passwordSalt);
      if (computed !== found.passwordHash) {
        throw new Error('Email atau password salah.');
      }
      onAuthenticated({ ...found, lastLogin: new Date().toISOString() });
    } catch (err) {
      onNotify((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md px-4 py-14">
      <div className="rounded-2xl border border-[#d8e2e0] bg-white p-7 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-medium text-[#0f5e56]">
          <ShieldCheck className="h-4 w-4" />
          <span>{isSupabaseConfigured ? 'Supabase Auth' : 'Autentikasi Aman · Mode Pratinjau'}</span>
        </div>
        <h1 className="mt-2 text-xl font-semibold text-[#102624]">
          {needsFirstRunSetup ? 'Buat Akun Superadmin Pertama' : 'Masuk Dashboard Admin'}
        </h1>
        <p className="mt-1.5 text-xs leading-relaxed text-[#506663]">
          {needsFirstRunSetup
            ? 'Tidak ada password bawaan di kode. Buat akun superadmin lokal pertama Anda (password di-hash dengan salt acak). Saat terhubung ke Supabase, halaman ini otomatis memakai Supabase Auth.'
            : isSupabaseConfigured
              ? 'Masuk menggunakan email dan password akun Supabase Anda.'
              : 'Masuk dengan akun administrator yang telah Anda daftarkan pada perangkat ini.'}
        </p>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {needsFirstRunSetup && (
            <div>
              <label htmlFor="auth-nama" className="block text-xs font-medium text-[#102624]">
                Nama Lengkap
              </label>
              <input
                id="auth-nama"
                type="text"
                required
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                placeholder="Contoh: Drs. Hendra Kusuma"
                className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2.5 text-sm focus:border-[#0f5e56] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#102624]">
              Email Administrator
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoCapitalize="none"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@sekolah.sch.id"
              className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2.5 text-sm focus:border-[#0f5e56] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="auth-pass" className="block text-xs font-medium text-[#102624]">
              Password {needsFirstRunSetup ? '(min. 8 karakter)' : ''}
            </label>
            <input
              id="auth-pass"
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={needsFirstRunSetup ? 'Buat password kuat' : 'Masukkan password'}
              className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2.5 text-sm focus:border-[#0f5e56] focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#0f5e56] py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#0d4f48] disabled:opacity-60 cursor-pointer"
          >
            <KeyRound className="h-4 w-4" />
            {busy ? 'Memverifikasi...' : needsFirstRunSetup ? 'Simpan & Masuk Dashboard' : 'Masuk'}
          </button>
        </form>

        <button
          type="button"
          onClick={onCancel}
          className="mt-5 inline-flex items-center gap-1.5 text-xs font-medium text-[#506663] hover:text-[#102624] cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Kembali ke Kiosk Presensi
        </button>
      </div>
    </div>
  );
}
