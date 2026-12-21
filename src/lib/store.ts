import { AppDatabase, JadwalHari, JadwalSemua, Pegawai, PresensiRecord } from '../types/epresensi';
import { getTodayISO } from './attendanceLogic';

const STORAGE_KEY = 'epresensi_supabase_migration_store_v1';

const emptyWeek = (): JadwalHari[] =>
  Array.from({ length: 7 }, () => ({ masuk: '', batas: '', pulang: '', akhir: '' }));

export const createDefaultJadwal = (): JadwalSemua => [
  emptyWeek().map((h, i) =>
    i >= 1 && i <= 6 ? { masuk: '06:00', batas: '07:15', pulang: '14:00', akhir: '' } : h,
  ),
  emptyWeek().map((h, i) =>
    i >= 1 && i <= 6 ? { masuk: '13:00', batas: '13:30', pulang: '20:00', akhir: '22:00' } : h,
  ),
  emptyWeek().map((h, i) =>
    i >= 1 && i <= 5 ? { masuk: '22:00', batas: '22:15', pulang: '06:00', akhir: '08:00' } : h,
  ),
];

export const createInitialDatabase = (): AppDatabase => {
  const today = getTodayISO(0);
  const yesterday = getTodayISO(-1);
  const currentMonth = today.slice(0, 7);

  const pegawai: Pegawai[] = [
    {
      nip: '197804122005011004',
      nama: 'Drs. Hendra Kusuma',
      jabatan: 'Kepala Sekolah',
      statusKepegawaian: 'PNS',
      jenisPtk: 'Kepala Sekolah',
      golongan: 'IV.b',
      shift: 1,
      noWa: '6281270001001',
      waAktif: true,
      kioskToken: 'a1b2c3d4-0001-4000-8000-000000000001',
      aktif: true,
    },
    {
      nip: '198407212009022008',
      nama: 'Siti Rahmawati, S.Pd.',
      jabatan: 'Guru Matematika',
      statusKepegawaian: 'PNS',
      jenisPtk: 'Guru Mapel',
      golongan: 'III.d',
      shift: 1,
      noWa: '6281270001002',
      waAktif: true,
      kioskToken: 'a1b2c3d4-0002-4000-8000-000000000002',
      aktif: true,
    },
    {
      nip: '198911032019031005',
      nama: 'Budi Santoso, S.Kom.',
      jabatan: 'Guru Informatika & Operator',
      statusKepegawaian: 'PPPK',
      jenisPtk: 'Guru Mapel',
      golongan: 'IX',
      shift: 1,
      noWa: '6281270001003',
      waAktif: true,
      kioskToken: 'a1b2c3d4-0003-4000-8000-000000000003',
      aktif: true,
    },
    {
      nip: '199203182022212011',
      nama: 'Dewi Lestari, S.Pd.',
      jabatan: 'Guru Bahasa Indonesia',
      statusKepegawaian: 'PPPK',
      jenisPtk: 'Guru Mapel',
      golongan: 'IX',
      shift: 1,
      noWa: '6281270001004',
      waAktif: true,
      kioskToken: 'a1b2c3d4-0004-4000-8000-000000000004',
      aktif: true,
    },
    {
      nip: '199506252023211002',
      nama: 'Rizky Pratama, S.Pd.',
      jabatan: 'Guru PJOK',
      statusKepegawaian: 'PPPKPW',
      jenisPtk: 'Guru Mapel',
      golongan: 'VII',
      shift: 1,
      noWa: '6281270001005',
      waAktif: true,
      kioskToken: 'a1b2c3d4-0005-4000-8000-000000000005',
      aktif: true,
    },
    {
      nip: '199801092024012003',
      nama: 'Nurul Hidayah',
      jabatan: 'Staf Tata Usaha',
      statusKepegawaian: 'TKS',
      jenisPtk: 'Tenaga Administrasi',
      golongan: '',
      shift: 2,
      noWa: '6281270001006',
      waAktif: true,
      kioskToken: 'a1b2c3d4-0006-4000-8000-000000000006',
      aktif: true,
    },
  ];

  const presensi: PresensiRecord[] = [
    {
      id: 'p-1',
      tanggal: today,
      jam: '06:48:12',
      nip: pegawai[0].nip,
      nama: pegawai[0].nama,
      jenis: 'Masuk',
      status: 'Tepat waktu',
      jarakMeter: 18,
      sumber: 'kiosk',
    },
    {
      id: 'p-2',
      tanggal: today,
      jam: '07:05:44',
      nip: pegawai[1].nip,
      nama: pegawai[1].nama,
      jenis: 'Masuk',
      status: 'Tepat waktu',
      jarakMeter: 24,
      sumber: 'kiosk',
    },
    {
      id: 'p-3',
      tanggal: today,
      jam: '07:28:09',
      nip: pegawai[2].nip,
      nama: pegawai[2].nama,
      jenis: 'Masuk',
      status: 'Terlambat',
      jarakMeter: 31,
      sumber: 'kiosk',
    },
    {
      id: 'p-4',
      tanggal: today,
      jam: '-',
      nip: pegawai[3].nip,
      nama: pegawai[3].nama,
      jenis: 'Masuk',
      status: 'Izin',
      sumber: 'admin',
    },
    {
      id: 'p-5',
      tanggal: yesterday,
      jam: '06:55:19',
      nip: pegawai[0].nip,
      nama: pegawai[0].nama,
      jenis: 'Masuk',
      status: 'Tepat waktu',
      jarakMeter: 12,
      sumber: 'kiosk',
    },
    {
      id: 'p-6',
      tanggal: yesterday,
      jam: '14:12:03',
      nip: pegawai[0].nip,
      nama: pegawai[0].nama,
      jenis: 'Pulang',
      status: 'Pulang',
      jarakMeter: 15,
      sumber: 'kiosk',
    },
    {
      id: 'p-7',
      tanggal: yesterday,
      jam: '07:02:11',
      nip: pegawai[1].nip,
      nama: pegawai[1].nama,
      jenis: 'Masuk',
      status: 'Tepat waktu',
      jarakMeter: 20,
      sumber: 'kiosk',
    },
    {
      id: 'p-8',
      tanggal: yesterday,
      jam: '14:04:50',
      nip: pegawai[1].nip,
      nama: pegawai[1].nama,
      jenis: 'Pulang',
      status: 'Pulang',
      jarakMeter: 19,
      sumber: 'kiosk',
    },
  ];

  return {
    pegawai,
    presensi,
    jadwal: createDefaultJadwal(),
    libur: [
      { tanggal: `${currentMonth}-25`, keterangan: 'Hari Libur Nasional' },
    ],
    lokasi: [
      { slot: 1, nama: 'Kampus Utama', lat: '-5.1901', lng: '103.9304', radius: '150' },
      { slot: 2, nama: '', lat: '', lng: '', radius: '' },
      { slot: 3, nama: '', lat: '', lng: '', radius: '' },
    ],
    tukin: [
      { bulan: currentMonth, nip: pegawai[0].nip, total: 2500000, pctTerlambat: 1.5, pctAlpa: 5, pctSakit: 1 },
      { bulan: currentMonth, nip: pegawai[1].nip, total: 1800000, pctTerlambat: 1.5, pctAlpa: 5, pctSakit: 1 },
    ],
    instansi: {
      nama: 'SMP Negeri 2 Krui',
      logoDataUrl: '',
      atasanTempat: 'Krui',
      atasanTanggal: '',
      atasanNama: 'Drs. Hendra Kusuma',
      atasanNip: '197804122005011004',
    },
    lisensi: [
      {
        kode: 'EPRS-2026-DEMO-0001',
        nama: 'SMP Negeri 2 Krui',
        mulai: '2026-01-01',
        akhir: '2027-12-31',
        aktif: true,
      },
    ],
    users: [], // Akun admin lokal pertama dibuat lewat setup form aman (tanpa password hardcoded!)
    waSettings: {
      provider: 'fonnte',
      senderLabel: 'TU e-Presensi',
      autoMasuk: true,
      autoTerlambat: true,
      autoPulang: true,
      autoAbsen: true,
    },
    waTemplates: [
      {
        kode: 'masuk',
        judul: 'Notifikasi Absen Masuk',
        isiPesan: 'Halo *{{nama}}*, presensi *MASUK* Anda pada {{tanggal}} pukul {{jam}} tercatat *{{status}}*. Terima kasih. — {{sekolah}}',
        aktif: true,
      },
      {
        kode: 'terlambat',
        judul: 'Notifikasi Terlambat',
        isiPesan: 'Halo *{{nama}}*, presensi *MASUK* Anda pada {{tanggal}} pukul {{jam}} tercatat *Terlambat*. Mohon perhatiannya untuk kedatangan berikutnya. — {{sekolah}}',
        aktif: true,
      },
      {
        kode: 'pulang',
        judul: 'Notifikasi Absen Pulang',
        isiPesan: 'Halo *{{nama}}*, presensi *PULANG* Anda pada {{tanggal}} pukul {{jam}} telah tercatat. Hati-hati di perjalanan. — {{sekolah}}',
        aktif: true,
      },
      {
        kode: 'absen',
        judul: 'Pemberitahuan Izin / Sakit / Alpa',
        isiPesan: 'Yth. *{{nama}}*, status kehadiran Anda pada {{tanggal}} diperbarui admin menjadi *{{status}}*. Hubungi TU bila ada koreksi. — {{sekolah}}',
        aktif: true,
      },
      {
        kode: 'pengingat',
        judul: 'Pengingat Belum Presensi',
        isiPesan: 'Pengingat presensi {{sekolah}}: Yth. *{{nama}}*, hingga pukul {{jam}} ({{tanggal}}) Anda belum tercatat absen {{jenis}}. Mohon segera melakukan presensi.',
        aktif: true,
      },
      {
        kode: 'rekap',
        judul: 'Ringkasan Kehadiran Bulanan',
        isiPesan: 'Rekap {{sekolah}} periode {{tanggal}} untuk *{{nama}}* (NIP {{nip}}): Hadir {{hadir}} hari, Terlambat {{terlambat}}, Izin {{izin}}, Sakit {{sakit}}, Alpa {{alpa}}.',
        aktif: true,
      },
    ],
    waLogs: [
      {
        id: 'wl-1',
        pegawaiNip: pegawai[0].nip,
        namaPenerima: pegawai[0].nama,
        noWa: pegawai[0].noWa,
        kategori: 'masuk',
        pesan: `Halo *${pegawai[0].nama}*, presensi *MASUK* Anda pada ${today} pukul 06:48:12 tercatat *Tepat waktu*. Terima kasih. — SMP Negeri 2 Krui`,
        status: 'terkirim',
        provider: 'fonnte',
        createdAt: `${today}T06:48:14`,
      },
      {
        id: 'wl-2',
        pegawaiNip: pegawai[2].nip,
        namaPenerima: pegawai[2].nama,
        noWa: pegawai[2].noWa,
        kategori: 'terlambat',
        pesan: `Halo *${pegawai[2].nama}*, presensi *MASUK* Anda pada ${today} pukul 07:28:09 tercatat *Terlambat*. Mohon perhatiannya untuk kedatangan berikutnya. — SMP Negeri 2 Krui`,
        status: 'terkirim',
        provider: 'fonnte',
        createdAt: `${today}T07:28:11`,
      },
      {
        id: 'wl-3',
        pegawaiNip: pegawai[3].nip,
        namaPenerima: pegawai[3].nama,
        noWa: pegawai[3].noWa,
        kategori: 'absen',
        pesan: `Yth. *${pegawai[3].nama}*, status kehadiran Anda pada ${today} diperbarui admin menjadi *Izin*. Hubungi TU bila ada koreksi. — SMP Negeri 2 Krui`,
        status: 'antre',
        provider: 'fonnte',
        createdAt: `${today}T08:05:00`,
      },
    ],
    auditLogs: [
      {
        id: 'al-1',
        actorNama: 'Sistem Migrasi',
        aksi: 'inisialisasi_skema',
        target: 'Database',
        detail: 'Struktur database e-Presensi siap dipakai dan terhubung ke skema Supabase.',
        createdAt: `${today}T06:00:00`,
      },
    ],
  };
};

