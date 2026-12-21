import { useState } from 'react';
import { AppDatabase, HariLibur, JadwalHari, JadwalSemua, PrintSettings } from '../../types/epresensi';
import { formatTanggalID, getTodayISO, HARI_LIST, rentangShift } from '../../lib/attendanceLogic';
import { exportPdfTable } from '../../lib/exporters';
import { ConfirmButton } from '../ConfirmButton';

interface ScheduleViewProps {
  db: AppDatabase;
  onSaveJadwal: (jadwal: JadwalSemua) => void;
  onSaveLibur: (libur: HariLibur[]) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function ScheduleView({ db, onSaveJadwal, onSaveLibur, onNotify }: ScheduleViewProps) {
  const [shiftIdx, setShiftIdx] = useState<0 | 1 | 2>(0);
  const [draft, setDraft] = useState<JadwalSemua>(() =>
    db.jadwal.map((w) => w.map((d) => ({ ...d }))) as JadwalSemua,
  );
  const [jBulan, setJBulan] = useState(getTodayISO().slice(0, 7));
  const [lTgl, setLTgl] = useState('');
  const [lKet, setLKet] = useState('');

  const updateDay = (dayIdx: number, field: keyof JadwalHari, value: string) => {
    setDraft((prev) => {
      const copy = prev.map((w) => w.map((d) => ({ ...d }))) as JadwalSemua;
      copy[shiftIdx][dayIdx][field] = value;
      return copy;
    });
  };

  const handleSave = () => {
    const week = draft[shiftIdx];
    const valid = week.every((h) => {
      if (!h.masuk && !h.batas && !h.pulang) return true;
      if (!h.masuk || !h.batas || !h.pulang) return false;
      const r = rentangShift(h);
      return (r.a || r.p) - r.m < 1440;
    });
    if (!valid) {
      onNotify('Isi jam masuk, batas terlambat, dan jam pulang secara berurutan (atau kosongkan semua untuk libur).', 'error');
      return;
    }
    onSaveJadwal(draft);
    onNotify(`Jadwal Shift ${shiftIdx + 1} tersimpan.`, 'success');
  };

  const handleAddLibur = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lTgl || !lKet.trim()) {
      onNotify('Isi tanggal dan keterangan hari libur.', 'error');
      return;
    }
    const next = [...db.libur.filter((x) => x.tanggal !== lTgl), { tanggal: lTgl, keterangan: lKet.trim().slice(0, 60) }].sort(
      (a, b) => a.tanggal.localeCompare(b.tanggal),
    );
    onSaveLibur(next);
    setLTgl('');
    setLKet('');
    onNotify('Hari libur tersimpan.', 'success');
  };

  const handleExportMonthlySchedule = () => {
    const [th, bl] = jBulan.split('-').map(Number);
    const liburMap = new Map(db.libur.map((l) => [l.tanggal, l.keterangan]));
    const rows: string[][] = [];
    for (let d = 1; d <= new Date(th, bl, 0).getDate(); d++) {
      const tgl = `${jBulan}-${String(d).padStart(2, '0')}`;
      const dow = new Date(th, bl - 1, d).getDay();
      const ketLibur = liburMap.get(tgl);
      const shiftCells = draft.map((week) =>
        ketLibur ? 'Libur' : week[dow].masuk ? `${week[dow].masuk} (${week[dow].batas}) - ${week[dow].pulang}` : 'Tidak presensi',
      );
      rows.push([String(d), HARI_LIST[dow], ...shiftCells, ketLibur || (shiftCells.every((x) => x === 'Tidak presensi') ? 'Libur mingguan' : '-')]);
    }
    const print: PrintSettings = { orientasi: 'Potret', kertas: 'A4', kiri: 1, kanan: 1, atas: 1, bawah: 1 };
    exportPdfTable(
      [`Jadwal Presensi ${db.instansi.nama}`.trim(), `Bulan ${formatTanggalID(jBulan)}`],
      `Jadwal_${jBulan}.pdf`,
      ['Tgl', 'Hari', 'Shift 1', 'Shift 2', 'Shift 3', 'Keterangan'],
      rows,
      print,
      db.instansi,
      ['Format jam: masuk (batas terlambat) - pulang'],
    );
  };

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8eeed] pb-4">
          <div>
            <h2 className="text-sm font-semibold text-[#102624]">Atur Jadwal Harian (Mendukung Shift Malam)</h2>
            <p className="mt-0.5 text-xs text-[#506663]">
              Shift malam: isi jam pulang lebih kecil dari jam masuk (contoh 22:00 – 06:00). Kosongkan semua kolom untuk libur mingguan.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-[#d8e2e0] bg-white p-1">
            {([0, 1, 2] as const).map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => setShiftIdx(i)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer ${
                  shiftIdx === i ? 'bg-[#0f5e56] text-white' : 'text-[#394f4c]'
                }`}
              >
                Shift {i + 1}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-[#506663]">
              <tr>
                <th className="px-4 py-2.5 font-medium">Hari</th>
                <th className="px-3 py-2.5 font-medium">Jam Masuk</th>
                <th className="px-3 py-2.5 font-medium">Batas Terlambat</th>
                <th className="px-3 py-2.5 font-medium">Jam Pulang</th>
                <th className="px-3 py-2.5 font-medium">Batas Pulang</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8eeed]">
              {draft[shiftIdx].map((h, i) => (
                <tr key={HARI_LIST[i]}>
                  <td className="px-4 py-2.5 font-medium text-[#102624] whitespace-nowrap">{HARI_LIST[i]}</td>
                  {(['masuk', 'batas', 'pulang', 'akhir'] as const).map((f) => (
                    <td key={f} className="px-3 py-2">
                      <input
                        type="time"
                        value={h[f]}
                        onChange={(e) => updateDay(i, f, e.target.value)}
                        className="rounded-lg border border-[#d8e2e0] px-2.5 py-1.5 font-mono text-xs tabular-nums"
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={handleSave}
            className="rounded-xl bg-[#0f5e56] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
          >
            Simpan Jadwal Shift {shiftIdx + 1}
          </button>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <input
              type="month"
              value={jBulan}
              onChange={(e) => setJBulan(e.target.value)}
              className="rounded-lg border border-[#d8e2e0] px-3 py-2"
            />
            <button
              type="button"
              onClick={handleExportMonthlySchedule}
              className="rounded-lg border border-[#d8e2e0] bg-white px-4 py-2 font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
            >
              Unduh Jadwal PDF
            </button>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-[#102624]">Daftar Hari Libur</h2>
        <form onSubmit={handleAddLibur} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-xs">
            <span className="block text-[#506663] mb-1">Tanggal</span>
            <input
              type="date"
              value={lTgl}
              onChange={(e) => setLTgl(e.target.value)}
              className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
            />
          </label>
          <label className="text-xs flex-1 min-w-[200px]">
            <span className="block text-[#506663] mb-1">Keterangan</span>
            <input
              type="text"
              maxLength={60}
              placeholder="Contoh: Libur semester"
              value={lKet}
              onChange={(e) => setLKet(e.target.value)}
              className="w-full rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            className="rounded-xl bg-[#0f5e56] px-4 py-2 text-sm font-semibold text-white hover:bg-[#0d4f48] whitespace-nowrap cursor-pointer"
          >
            Simpan Libur
          </button>
        </form>

        <div className="mt-4 divide-y divide-[#e8eeed] border-t border-[#e8eeed]">
          {db.libur.map((l) => (
            <div key={l.tanggal} className="flex items-center justify-between py-3 text-sm">
              <div>
                <span className="font-mono text-xs text-[#506663] tabular-nums mr-3">{l.tanggal}</span>
                <span className="font-medium text-[#102624]">{l.keterangan}</span>
              </div>
              <ConfirmButton
                label="Hapus"
                onConfirm={() => {
                  onSaveLibur(db.libur.filter((x) => x.tanggal !== l.tanggal));
                  onNotify('Hari libur dihapus.', 'info');
                }}
              />
            </div>
          ))}
          {db.libur.length === 0 && (
            <p className="py-6 text-center text-xs text-[#506663]">Belum ada tanggal libur tercatat.</p>
          )}
        </div>
      </section>
    </div>
  );
}
