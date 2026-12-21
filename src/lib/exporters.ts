import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  AppDatabase,
  InstansiSettings,
  LegacyBackupFormat,
  Pegawai,
  PrintSettings,
  StatusKepegawaian,
} from '../types/epresensi';
import {
  formatTanggalID,
  getTodayISO,
  normalisasiWA,
  STATUS_KEPEGAWAIAN_LIST,
} from './attendanceLogic';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportTextFile(content: string, filename: string, mime = 'text/plain;charset=utf-8') {
  triggerDownload(new Blob([content], { type: mime }), filename);
}

export function exportExcelTable(
  sheetName: string,
  filename: string,
  header: string[],
  rows: (string | number)[][],
  colWidths?: number[],
) {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([header, ...rows]);
  if (colWidths) {
    ws['!cols'] = colWidths.map((wch) => ({ wch }));
  }
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
}

export function downloadTemplatePegawai() {
  exportExcelTable(
    'Pegawai',
    'Format_Data_Pegawai_Supabase.xlsx',
    ['NIP', 'Nama', 'Jabatan', 'Status Kepegawaian', 'Jenis PTK', 'Golongan', 'Shift', 'No WhatsApp'],
    [['198001012005011001', 'Contoh (hapus baris ini)', 'Staf', 'PNS', 'Pegawai', 'III.a', '1', '081234567890']],
    [22, 30, 20, 20, 18, 10, 8, 18],
  );
}

