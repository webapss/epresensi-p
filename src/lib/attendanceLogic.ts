import {
  HariLibur,
  JadwalHari,
  LokasiTitik,
  Pegawai,
  PresensiRecord,
  RekapHarianRow,
} from '../types/epresensi';

export const STATUS_KEPEGAWAIAN_LIST = ['PNS', 'PPPK', 'PPPKPW', 'TKS'] as const;
export const GOLONGAN_LIST = [
  'IV.d', 'IV.c', 'IV.b', 'IV.a',
  'III.d', 'III.c', 'III.b', 'III.a',
  'II.d', 'II.c', 'II.b', 'II.a',
  'XII', 'XI', 'X', 'IX', 'VIII', 'VII', 'VI', 'V', 'IV', 'III', 'II', 'I',
] as const;
export const HARI_LIST = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'] as const;
export const BULAN_LIST = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
] as const;
export const ABSEN_STATUS = ['Izin', 'Sakit', 'Alpa'] as const;

export const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export const formatMinutes = (m: number): string =>
  `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export function rentangShift(h: JadwalHari) {
  const m = toMinutes(h.masuk);
  const setelah = (t: string, batas: number) => {
    const x = toMinutes(t);
    return x < batas ? x + 1440 : x;
  };
  const b = setelah(h.batas, m);
  const p = setelah(h.pulang, b);
  return { m, b, p, a: h.akhir ? setelah(h.akhir, p) : null };
}

export function tentukanPresensi(
  hariIni: string,
  kemarin: string,
  kiniMenit: number,
  jadwalShift: JadwalHari[],
  liburList: HariLibur[],
  riwayatPegawai: PresensiRecord[],
): { tanggal: string; jenis: 'Masuk' | 'Pulang'; status: 'Tepat waktu' | 'Terlambat' | 'Pulang' } {
  const liburMap = new Map(liburList.map((l) => [l.tanggal, l.keterangan]));

  const shiftTgl = (tgl: string) => {
    if (liburMap.has(tgl)) return null;
    const h = jadwalShift[new Date(`${tgl}T00:00:00Z`).getUTCDay()];
    return h && h.masuk && h.batas && h.pulang ? rentangShift(h) : null;
  };

  const baris = (tgl: string) => riwayatPegawai.filter((r) => r.tanggal === tgl);

  // 1. Cek shift malam dari kemarin
  let tgl = kemarin;
  let r = shiftTgl(kemarin);
  let t = kiniMenit + 1440;
  const malam = Boolean(
    r &&
      r.p >= 1440 &&
      t <= (r.a ?? r.p + 240) &&
      !baris(kemarin).some((d) => d.jenis === 'Pulang' || (ABSEN_STATUS as readonly string[]).includes(d.status)) &&
      (baris(kemarin).length > 0 || t < r.p),
  );

  // 2. Shift hari ini
  if (!malam) {
    tgl = hariIni;
    r = shiftTgl(hariIni);
    t = kiniMenit;
    if (liburMap.has(hariIni)) {
      throw new Error(`Hari ini libur: ${liburMap.get(hariIni)}`);
    }
    if (!r) {
      throw new Error('Hari ini libur (tidak ada jadwal presensi).');
    }
  }

  const ada = baris(tgl);
  if (ada.some((d) => (ABSEN_STATUS as readonly string[]).includes(d.status))) {
    throw new Error(`Anda tercatat ${ada[0].status}. Hubungi admin.`);
  }
  if (ada.length >= 2) {
    throw new Error('Presensi masuk dan pulang sudah lengkap.');
  }
  if (ada.length === 0) {
    if (t < r!.m) {
      throw new Error(`Absen masuk dibuka pukul ${formatMinutes(r!.m)}.`);
    }
    return { tanggal: tgl, jenis: 'Masuk', status: t > r!.b ? 'Terlambat' : 'Tepat waktu' };
  }
  if (t < r!.p) {
    throw new Error(`Absen pulang baru dibuka pukul ${formatMinutes(r!.p)}${r!.p >= 1440 && !malam ? ' besok.' : '.'}`);
  }
  if (r!.a && t > r!.a) {
    throw new Error(`Batas absen pulang pukul ${formatMinutes(r!.a)} sudah lewat.`);
  }
  return { tanggal: tgl, jenis: 'Pulang', status: 'Pulang' };
}

export function haversineMeter(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (x: number) => (x * Math.PI) / 180;
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(Math.min(1, a))));
}

export function cekJarakLokasi(
  posisi: { lat: number; lng: number } | null,
  lokasiList: LokasiTitik[],
): { ok: boolean; jarak: number | null; namaTitik: string } {
  const aktif = lokasiList.filter((l) => l.lat !== '' && l.lng !== '' && Number(l.radius) > 0);
  if (!aktif.length) return { ok: true, jarak: null, namaTitik: 'Tanpa batas lokasi' };
  if (!posisi || !Number.isFinite(posisi.lat) || !Number.isFinite(posisi.lng)) {
    throw new Error('Lokasi GPS tidak terbaca. Aktifkan izin lokasi di browser Anda.');
  }
  const evaluasi = aktif.map((l) => ({
    nama: l.nama || `Lokasi ${l.slot}`,
    radius: Number(l.radius),
    jarak: haversineMeter(posisi.lat, posisi.lng, Number(l.lat), Number(l.lng)),
  }));
  const cocok = evaluasi.find((e) => e.jarak <= e.radius);
  if (cocok) return { ok: true, jarak: cocok.jarak, namaTitik: cocok.nama };
  evaluasi.sort((a, b) => a.jarak - a.radius - (b.jarak - b.radius));
  const d = evaluasi[0];
  throw new Error(`Anda di luar area presensi: ${d.jarak} m dari ${d.nama} (batas ${d.radius} m).`);
}

export function normalisasiWA(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return '62' + digits.slice(1);
  if (digits.startsWith('8')) return '62' + digits;
  return digits;
}

export function validasiNomorWA(raw: string): boolean {
  const norm = normalisasiWA(raw);
  return /^62\d{8,14}$/.test(norm);
}

export function formatTanggalID(tgl: string): string {
  if (!tgl) return '-';
  const parts = tgl.split('-').map(Number);
  const [y, m, d] = parts;
  if (!y || !m) return tgl;
  return (d ? `${d} ` : '') + (BULAN_LIST[m - 1] || '') + ` ${y}`;
}

export function formatRupiah(nominal: number): string {
  return 'Rp ' + Math.round(nominal || 0).toLocaleString('id-ID');
}

export function getTodayISO(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export function getNowTimeHHMMSS(): string {
  const d = new Date();
  return [d.getHours(), d.getMinutes(), d.getSeconds()]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
}

export function urutkanPegawai(list: Pegawai[]): Pegawai[] {
  const rank = (arr: readonly string[], v: string) => {
    const i = arr.indexOf(v);
    return String(i < 0 ? 99 : i).padStart(2, '0');
  };
  return [...list].sort((a, b) => {
    const ka = rank(STATUS_KEPEGAWAIAN_LIST, a.statusKepegawaian) + rank(GOLONGAN_LIST, a.golongan) + a.nama;
    const kb = rank(STATUS_KEPEGAWAIAN_LIST, b.statusKepegawaian) + rank(GOLONGAN_LIST, b.golongan) + b.nama;
    return ka.localeCompare(kb);
  });
}

export function buatRekapHarian(
  presensi: PresensiRecord[],
  pegawai: Pegawai[],
  dari: string,
  sampai: string,
): RekapHarianRow[] {
  const map = new Map<string, RekapHarianRow>();
  presensi
    .filter((r) => r.tanggal >= dari && r.tanggal <= sampai)
    .forEach((r) => {
      const key = `${r.tanggal}|${r.nip}`;
      const row: RekapHarianRow = map.get(key) || {
        tanggal: r.tanggal,
        nip: r.nip,
        nama: r.nama,
        jamMasuk: '-',
        jamPulang: '-',
        status: '-',
      };
      if (r.jenis === 'Masuk') {
        row.jamMasuk = r.jam;
        row.status = r.status || '-';
        row.fotoMasuk = r.fotoDataUrl || r.suratDataUrl;
        row.jarakMeter = r.jarakMeter ?? null;
      } else {
        row.jamPulang = r.jam;
        row.fotoPulang = r.fotoDataUrl;
      }
      map.set(key, row);
    });

  const orderMap = new Map(urutkanPegawai(pegawai).map((p, idx) => [p.nip, idx]));
  return [...map.values()].sort(
    (a, b) =>
      a.tanggal.localeCompare(b.tanggal) ||
      (orderMap.get(a.nip) ?? 9999) - (orderMap.get(b.nip) ?? 9999),
  );
}

export function buatRekapBulanan(
  bulan: string,
  pegawai: Pegawai[],
  presensi: PresensiRecord[],
  jadwal: JadwalHari[][],
  libur: HariLibur[],
): { header: string[]; rows: string[][]; statsByNip: Record<string, { hadir: number; terlambat: number; izin: number; sakit: number; alpa: number }> } {
  const [th, bl] = bulan.split('-').map(Number);
  const totalDays = new Date(th, bl, 0).getDate();
  const hariArr = Array.from({ length: totalDays }, (_, i) => String(i + 1).padStart(2, '0'));
  const liburSet = new Set(libur.map((l) => l.tanggal));
  const terurut = urutkanPegawai(pegawai);

  const byNipDay: Record<string, Record<string, { masuk?: string; pulang?: string; telat?: boolean; absen?: string }>> = {};
  terurut.forEach((p) => { byNipDay[p.nip] = {}; });

  presensi
    .filter((r) => r.tanggal.startsWith(bulan))
    .forEach((r) => {
      const d = r.tanggal.slice(8, 10);
      byNipDay[r.nip] = byNipDay[r.nip] || {};
      const cell = (byNipDay[r.nip][d] = byNipDay[r.nip][d] || {});
      if ((ABSEN_STATUS as readonly string[]).includes(r.status)) {
        cell.absen = r.status;
        return;
      }
      if (r.jenis === 'Masuk') {
        cell.masuk = r.jam.slice(0, 5);
        if (r.status === 'Terlambat') cell.telat = true;
      } else {
        cell.pulang = r.jam.slice(0, 5);
      }
    });

  const statsByNip: Record<string, { hadir: number; terlambat: number; izin: number; sakit: number; alpa: number }> = {};
  const rows = terurut.map((p) => {
    const daysData = byNipDay[p.nip] || {};
    const shiftIdx = Math.min(2, Math.max(0, (p.shift || 1) - 1));
    const vals = Object.values(daysData);
    const hadir = vals.filter((x) => x.masuk).length;
    const terlambat = vals.filter((x) => x.telat).length;
    const izin = vals.filter((x) => x.absen === 'Izin').length;
    const sakit = vals.filter((x) => x.absen === 'Sakit').length;
    const alpa = vals.filter((x) => x.absen === 'Alpa').length;
    statsByNip[p.nip] = { hadir, terlambat, izin, sakit, alpa };

    const cellCols = hariArr.map((d) => {
      const h = daysData[d];
      if (h?.absen) return h.absen[0];
      const tgl = `${bulan}-${d}`;
      const dow = new Date(th, bl - 1, Number(d)).getDay();
      if (!h && (liburSet.has(tgl) || !jadwal[shiftIdx]?.[dow]?.masuk)) return 'L';
      return h ? `${h.masuk || '-'}${h.telat ? ' (T)' : ''}\n${h.pulang || '-'}` : '-';
    });

    return [p.nip, p.nama, p.jabatan || '-', ...cellCols, String(hadir), String(terlambat), String(izin), String(sakit), String(alpa)];
  });

  return {
    header: ['NIP', 'Nama', 'Jabatan', ...hariArr, 'Hadir', 'Terlambat', 'Izin', 'Sakit', 'Alpa'],
    rows,
    statsByNip,
  };
}

export function renderWaTemplate(template: string, vars: Record<string, string | number>): string {
  return Object.entries(vars).reduce(
    (acc, [k, v]) => acc.replaceAll(`{{${k}}}`, String(v ?? '')),
    template,
  );
}

export function buatLinkWaMe(noWa: string, pesan: string): string {
  const norm = normalisasiWA(noWa);
  if (!norm) return '#';
  return `https://wa.me/${norm}?text=${encodeURIComponent(pesan)}`;
}

export async function sha256Salted(input: string, salt: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${input}`));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function generateSalt(): string {
  const arr = new Uint8Array(12);
  crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
