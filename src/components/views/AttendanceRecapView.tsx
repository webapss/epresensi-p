import { useMemo, useState } from 'react';
import { AppDatabase, PrintSettings, StatusPresensi } from '../../types/epresensi';
import {
  ABSEN_STATUS,
  buatRekapBulanan,
  buatRekapHarian,
  formatTanggalID,
  getTodayISO,
} from '../../lib/attendanceLogic';
import { exportExcelTable, exportPdfTable } from '../../lib/exporters';
import { ConfirmButton } from '../ConfirmButton';

interface AttendanceRecapViewProps {
  db: AppDatabase;
  onOverrideAttendance: (payload: {
    tanggal: string;
    nip: string;
    status: StatusPresensi;
    masuk: string;
    pulang: string;
    suratDataUrl?: string;
  }) => void;
  onDeleteAttendance: (tanggal: string, nip: string, hanyaPulang: boolean) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function AttendanceRecapView({
  db,
  onOverrideAttendance,
  onDeleteAttendance,
  onNotify,
}: AttendanceRecapViewProps) {
  const today = getTodayISO(0);
  const [subTab, setSubTab] = useState<'harian' | 'bulanan' | 'atur'>('harian');
  const [dari, setDari] = useState(`${today.slice(0, 8)}01`);
  const [sampai, setSampai] = useState(today);
  const [bulan, setBulan] = useState(today.slice(0, 7));
  const [print, setPrint] = useState<PrintSettings>({
    orientasi: 'Potret',
    kertas: 'A4',
    kiri: 1.5,
    kanan: 1.5,
    atas: 1.5,
    bawah: 1.5,
  });

  // Override form
  const [eNip, setENip] = useState(db.pegawai[0]?.nip || '');
  const [eTgl, setETgl] = useState(today);
  const [eStatus, setEStatus] = useState<StatusPresensi>('Tepat waktu');
  const [eMasuk, setEMasuk] = useState('07:00');
  const [ePulang, setEPulang] = useState('');
  const [eSurat, setESurat] = useState('');
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);

  const dailyRows = useMemo(
    () => buatRekapHarian(db.presensi, db.pegawai, dari, sampai),
    [db.presensi, db.pegawai, dari, sampai],
  );

  const monthly = useMemo(
    () => buatRekapBulanan(bulan, db.pegawai, db.presensi, db.jadwal, db.libur),
    [bulan, db.pegawai, db.presensi, db.jadwal, db.libur],
  );

  const handleExportDaily = (format: 'xlsx' | 'pdf') => {
    const header = ['Tanggal', 'NIP', 'Nama', 'Absen Masuk', 'Absen Pulang', 'Keterangan'];
    const rows = dailyRows.map((r) => [r.tanggal, r.nip, r.nama, r.jamMasuk, r.jamPulang, r.status]);
    if (format === 'xlsx') {
      exportExcelTable('Rekap Harian', `Rekap_${dari}_sd_${sampai}.xlsx`, header, rows, [12, 22, 28, 13, 13, 16]);
    } else {
      exportPdfTable(
        [`Rekap Kehadiran ${db.instansi.nama}`.trim(), `${formatTanggalID(dari)} s.d. ${formatTanggalID(sampai)}`],
        `Rekap_${dari}_sd_${sampai}.pdf`,
        header,
        rows,
        print,
        db.instansi,
      );
    }
  };

  const handleExportMonthly = (format: 'xlsx' | 'pdf') => {
    if (format === 'xlsx') {
      exportExcelTable('Rekap Bulanan', `Rekap_Bulanan_${bulan}.xlsx`, monthly.header, monthly.rows);
    } else {
      const notes = db.libur
        .filter((l) => l.tanggal.startsWith(bulan))
        .map((l) => `Libur ${l.tanggal}: ${l.keterangan}`);
      exportPdfTable(
        [`Rekap Kehadiran Bulanan ${db.instansi.nama}`.trim(), `Bulan ${formatTanggalID(bulan)}`],
        `Rekap_Bulanan_${bulan}.pdf`,
        monthly.header,
        monthly.rows,
        { ...print, orientasi: 'Lanskap' },
        db.instansi,
        notes,
      );
    }
  };