export function exportPdfTable(
  titleLines: string[],
  filename: string,
  header: string[],
  rows: string[][],
  print: PrintSettings,
  instansi: InstansiSettings,
  footerNotes: string[] = [],
) {
  const isF4 = print.kertas === 'F4';
  const doc = new jsPDF({
    orientation: print.orientasi === 'Lanskap' ? 'landscape' : 'portrait',
    unit: 'mm',
    format: isF4 ? [215, 330] : 'a4',
  });

  const left = Math.max(5, print.kiri * 10);
  const right = Math.max(5, print.kanan * 10);
  const top = Math.max(5, print.atas * 10);
  const bottom = Math.max(5, print.bawah * 10);
  const pageWidth = doc.internal.pageSize.getWidth();

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(titleLines[0] || `Rekap Kehadiran ${instansi.nama}`, pageWidth / 2, top + 4, { align: 'center' });
  if (titleLines[1]) {
    doc.setFontSize(10);
    doc.setFont('helvetica', 'normal');
    doc.text(titleLines[1], pageWidth / 2, top + 10, { align: 'center' });
  }

  autoTable(doc, {
    startY: top + (titleLines[1] ? 15 : 10),
    margin: { left, right, bottom },
    head: [header],
    body: rows,
    theme: 'grid',
    styles: {
      fontSize: header.length > 15 ? 5.5 : 8,
      cellPadding: header.length > 15 ? 1 : 2.2,
      lineColor: [200, 212, 210],
      lineWidth: 0.2,
      textColor: [16, 38, 36],
    },
    headStyles: {
      fillColor: [15, 94, 86],
      textColor: 255,
      fontStyle: 'bold',
    },
  });

  const finalY = (doc as jsPDF & { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || top + 30;
  let y = finalY + 8;
  if (footerNotes.length) {
    doc.setFontSize(8);
    doc.setFont('helvetica', 'normal');
    footerNotes.forEach((n) => {
      doc.text(n, left, y);
      y += 4;
    });
  }

  if (instansi.atasanNama) {
    const signX = pageWidth - right - 60;
    const tglTtd = formatTanggalID(instansi.atasanTanggal || getTodayISO());
    doc.setFontSize(9);
    doc.text(`${instansi.atasanTempat ? instansi.atasanTempat + ', ' : ''}${tglTtd}`, signX, Math.max(y, finalY + 12));
    doc.text(`Kepala ${instansi.nama}`.trim(), signX, Math.max(y, finalY + 12) + 5);
    doc.setFont('helvetica', 'bold');
    doc.text(instansi.atasanNama, signX, Math.max(y, finalY + 12) + 22);
    doc.setFont('helvetica', 'normal');
    if (instansi.atasanNip) {
      doc.text(`NIP. ${instansi.atasanNip}`, signX, Math.max(y, finalY + 12) + 27);
    }
  }

  doc.save(filename);
}

export function exportDatabaseBackupJson(db: AppDatabase) {
  const payload = {
    app: 'presensi-supabase',
    versi: 2,
    waktu: new Date().toISOString().slice(0, 16).replace('T', '_').replace(':', ''),
    data: {
      ...db,
      // Jangan pernah mengekspor password hash ke berkas backup!
      users: db.users.map(({ passwordHash: _ph, passwordSalt: _ps, ...u }) => u),
      instansi: {
        ...db.instansi,
        kioskPinHash: undefined,
        kioskPinSalt: undefined,
      },
    },
  };
  exportTextFile(
    JSON.stringify(payload, null, 2),
    `Backup_ePresensi_Supabase_${payload.waktu}.json`,
    'application/json',
  );
}

// ---------- Konverter Backup JSON Apps Script Lama -> SQL PostgreSQL Aman ----------
const sqlStr = (val: unknown): string => {
  const s = String(val ?? '').replace(/\0/g, '').trim();
  return `'${s.replaceAll("'", "''")}'`;
};

export interface ConversionSummary {
  pegawaiCount: number;
  presensiCount: number;
  tukinCount: number;
  skippedHashes: string[];
  hasJadwal: boolean;
  hasLokasi: boolean;
  hasLibur: boolean;
  hasSekolah: boolean;
  sqlContent: string;
  parsedPegawai: Pegawai[];
}

export function convertLegacyBackupToSql(backup: LegacyBackupFormat): ConversionSummary {
  if (!backup || backup.app !== 'presensi' || !backup.tabel) {
    throw new Error('Berkas bukan backup valid dari aplikasi e-Presensi Apps Script (properti "app": "presensi" tidak ditemukan).');
  }

  const lines: string[] = [
    '-- =====================================================================',
    '-- Skrip Migrasi Data Aman: Google Sheets (Apps Script) -> Supabase PostgreSQL',
    `-- Sumber backup waktu: ${backup.waktu || 'tidak diketahui'}`,
    '-- Catatan keamanan: Hash password lama (ADMIN/KUNCI/PASS) DIABAIKAN.',
    '-- Buat akun administrator melalui Supabase Auth setelah impor ini.',
    '-- =====================================================================',
    '',
    'BEGIN;',
    '',
  ];

  const skippedHashes: string[] = [];
  const setelan = backup.setelan || {};
  ['ADMIN', 'KUNCI', 'PASS', 'SUPER_PASS'].forEach((k) => {
    if (k in setelan) skippedHashes.push(k);
  });

  // 1. Pegawai
  const rawPegawai = Array.isArray(backup.tabel.Pegawai) ? backup.tabel.Pegawai : [];
  const parsedPegawai: Pegawai[] = [];
  lines.push('-- 1. Data Pegawai');
  rawPegawai.forEach((r) => {
    const nip = String(r[0] || '').trim();
    const nama = String(r[1] || '').trim();
    if (!/^\d{5,20}$/.test(nip) || !nama) return;
    const jabatan = String(r[2] || '').trim();
    const rawStatus = String(r[3] || '').trim().toUpperCase();
    const status = (STATUS_KEPEGAWAIAN_LIST as readonly string[]).includes(rawStatus)
      ? (rawStatus as StatusKepegawaian)
      : '';
    const jenisPtk = String(r[4] || '').trim();
    const gol = String(r[5] || '').trim();
    const shift = ['1', '2', '3'].includes(String(r[6] || '')) ? (Number(r[6]) as 1 | 2 | 3) : 1;
    const noWa = r[7] ? normalisasiWA(String(r[7])) : '';

    parsedPegawai.push({
      nip,
      nama,
      jabatan,
      statusKepegawaian: status,
      jenisPtk,
      golongan: gol,
      shift,
      noWa,
      waAktif: true,
      kioskToken: crypto.randomUUID(),
      aktif: true,
    });

    lines.push(
      `INSERT INTO public.pegawai (nip, nama, jabatan, status_kepegawaian, jenis_ptk, golongan, shift, no_wa) VALUES (${sqlStr(nip)}, ${sqlStr(nama)}, ${sqlStr(jabatan)}, ${sqlStr(status)}, ${sqlStr(jenisPtk)}, ${sqlStr(gol)}, ${shift}, ${noWa ? sqlStr(noWa) : 'NULL'}) ON CONFLICT (nip) DO UPDATE SET nama = EXCLUDED.nama, jabatan = EXCLUDED.jabatan, status_kepegawaian = EXCLUDED.status_kepegawaian, jenis_ptk = EXCLUDED.jenis_ptk, golongan = EXCLUDED.golongan, shift = EXCLUDED.shift;`,
    );
  });

  // 2. Presensi
  const rawPresensi = Array.isArray(backup.tabel.Presensi) ? backup.tabel.Presensi : [];
  let presensiCount = 0;
  lines.push('', '-- 2. Data Presensi (foto Drive URL lama dicatat di kolom catatan untuk migrasi storage bertahap)');
  const validJenis = new Set(['Masuk', 'Pulang']);
  const validStatus = new Set(['Tepat waktu', 'Terlambat', 'Pulang', 'Izin', 'Sakit', 'Alpa']);
  const validNips = new Set(parsedPegawai.map((p) => p.nip));

  rawPresensi.forEach((r) => {
    const tanggal = String(r[0] || '').trim();
    const jam = String(r[1] || '-').trim();
    const nip = String(r[2] || '').trim();
    const nama = String(r[3] || '').trim();
    const jenis = validJenis.has(String(r[4])) ? String(r[4]) : 'Masuk';
    const fotoLama = String(r[5] || '').trim();
    const status = validStatus.has(String(r[6])) ? String(r[6]) : (jenis === 'Pulang' ? 'Pulang' : 'Tepat waktu');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(tanggal) || !validNips.has(nip)) return;
    presensiCount++;
    lines.push(
      `INSERT INTO public.presensi (tanggal, jam, pegawai_nip, nama_snapshot, jenis, status, catatan, sumber) VALUES (${sqlStr(tanggal)}::date, ${sqlStr(jam)}, ${sqlStr(nip)}, ${sqlStr(nama)}, ${sqlStr(jenis)}::public.jenis_presensi, ${sqlStr(status)}::public.status_presensi, ${fotoLama ? sqlStr('Legacy Drive: ' + fotoLama) : 'NULL'}, 'migrasi') ON CONFLICT (tanggal, pegawai_nip, jenis) DO NOTHING;`,
    );
  });

  // 3. Tukin
  const rawTukin = Array.isArray(backup.tabel.Tukin) ? backup.tabel.Tukin : [];
  let tukinCount = 0;
  lines.push('', '-- 3. Data Tunjangan Kinerja (Tukin)');
  rawTukin.forEach((r) => {
    const bulan = String(r[0] || '').trim();
    const nip = String(r[1] || '').trim();
    if (!/^\d{4}-\d{2}$/.test(bulan) || !validNips.has(nip)) return;
    const total = Number(r[2]) || 0;
    const pT = Number(r[3]) || 0;
    const pA = Number(r[4]) || 0;
    const pS = Number(r[5]) || 0;
    tukinCount++;
    lines.push(
      `INSERT INTO public.tukin (bulan, pegawai_nip, total_tukin, pct_terlambat, pct_alpa, pct_sakit) VALUES (${sqlStr(bulan)}, ${sqlStr(nip)}, ${total}, ${pT}, ${pA}, ${pS}) ON CONFLICT (bulan, pegawai_nip) DO UPDATE SET total_tukin = EXCLUDED.total_tukin, pct_terlambat = EXCLUDED.pct_terlambat, pct_alpa = EXCLUDED.pct_alpa, pct_sakit = EXCLUDED.pct_sakit;`,
    );
  });

  // 4. Setelan aman (tanpa hash password)
  let hasJadwal = false;
  if (setelan.JADWAL) {
    try {
      const jRaw = JSON.parse(setelan.JADWAL);
      const shifts = Array.isArray(jRaw[0]) ? jRaw : [jRaw];
      lines.push('', '-- 4. Jadwal Shift');
      shifts.slice(0, 3).forEach((week: Array<Record<string, string>>, sIdx: number) => {
        if (!Array.isArray(week)) return;
        week.slice(0, 7).forEach((h, hIdx) => {
          lines.push(
            `INSERT INTO public.jadwal_shift (shift, hari, jam_masuk, batas_telat, jam_pulang, batas_pulang) VALUES (${sIdx + 1}, ${hIdx}, ${sqlStr(h?.masuk)}, ${sqlStr(h?.batas)}, ${sqlStr(h?.pulang)}, ${sqlStr(h?.akhir)}) ON CONFLICT (shift, hari) DO UPDATE SET jam_masuk = EXCLUDED.jam_masuk, batas_telat = EXCLUDED.batas_telat, jam_pulang = EXCLUDED.jam_pulang, batas_pulang = EXCLUDED.batas_pulang;`,
          );
        });
      });
      hasJadwal = true;
    } catch {
      // skip invalid JSON
    }
  }

  let hasLokasi = false;
  if (setelan.LOKASI) {
    try {
      const lRaw = [].concat(JSON.parse(setelan.LOKASI));
      lines.push('', '-- 5. Lokasi Geofencing');
      lRaw.slice(0, 3).forEach((l: { nama?: string; lat?: number; lng?: number; radius?: number }, idx: number) => {
        if (l && Number.isFinite(Number(l.lat)) && Number.isFinite(Number(l.lng)) && Number(l.radius) > 0) {
          lines.push(
            `INSERT INTO public.lokasi_presensi (slot, nama, lat, lng, radius_m) VALUES (${idx + 1}, ${sqlStr(l.nama)}, ${Number(l.lat)}, ${Number(l.lng)}, ${Math.round(Number(l.radius))}) ON CONFLICT (slot) DO UPDATE SET nama = EXCLUDED.nama, lat = EXCLUDED.lat, lng = EXCLUDED.lng, radius_m = EXCLUDED.radius_m;`,
          );
          hasLokasi = true;
        }
      });
    } catch {
      // skip invalid JSON
    }
  }

  let hasLibur = false;
  if (setelan.LIBUR) {
    try {
      const libRaw = JSON.parse(setelan.LIBUR) as Record<string, string>;
      lines.push('', '-- 6. Hari Libur');
      Object.entries(libRaw).forEach(([tgl, ket]) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(tgl) && ket) {
          lines.push(
            `INSERT INTO public.hari_libur (tanggal, keterangan) VALUES (${sqlStr(tgl)}::date, ${sqlStr(String(ket).slice(0, 60))}) ON CONFLICT (tanggal) DO UPDATE SET keterangan = EXCLUDED.keterangan;`,
          );
          hasLibur = true;
        }
      });
    } catch {
      // skip
    }
  }

  let hasSekolah = false;
  if (setelan.SEKOLAH || setelan.ATASAN) {
    let atasan: { tempat?: string; tanggal?: string; nama?: string; nip?: string } = {};
    try {
      atasan = setelan.ATASAN ? JSON.parse(setelan.ATASAN) : {};
    } catch {
      atasan = {};
    }
    lines.push('', '-- 7. Identitas Instansi & Atasan');
    lines.push(
      `UPDATE public.instansi_settings SET nama_instansi = ${sqlStr(setelan.SEKOLAH || 'SMP Negeri')}, atasan_tempat = ${sqlStr(atasan.tempat || '')}, atasan_tanggal = ${atasan.tanggal && /^\d{4}-\d{2}-\d{2}$/.test(atasan.tanggal) ? sqlStr(atasan.tanggal) + '::date' : 'NULL'}, atasan_nama = ${sqlStr(atasan.nama || '')}, atasan_nip = ${sqlStr(atasan.nip || '')} WHERE id = 1;`,
    );
    hasSekolah = true;
  }

  lines.push('', 'COMMIT;', '');

  return {
    pegawaiCount: parsedPegawai.length,
    presensiCount,
    tukinCount,
    skippedHashes,
    hasJadwal,
    hasLokasi,
    hasLibur,
    hasSekolah,
    sqlContent: lines.join('\n'),
    parsedPegawai,
  };
}
