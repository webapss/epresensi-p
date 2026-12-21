import { useMemo, useState } from 'react';
import { AppDatabase, PrintSettings, TukinItem } from '../../types/epresensi';
import { buatRekapBulanan, formatRupiah, formatTanggalID, getTodayISO } from '../../lib/attendanceLogic';
import { exportExcelTable, exportPdfTable } from '../../lib/exporters';
import { ConfirmButton } from '../ConfirmButton';

interface TukinViewProps {
  db: AppDatabase;
  onSaveTukin: (item: TukinItem) => void;
  onDeleteTukin: (bulan: string, nip: string) => void;
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

export function TukinView({ db, onSaveTukin, onDeleteTukin, onNotify }: TukinViewProps) {
  const [bulan, setBulan] = useState(getTodayISO().slice(0, 7));
  const [nip, setNip] = useState(db.pegawai[0]?.nip || '');
  const [total, setTotal] = useState('');
  const [pctTerlambat, setPctTerlambat] = useState('1.5');
  const [pctAlpa, setPctAlpa] = useState('5');
  const [pctSakit, setPctSakit] = useState('1');

  const statsByNip = useMemo(
    () => buatRekapBulanan(bulan, db.pegawai, db.presensi, db.jadwal, db.libur).statsByNip,
    [bulan, db.pegawai, db.presensi, db.jadwal, db.libur],
  );

  const rows = useMemo(() => {
    return db.tukin
      .filter((t) => t.bulan === bulan)
      .map((t) => {
        const peg = db.pegawai.find((p) => p.nip === t.nip);
        const st = statsByNip[t.nip] || { hadir: 0, terlambat: 0, izin: 0, sakit: 0, alpa: 0 };
        const potong = (n: number, pct: number) => Math.round((t.total * pct) / 100 * n);
        const potT = potong(st.terlambat, t.pctTerlambat);
        const potA = potong(st.alpa, t.pctAlpa);
        const potS = potong(st.sakit, t.pctSakit);
        const totalPot = Math.min(t.total, potT + potA + potS);
        return {
          ...t,
          nama: peg?.nama || t.nip,
          st,
          potT,
          potA,
          potS,
          totalPot,
          bersih: t.total - totalPot,
        };
      });
  }, [db.tukin, db.pegawai, bulan, statsByNip]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nums = [Number(total), Number(pctTerlambat), Number(pctAlpa), Number(pctSakit)];
    if (!nip || !total || !nums.every((n) => Number.isFinite(n) && n >= 0) || nums.slice(1).some((n) => n > 100)) {
      onNotify('Isi pegawai, total Tukin, dan persentase potongan (0–100).', 'error');
      return;
    }
    onSaveTukin({
      bulan,
      nip,
      total: nums[0],
      pctTerlambat: nums[1],
      pctAlpa: nums[2],
      pctSakit: nums[3],
    });
    setTotal('');
    onNotify('Perhitungan Tukin tersimpan.', 'success');
  };

  const handleExport = (format: 'xlsx' | 'pdf') => {
    const header = ['NIP', 'Nama', 'Total Tukin', 'Pot. Terlambat', 'Pot. Alpa', 'Pot. Sakit', 'Izin', 'Total Potongan', 'Bersih'];
    const data = rows.map((r) => [
      r.nip,
      r.nama,
      formatRupiah(r.total),
      `${r.st.terlambat}x${r.pctTerlambat}% (${formatRupiah(r.potT)})`,
      `${r.st.alpa}x${r.pctAlpa}% (${formatRupiah(r.potA)})`,
      `${r.st.sakit}x${r.pctSakit}% (${formatRupiah(r.potS)})`,
      String(r.st.izin),
      formatRupiah(r.totalPot),
      formatRupiah(r.bersih),
    ]);
    if (format === 'xlsx') {
      exportExcelTable('Tukin', `Tukin_${bulan}.xlsx`, header, data);
    } else {
      const print: PrintSettings = { orientasi: 'Lanskap', kertas: 'A4', kiri: 1, kanan: 1, atas: 1, bawah: 1 };
      exportPdfTable(
        [`Rekap Tunjangan Kinerja ${db.instansi.nama}`.trim(), `Bulan ${formatTanggalID(bulan)}`],
        `Tukin_${bulan}.pdf`,
        header,
        data,
        print,
        db.instansi,
      );
    }
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-[#102624]">Hitung Potongan Tunjangan Kinerja</h2>
        <p className="mt-0.5 text-xs text-[#506663]">
          Rumus: Potongan = persentase × total Tukin × jumlah kejadian. Status Izin tidak dipotong.
        </p>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <input
            type="month"
            value={bulan}
            onChange={(e) => setBulan(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm"
          />
          <select
            value={nip}
            onChange={(e) => setNip(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm"
          >
            {db.pegawai.map((p) => (
              <option key={p.nip} value={p.nip}>{p.nama} ({p.nip})</option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            placeholder="Total Tukin (Rp, tanpa titik)"
            value={total}
            onChange={(e) => setTotal(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 font-mono text-sm tabular-nums"
          />
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            placeholder="% per terlambat"
            value={pctTerlambat}
            onChange={(e) => setPctTerlambat(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 font-mono text-sm tabular-nums"
          />
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            placeholder="% per hari alpa"
            value={pctAlpa}
            onChange={(e) => setPctAlpa(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 font-mono text-sm tabular-nums"
          />
          <input
            type="number"
            min={0}
            max={100}
            step="any"
            placeholder="% per hari sakit"
            value={pctSakit}
            onChange={(e) => setPctSakit(e.target.value)}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 font-mono text-sm tabular-nums"
          />
        </div>

        <button
          type="submit"
          className="mt-4 rounded-xl bg-[#0f5e56] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
        >
          Simpan Perhitungan
        </button>
      </form>

      <section className="rounded-2xl border border-[#d8e2e0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8eeed] px-5 py-4">
          <h2 className="text-sm font-semibold text-[#102624]">Rekap Tukin Bulan {formatTanggalID(bulan)}</h2>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => handleExport('xlsx')} className="rounded-lg border border-[#d8e2e0] px-3 py-1.5 text-xs font-medium cursor-pointer">
              Unduh Excel
            </button>
            <button type="button" onClick={() => handleExport('pdf')} className="rounded-lg bg-[#0f5e56] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer">
              Unduh PDF
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-[#506663]">
              <tr>
                <th className="px-5 py-2.5 font-medium">Pegawai</th>
                <th className="px-4 py-2.5 text-right font-medium">Total Tukin</th>
                <th className="px-4 py-2.5 text-right font-medium">Total Potongan</th>
                <th className="px-4 py-2.5 text-right font-medium">Bersih Diterima</th>
                <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8eeed]">
              {rows.map((r) => (
                <tr key={`${r.bulan}-${r.nip}`} className="hover:bg-[#f9fbfa]">
                  <td className="px-5 py-3">
                    <div className="font-medium text-[#102624]">{r.nama}</div>
                    <div className="text-[#506663]">
                      Terlambat {r.st.terlambat} · Alpa {r.st.alpa} · Sakit {r.st.sakit} · Izin {r.st.izin}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-mono tabular-nums">{formatRupiah(r.total)}</td>
                  <td className="px-4 py-3 text-right font-mono text-[#b91c1c] tabular-nums">{formatRupiah(r.totalPot)}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold text-[#15803d] tabular-nums">{formatRupiah(r.bersih)}</td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNip(r.nip);
                          setTotal(String(r.total));
                          setPctTerlambat(String(r.pctTerlambat));
                          setPctAlpa(String(r.pctAlpa));
                          setPctSakit(String(r.pctSakit));
                        }}
                        className="rounded-lg border border-[#d8e2e0] px-2.5 py-1 text-xs font-medium cursor-pointer"
                      >
                        Edit
                      </button>
                      <ConfirmButton
                        label="Hapus"
                        onConfirm={() => {
                          onDeleteTukin(r.bulan, r.nip);
                          onNotify('Data Tukin dihapus.', 'info');
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-[#506663]">
                    Belum ada data Tukin pada bulan ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
