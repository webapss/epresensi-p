import { useState } from 'react';
import { AppDatabase, InstansiSettings, LisensiItem, UserProfile } from '../../types/epresensi';
import { generateSalt, sha256Salted } from '../../lib/attendanceLogic';
import { exportDatabaseBackupJson } from '../../lib/exporters';
import { ConfirmButton } from '../ConfirmButton';

interface IdentityAndLicenseViewProps {
  db: AppDatabase;
  currentUser: UserProfile;
  onSaveInstansi: (instansi: InstansiSettings) => void;
  onSaveLisensi: (list: LisensiItem[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function IdentityAndLicenseView({
  db,
  currentUser,
  onSaveInstansi,
  onSaveLisensi,
  onNotify,
}: IdentityAndLicenseViewProps) {
  const [form, setForm] = useState<InstansiSettings>({ ...db.instansi });
  const [newPin, setNewPin] = useState('');
  const [liNama, setLiNama] = useState('');
  const [liMulai, setLiMulai] = useState('');
  const [liAkhir, setLiAkhir] = useState('');

  const handleSaveIdentity = () => {
    onSaveInstansi({ ...db.instansi, ...form });
    onNotify('Identitas instansi dan data penandatangan tersimpan.', 'success');
  };

  const handleSavePin = async () => {
    if (newPin.length < 4) {
      onNotify('PIN layar penuh minimal 4 karakter.', 'error');
      return;
    }
    const salt = generateSalt();
    const hash = await sha256Salted(newPin, salt);
    onSaveInstansi({ ...db.instansi, ...form, kioskPinSalt: salt, kioskPinHash: hash });
    setNewPin('');
    onNotify('PIN layar penuh berhasil diperbarui (tersimpan ter-hash).', 'success');
  };

  const handleCreateLicense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!liNama.trim() || !liMulai || !liAkhir || liMulai > liAkhir) {
      onNotify('Isi nama pengguna, tanggal mulai, dan tanggal akhir yang valid.', 'error');
      return;
    }
    const kode = crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase().match(/.{4}/g)?.join('-') || '';
    onSaveLisensi([{ kode, nama: liNama.trim(), mulai: liMulai, akhir: liAkhir, aktif: true }, ...db.lisensi]);
    setLiNama('');
    onNotify(`Kode lisensi ${kode} berhasil dibuat.`, 'success');
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#102624]">Identitas Instansi &amp; Penandatangan Rekap</h2>
          <input
            type="text"
            placeholder="Nama instansi"
            value={form.nama}
            onChange={(e) => setForm({ ...form, nama: e.target.value })}
            className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Tempat tanda tangan (contoh: Krui)"
            value={form.atasanTempat}
            onChange={(e) => setForm({ ...form, atasanTempat: e.target.value })}
            className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
          />
          <input
            type="date"
            value={form.atasanTanggal}
            onChange={(e) => setForm({ ...form, atasanTanggal: e.target.value })}
            className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
          />
          <input
            type="text"
            placeholder="Nama Kepala / Penandatangan"
            value={form.atasanNama}
            onChange={(e) => setForm({ ...form, atasanNama: e.target.value })}
            className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
          />
          <input
            type="text"
            inputMode="numeric"
            placeholder="NIP Kepala (opsional)"
            value={form.atasanNip}
            onChange={(e) => setForm({ ...form, atasanNip: e.target.value })}
            className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 font-mono text-sm tabular-nums"
          />
          <button
            type="button"
            onClick={handleSaveIdentity}
            className="rounded-xl bg-[#0f5e56] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
          >
            Simpan Identitas
          </button>
        </section>

        <div className="space-y-6">
          <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6 space-y-3">
            <h2 className="text-sm font-semibold text-[#102624]">PIN Kunci Layar Penuh (Kiosk)</h2>
            <p className="text-xs text-[#506663]">
              Di Supabase produksi, PIN di-hash dengan bcrypt via pgcrypto melalui fungsi RPC <code className="font-mono">set_kiosk_pin</code>.
            </p>
            <input
              type="password"
              placeholder="PIN baru (min. 4 karakter)"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value)}
              className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
            />
            <button
              type="button"
              onClick={handleSavePin}
              className="rounded-xl bg-[#0f5e56] px-5 py-2 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
            >
              Simpan PIN Layar
            </button>
          </section>

          <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6 space-y-3">
            <h2 className="text-sm font-semibold text-[#102624]">Backup JSON Aman</h2>
            <p className="text-xs text-[#506663]">
              Berkas backup mengecualikan hash password pengguna dan PIN layar demi keamanan.
            </p>
            <button
              type="button"
              onClick={() => exportDatabaseBackupJson(db)}
              className="rounded-xl border border-[#0f5e56] bg-white px-5 py-2 text-sm font-semibold text-[#0f5e56] hover:bg-[#edf5f4] cursor-pointer"
            >
              Unduh Backup JSON Bersih
            </button>
          </section>
        </div>
      </div>

      {/* Lisensi (Superadmin) */}
      {currentUser.role === 'superadmin' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
          <h2 className="text-sm font-semibold text-[#102624]">Manajemen Lisensi (Superadmin)</h2>
          <form onSubmit={handleCreateLicense} className="mt-3 grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Nama instansi / pengguna"
              value={liNama}
              onChange={(e) => setLiNama(e.target.value)}
              className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
            />
            <input
              type="date"
              value={liMulai}
              onChange={(e) => setLiMulai(e.target.value)}
              className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
            />
            <input
              type="date"
              value={liAkhir}
              onChange={(e) => setLiAkhir(e.target.value)}
              className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#0f5e56] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
            >
              Buat Kode Lisensi
            </button>
          </form>

          <div className="mt-4 divide-y divide-[#e8eeed] border-t border-[#e8eeed]">
            {db.lisensi.map((l) => (
              <div key={l.kode} className="flex flex-wrap items-center justify-between gap-2 py-3 text-xs">
                <div>
                  <span className="font-semibold text-[#102624]">{l.nama}</span>
                  <span className="mx-2 text-[#506663]">·</span>
                  <span className="font-mono text-[#0f5e56]">{l.kode}</span>
                  <span className="mx-2 text-[#506663]">·</span>
                  <span className="font-mono text-[#506663] tabular-nums">{l.mulai} s.d. {l.akhir}</span>
                </div>
                <ConfirmButton
                  label="Hapus"
                  onConfirm={() => {
                    onSaveLisensi(db.lisensi.filter((x) => x.kode !== l.kode));
                    onNotify('Kode lisensi dihapus.', 'info');
                  }}
                />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