  const handleUploadSurat = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1048576) {
      onNotify('Ukuran surat maksimal 1 MB (JPG/PNG/PDF).', 'error');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setESurat(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleSaveOverride = (e: React.FormEvent) => {
    e.preventDefault();
    const isAbsen = (ABSEN_STATUS as readonly string[]).includes(eStatus);
    if (!eNip || !eTgl || (!isAbsen && !eMasuk)) {
      onNotify('Lengkapi pegawai, tanggal, status, dan jam masuk.', 'error');
      return;
    }
    onOverrideAttendance({
      tanggal: eTgl,
      nip: eNip,
      status: eStatus,
      masuk: eMasuk,
      pulang: ePulang,
      suratDataUrl: isAbsen && eStatus !== 'Alpa' ? eSurat : undefined,
    });
    setESurat('');
    onNotify('Kehadiran berhasil diperbarui.', 'success');
    setSubTab('harian');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-[#d8e2e0] bg-white p-1">
          {([
            ['harian', 'Rekap Harian'],
            ['bulanan', 'Rekap Bulanan'],
            ['atur', 'Atur Kehadiran Manual'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                subTab === id ? 'bg-[#0f5e56] text-white' : 'text-[#394f4c] hover:text-[#102624]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Print Options */}
      {subTab !== 'atur' && (
        <div className="rounded-2xl border border-[#d8e2e0] bg-white p-4 flex flex-wrap items-end gap-3 text-xs">
          <label className="space-y-1">
            <span className="text-[#506663] block">Orientasi</span>
            <select
              value={print.orientasi}
              onChange={(e) => setPrint({ ...print, orientasi: e.target.value as 'Potret' | 'Lanskap' })}
              className="rounded-lg border border-[#d8e2e0] bg-white px-2.5 py-1.5"
            >
              <option>Potret</option>
              <option>Lanskap</option>
            </select>
          </label>
          <label className="space-y-1">
            <span className="text-[#506663] block">Kertas</span>
            <select
              value={print.kertas}
              onChange={(e) => setPrint({ ...print, kertas: e.target.value as 'A4' | 'F4' })}
              className="rounded-lg border border-[#d8e2e0] bg-white px-2.5 py-1.5"
            >
              <option>A4</option>
              <option>F4</option>
            </select>
          </label>
          {(['kiri', 'kanan', 'atas', 'bawah'] as const).map((k) => (
            <label key={k} className="space-y-1">
              <span className="text-[#506663] capitalize block">Margin {k} (cm)</span>
              <input
                type="number"
                min={0}
                max={5}
                step={0.1}
                value={print[k]}
                onChange={(e) => setPrint({ ...print, [k]: Number(e.target.value) })}
                className="w-20 rounded-lg border border-[#d8e2e0] px-2.5 py-1.5 font-mono tabular-nums"
              />
            </label>
          ))}
        </div>
      )}

      {/* TAB: HARIAN */}
      {subTab === 'harian' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e8eeed] px-5 py-4">
            <div className="flex flex-wrap items-end gap-3 text-xs">
              <label className="space-y-1">
                <span className="text-[#506663] block">Dari Tanggal</span>
                <input
                  type="date"
                  value={dari}
                  onChange={(e) => setDari(e.target.value)}
                  className="rounded-lg border border-[#d8e2e0] px-3 py-1.5"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[#506663] block">Sampai Tanggal</span>
                <input
                  type="date"
                  value={sampai}
                  onChange={(e) => setSampai(e.target.value)}
                  className="rounded-lg border border-[#d8e2e0] px-3 py-1.5"
                />
              </label>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportDaily('xlsx')}
                className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium hover:bg-[#f4f7f6] cursor-pointer"
              >
                Unduh Excel
              </button>
              <button
                type="button"
                onClick={() => handleExportDaily('pdf')}
                className="rounded-lg bg-[#0f5e56] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
              >
                Unduh PDF
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-xs text-[#506663]">
                <tr>
                  <th className="px-5 py-2.5 font-medium">Tanggal</th>
                  <th className="px-4 py-2.5 font-medium">Pegawai</th>
                  <th className="px-4 py-2.5 font-medium">Masuk</th>
                  <th className="px-4 py-2.5 font-medium">Pulang</th>
                  <th className="px-4 py-2.5 font-medium">Status</th>
                  <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eeed]">
                {dailyRows.map((r) => (
                  <tr key={`${r.tanggal}-${r.nip}`} className="hover:bg-[#f9fbfa]">
                    <td className="px-5 py-3 font-mono text-xs text-[#506663] tabular-nums whitespace-nowrap">{r.tanggal}</td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-[#102624]">{r.nama}</div>
                      <div className="font-mono text-xs text-[#506663] tabular-nums">{r.nip}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#102624] tabular-nums whitespace-nowrap">
                      {r.jamMasuk}
                      {r.fotoMasuk && (
                        <button
                          type="button"
                          onClick={() => setPhotoPreview(r.fotoMasuk || null)}
                          className="ml-2 font-sans text-[#0f5e56] hover:underline cursor-pointer"
                        >
                          Lihat
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-[#102624] tabular-nums whitespace-nowrap">
                      {r.jamPulang}
                      {r.fotoPulang && (
                        <button
                          type="button"
                          onClick={() => setPhotoPreview(r.fotoPulang || null)}
                          className="ml-2 font-sans text-[#0f5e56] hover:underline cursor-pointer"
                        >
                          Lihat
                        </button>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-nowrap">
                      <span
                        className={
                          r.status === 'Tepat waktu'
                            ? 'font-medium text-[#15803d]'
                            : r.status === 'Terlambat'
                              ? 'font-medium text-[#b45309]'
                              : r.status === 'Alpa'
                                ? 'font-medium text-[#b91c1c]'
                                : 'font-medium text-[#0369a1]'
                        }
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-5 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setENip(r.nip);
                            setETgl(r.tanggal);
                            setEStatus((['Tepat waktu', 'Terlambat', 'Izin', 'Sakit', 'Alpa'].includes(r.status) ? r.status : 'Tepat waktu') as StatusPresensi);
                            setEMasuk(r.jamMasuk === '-' ? '07:00' : r.jamMasuk.slice(0, 5));
                            setEPulang(r.jamPulang === '-' ? '' : r.jamPulang.slice(0, 5));
                            setSubTab('atur');
                          }}
                          className="rounded-lg border border-[#d8e2e0] bg-white px-2.5 py-1 text-xs font-medium hover:bg-[#f4f7f6] cursor-pointer"
                        >
                          Edit
                        </button>
                        {r.jamPulang !== '-' && (
                          <ConfirmButton
                            label="Reset pulang"
                            onConfirm={() => {
                              onDeleteAttendance(r.tanggal, r.nip, true);
                              onNotify('Absen pulang direset.', 'info');
                            }}
                          />
                        )}
                        <ConfirmButton
                          label="Hapus"
                          onConfirm={() => {
                            onDeleteAttendance(r.tanggal, r.nip, false);
                            onNotify('Data presensi dihapus.', 'info');
                          }}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
                {dailyRows.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-5 py-10 text-center text-xs text-[#506663]">
                      Belum ada presensi pada rentang tanggal ini.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: BULANAN */}
      {subTab === 'bulanan' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white">
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-[#e8eeed] px-5 py-4">
            <div>
              <label className="text-xs text-[#506663] block mb-1">Pilih Bulan</label>
              <input
                type="month"
                value={bulan}
                onChange={(e) => setBulan(e.target.value)}
                className="rounded-lg border border-[#d8e2e0] px-3 py-1.5 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleExportMonthly('xlsx')}
                className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium hover:bg-[#f4f7f6] cursor-pointer"
              >
                Unduh Excel
              </button>
              <button
                type="button"
                onClick={() => handleExportMonthly('pdf')}
                className="rounded-lg bg-[#0f5e56] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
              >
                Unduh PDF
              </button>
            </div>
          </div>

          <p className="px-5 pt-3 text-xs text-[#506663]">
            Keterangan sel: (T) = Terlambat · I = Izin · S = Sakit · A = Alpa · L = Libur
          </p>

          <div className="mt-3 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-y border-[#d8e2e0] bg-[#f9fbfa] text-[#102624]">
                  {monthly.header.map((h) => (
                    <th key={h} className="border-r border-[#e8eeed] px-2 py-2 font-semibold whitespace-nowrap text-center">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {monthly.rows.map((row, idx) => (
                  <tr key={idx} className="border-b border-[#e8eeed] hover:bg-[#f9fbfa]">
                    {row.map((cell, ci) => (
                      <td
                        key={ci}
                        className={`border-r border-[#e8eeed] px-2 py-2 whitespace-pre-line font-mono tabular-nums ${
                          ci <= 2 ? 'text-left font-sans' : 'text-center text-[11px]'
                        }`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB: ATUR MANUAL */}
      {subTab === 'atur' && (
        <form onSubmit={handleSaveOverride} className="max-w-xl rounded-2xl border border-[#d8e2e0] bg-white p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[#102624]">Atur Kehadiran Manual oleh Admin</h2>
          <div>
            <label className="block text-xs font-medium text-[#102624]">Pegawai</label>
            <select
              value={eNip}
              onChange={(e) => setENip(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm"
            >
              {db.pegawai.map((p) => (
                <option key={p.nip} value={p.nip}>
                  {p.nama} — {p.nip}
                </option>
              ))}
            </select>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="block text-xs font-medium text-[#102624]">Tanggal</label>
              <input
                type="date"
                value={eTgl}
                onChange={(e) => setETgl(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#102624]">Keterangan</label>
              <select
                value={eStatus}
                onChange={(e) => setEStatus(e.target.value as StatusPresensi)}
                className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm"
              >
                <option>Tepat waktu</option>
                <option>Terlambat</option>
                <option>Izin</option>
                <option>Sakit</option>
                <option>Alpa</option>
              </select>
            </div>
          </div>

          {!(ABSEN_STATUS as readonly string[]).includes(eStatus) && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#102624]">Jam Masuk</label>
                <input
                  type="time"
                  value={eMasuk}
                  onChange={(e) => setEMasuk(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#102624]">Jam Pulang (opsional)</label>
                <input
                  type="time"
                  value={ePulang}
                  onChange={(e) => setEPulang(e.target.value)}
                  className="mt-1.5 w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
                />
              </div>
            </div>
          )}

          {(eStatus === 'Izin' || eStatus === 'Sakit') && (
            <div>
              <label className="block text-xs font-medium text-[#102624]">
                Surat Izin / Sakit (JPG, PNG, atau PDF, maks. 1 MB)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,application/pdf"
                onChange={handleUploadSurat}
                className="mt-1.5 block w-full text-xs"
              />
            </div>
          )}

          <button
            type="submit"
            className="rounded-xl bg-[#0f5e56] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
          >
            Simpan Kehadiran
          </button>
        </form>
      )}

      {/* Photo Preview Modal */}
      {photoPreview && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-[#102624]/75 p-4"
          onClick={() => setPhotoPreview(null)}
        >
          <div className="max-w-md rounded-2xl bg-white p-4" onClick={(e) => e.stopPropagation()}>
            {photoPreview.startsWith('data:application/pdf') ? (
              <p className="text-sm text-[#102624]">Lampiran berformat PDF telah tersimpan.</p>
            ) : (
              <img
                src={photoPreview}
                alt="Foto bukti presensi"
                referrerPolicy="no-referrer"
                className="max-h-[70vh] w-full rounded-xl object-contain"
              />
            )}
            <button
              type="button"
              onClick={() => setPhotoPreview(null)}
              className="mt-3 w-full rounded-lg border border-[#d8e2e0] py-2 text-xs font-medium cursor-pointer"
            >
              Tutup
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
