import { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Download, Plus, Search, Upload } from 'lucide-react';
import {
  AppDatabase,
  Pegawai,
  PrintSettings,
  StatusKepegawaian,
} from '../../types/epresensi';
import {
  formatTanggalID,
  getTodayISO,
  GOLONGAN_LIST,
  normalisasiWA,
  STATUS_KEPEGAWAIAN_LIST,
  urutkanPegawai,
  validasiNomorWA,
} from '../../lib/attendanceLogic';
import { downloadTemplatePegawai, exportExcelTable, exportPdfTable } from '../../lib/exporters';
import { ConfirmButton } from '../ConfirmButton';

interface EmployeesViewProps {
  db: AppDatabase;
  onSavePegawai: (emp: Pegawai, nipLama: string) => void;
  onDeletePegawai: (nip: string) => void;
  onImportPegawai: (list: Pegawai[]) => { tambah: number; ubah: number; gagal: number };
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const EMPTY_FORM = {
  nip: '',
  nama: '',
  jabatan: '',
  statusKepegawaian: '' as StatusKepegawaian,
  jenisPtk: '',
  golongan: '',
  shift: 1 as 1 | 2 | 3,
  noWa: '',
  waAktif: true,
  aktif: true,
};

export function EmployeesView({
  db,
  onSavePegawai,
  onDeletePegawai,
  onImportPegawai,
  onNotify,
}: EmployeesViewProps) {
  const [form, setForm] = useState(EMPTY_FORM);
  const [nipLama, setNipLama] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const sorted = useMemo(() => {
    const base = urutkanPegawai(db.pegawai);
    const q = search.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (p) =>
        p.nama.toLowerCase().includes(q) ||
        p.nip.includes(q) ||
        p.jabatan.toLowerCase().includes(q) ||
        p.noWa.includes(q),
    );
  }, [db.pegawai, search]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = sorted.slice((safePage - 1) * pageSize, safePage * pageSize);

  const resetForm = () => {
    setForm(EMPTY_FORM);
    setNipLama('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const nip = form.nip.trim();
    const nama = form.nama.trim();
    if (!/^\d{5,20}$/.test(nip) || !nama) {
      onNotify('NIP harus angka 5–20 digit dan nama wajib diisi.', 'error');
      return;
    }
    const normWa = normalisasiWA(form.noWa);
    if (normWa && !validasiNomorWA(normWa)) {
      onNotify('Format nomor WhatsApp tidak valid (contoh: 081234567890 atau 6281234567890).', 'error');
      return;
    }
    if (nip !== nipLama && db.pegawai.some((p) => p.nip === nip)) {
      onNotify('NIP sudah digunakan oleh pegawai lain.', 'error');
      return;
    }
    const existing = db.pegawai.find((p) => p.nip === nipLama);
    onSavePegawai(
      {
        ...form,
        nip,
        nama,
        jabatan: form.jabatan.trim(),
        jenisPtk: form.jenisPtk.trim(),
        noWa: normWa,
        kioskToken: existing?.kioskToken || crypto.randomUUID(),
      },
      nipLama,
    );
    resetForm();
    onNotify('Data pegawai tersimpan.', 'success');
  };

  const handleImportXlsx = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const wb = XLSX.read(await file.arrayBuffer());
      const rows = XLSX.utils
        .sheet_to_json<unknown[]>(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true })
        .slice(1)
        .filter((r) => r.length && !String(r[1] || '').startsWith('Contoh'));

      if (rows.some((r) => typeof r[0] === 'number' && !Number.isSafeInteger(r[0]))) {
        onNotify('Kolom NIP terbaca sebagai angka panjang. Format ulang kolom NIP menjadi Teks sebelum impor.', 'error');
        return;
      }

      const list: Pegawai[] = rows.map((r) => {
        const rawStatus = String(r[3] || '').trim().toUpperCase();
        const status = (STATUS_KEPEGAWAIAN_LIST as readonly string[]).includes(rawStatus)
          ? (rawStatus as StatusKepegawaian)
          : '';
        return {
          nip: String(r[0] || '').trim(),
          nama: String(r[1] || '').trim(),
          jabatan: String(r[2] || '').trim(),
          statusKepegawaian: status,
          jenisPtk: String(r[4] || '').trim(),
          golongan: String(r[5] || '').trim().replace('/', '.'),
          shift: ['1', '2', '3'].includes(String(r[6] || '')) ? (Number(r[6]) as 1 | 2 | 3) : 1,
          noWa: normalisasiWA(String(r[7] || '')),
          waAktif: true,
          kioskToken: crypto.randomUUID(),
          aktif: true,
        };
      });

      const res = onImportPegawai(list);
      onNotify(`Impor selesai: ${res.tambah} ditambah, ${res.ubah} diperbarui, ${res.gagal} dilewati.`, 'success');
    } catch {
      onNotify('Gagal membaca berkas Excel. Pastikan format .xlsx/.xls valid.', 'error');
    }
  };

  const handleExport = (format: 'xlsx' | 'pdf') => {
    const header = ['No', 'Nama', 'NIP', 'Jabatan', 'Status', 'Golongan', 'Shift', 'No. WhatsApp'];
    const rows = sorted.map((p, i) => [
      String(i + 1),
      p.nama,
      p.nip,
      p.jabatan || '-',
      p.statusKepegawaian || '-',
      p.golongan || '-',
      `Shift ${p.shift}`,
      p.noWa || '-',
    ]);
    if (format === 'xlsx') {
      exportExcelTable('Pegawai', 'Data_Pegawai_ePresensi.xlsx', header, rows, [5, 28, 22, 22, 10, 10, 9, 18]);
    } else {
      const print: PrintSettings = { orientasi: 'Lanskap', kertas: 'A4', kiri: 1, kanan: 1, atas: 1, bawah: 1 };
      exportPdfTable(
        [`Daftar Pegawai ${db.instansi.nama}`.trim(), `Per ${formatTanggalID(getTodayISO())}`],
        'Data_Pegawai_ePresensi.pdf',
        header,
        rows,
        print,
        db.instansi,
      );
    }
  };

  return (
    <div className="space-y-6">
      {/* Form */}
      <form onSubmit={handleSubmit} className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8eeed] pb-4">
          <h2 className="text-sm font-semibold text-[#102624]">
            {nipLama ? 'Ubah Data Pegawai' : 'Tambah Pegawai Baru'}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadTemplatePegawai}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Template Excel
            </button>
            <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer">
              <Upload className="h-3.5 w-3.5" />
              Impor Excel
              <input type="file" accept=".xlsx,.xls" onChange={handleImportXlsx} className="sr-only" />
            </label>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            inputMode="numeric"
            placeholder="NIP (5–20 digit)"
            value={form.nip}
            onChange={(e) => setForm({ ...form, nip: e.target.value })}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Nama lengkap pegawai"
            value={form.nama}
            onChange={(e) => setForm({ ...form, nama: e.target.value })}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <input
            type="text"
            placeholder="Jabatan"
            value={form.jabatan}
            onChange={(e) => setForm({ ...form, jabatan: e.target.value })}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <input
            type="tel"
            placeholder="No. WhatsApp (08xx / 628xx)"
            value={form.noWa}
            onChange={(e) => setForm({ ...form, noWa: e.target.value })}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <select
            value={form.statusKepegawaian}
            onChange={(e) => setForm({ ...form, statusKepegawaian: e.target.value as StatusKepegawaian })}
            className="rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          >
            <option value="">Status Kepegawaian</option>
            {STATUS_KEPEGAWAIAN_LIST.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Jenis PTK"
            value={form.jenisPtk}
            onChange={(e) => setForm({ ...form, jenisPtk: e.target.value })}
            className="rounded-xl border border-[#d8e2e0] px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          />
          <select
            value={form.golongan}
            onChange={(e) => setForm({ ...form, golongan: e.target.value })}
            className="rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          >
            <option value="">Golongan (opsional)</option>
            {GOLONGAN_LIST.map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
          <select
            value={form.shift}
            onChange={(e) => setForm({ ...form, shift: Number(e.target.value) as 1 | 2 | 3 })}
            className="rounded-xl border border-[#d8e2e0] bg-white px-3.5 py-2 text-sm focus:border-[#0f5e56] focus:outline-none"
          >
            <option value={1}>Shift 1</option>
            <option value={2}>Shift 2</option>
            <option value={3}>Shift 3</option>
          </select>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-5 text-xs text-[#102624]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.waAktif}
                onChange={(e) => setForm({ ...form, waAktif: e.target.checked })}
                className="accent-[#0f5e56]"
              />
              Terima notifikasi WhatsApp otomatis
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={form.aktif}
                onChange={(e) => setForm({ ...form, aktif: e.target.checked })}
                className="accent-[#0f5e56]"
              />
              Pegawai aktif
            </label>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetForm}
              className="rounded-lg border border-[#d8e2e0] bg-white px-4 py-2 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
            >
              Kosongkan
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f5e56] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0d4f48] whitespace-nowrap cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              {nipLama ? 'Simpan Perubahan' : 'Simpan Pegawai'}
            </button>
          </div>
        </div>
      </form>

      {/* Table */}
      <section className="rounded-2xl border border-[#d8e2e0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e8eeed] px-5 py-4">
          <div className="relative w-full max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#506663]" />
            <input
              type="text"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1); }}
              placeholder="Cari nama, NIP, atau WA..."
              className="w-full rounded-lg border border-[#d8e2e0] bg-[#f9fbfa] py-1.5 pl-9 pr-3 text-xs focus:border-[#0f5e56] focus:bg-white focus:outline-none"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleExport('xlsx')}
              className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
            >
              Unduh Excel
            </button>
            <button
              type="button"
              onClick={() => handleExport('pdf')}
              className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] whitespace-nowrap cursor-pointer"
            >
              Unduh PDF
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-[#e8eeed] bg-[#f9fbfa] text-xs text-[#506663]">
              <tr>
                <th className="px-5 py-2.5 font-medium">Pegawai</th>
                <th className="px-4 py-2.5 font-medium">Status / Gol</th>
                <th className="px-4 py-2.5 font-medium">Shift</th>
                <th className="px-4 py-2.5 font-medium">WhatsApp</th>
                <th className="px-5 py-2.5 text-right font-medium">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#e8eeed]">
              {visible.map((p) => (
                <tr key={p.nip} className="hover:bg-[#f9fbfa]">
                  <td className="px-5 py-3">
                    <div className="font-medium text-[#102624]">
                      {p.nama}
                      {!p.aktif && <span className="ml-2 text-xs text-[#b91c1c]">· Nonaktif</span>}
                    </div>
                    <div className="text-xs text-[#506663]">
                      <span className="font-mono tabular-nums">{p.nip}</span> · {p.jabatan || '-'}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-[#102624] whitespace-nowrap">
                    {p.statusKepegawaian || '-'} {p.golongan ? `· ${p.golongan}` : ''}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-[#102624] tabular-nums whitespace-nowrap">
                    Shift {p.shift}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    {p.noWa ? (
                      <div>
                        <span className="font-mono text-[#102624] tabular-nums">{p.noWa}</span>
                        <span className={`ml-1.5 ${p.waAktif ? 'text-[#15803d]' : 'text-[#506663]'}`}>
                          · {p.waAktif ? 'Aktif' : 'Mati'}
                        </span>
                      </div>
                    ) : (
                      <span className="text-[#b45309]">Belum diisi</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setNipLama(p.nip);
                          setForm({
                            nip: p.nip,
                            nama: p.nama,
                            jabatan: p.jabatan,
                            statusKepegawaian: p.statusKepegawaian,
                            jenisPtk: p.jenisPtk,
                            golongan: p.golongan,
                            shift: p.shift,
                            noWa: p.noWa,
                            waAktif: p.waAktif,
                            aktif: p.aktif,
                          });
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
                      >
                        Edit
                      </button>
                      <ConfirmButton
                        label="Hapus"
                        onConfirm={() => {
                          onDeletePegawai(p.nip);
                          if (nipLama === p.nip) resetForm();
                          onNotify('Pegawai dihapus.', 'info');
                        }}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-xs text-[#506663]">
                    Tidak ada pegawai yang cocok dengan pencarian.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e8eeed] px-5 py-3 text-xs text-[#506663]">
          <span className="tabular-nums">
            Halaman {safePage} dari {totalPages} ({sorted.length} pegawai)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => p - 1)}
              className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1 text-xs font-medium text-[#102624] disabled:opacity-40 cursor-pointer"
            >
              Sebelumnya
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="rounded-lg border border-[#d8e2e0] bg-white px-3 py-1 text-xs font-medium text-[#102624] disabled:opacity-40 cursor-pointer"
            >
              Berikutnya
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