export function loadDatabase(): AppDatabase {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialDatabase();
    const parsed = JSON.parse(raw) as Partial<AppDatabase>;
    const fallback = createInitialDatabase();
    return {
      ...fallback,
      ...parsed,
      pegawai: Array.isArray(parsed.pegawai) ? parsed.pegawai : fallback.pegawai,
      presensi: Array.isArray(parsed.presensi) ? parsed.presensi : fallback.presensi,
      jadwal: Array.isArray(parsed.jadwal) && parsed.jadwal.length === 3 ? parsed.jadwal : fallback.jadwal,
      libur: Array.isArray(parsed.libur) ? parsed.libur : fallback.libur,
      lokasi: Array.isArray(parsed.lokasi) ? parsed.lokasi : fallback.lokasi,
      tukin: Array.isArray(parsed.tukin) ? parsed.tukin : fallback.tukin,
      users: Array.isArray(parsed.users) ? parsed.users : fallback.users,
      waTemplates: Array.isArray(parsed.waTemplates) && parsed.waTemplates.length ? parsed.waTemplates : fallback.waTemplates,
      waLogs: Array.isArray(parsed.waLogs) ? parsed.waLogs : fallback.waLogs,
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : fallback.auditLogs,
    };
  } catch {
    return createInitialDatabase();
  }
}

export function saveDatabase(db: AppDatabase): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(db));
  } catch {
    // Abaikan kuota penuh saat demo offline
  }
}
