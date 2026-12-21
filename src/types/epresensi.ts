export type AppRole = 'superadmin' | 'admin' | 'operator' | 'pegawai';

export type StatusKepegawaian = '' | 'PNS' | 'PPPK' | 'PPPKPW' | 'TKS';
export type JenisPresensi = 'Masuk' | 'Pulang';
export type StatusPresensi = 'Tepat waktu' | 'Terlambat' | 'Pulang' | 'Izin' | 'Sakit' | 'Alpa';
export type WaProvider = 'fonnte' | 'wablas' | 'meta_cloud' | 'manual_link';
export type WaLogStatus = 'antre' | 'terkirim' | 'gagal' | 'dilewati';
export type WaTemplateKode = 'masuk' | 'terlambat' | 'pulang' | 'absen' | 'pengingat' | 'rekap';

export interface Pegawai {
  nip: string;
  nama: string;
  jabatan: string;
  statusKepegawaian: StatusKepegawaian;
  jenisPtk: string;
  golongan: string;
  shift: 1 | 2 | 3;
  noWa: string;
  waAktif: boolean;
  kioskToken: string;
  aktif: boolean;
}

export interface PresensiRecord {
  id: string;
  tanggal: string; // YYYY-MM-DD
  jam: string; // HH:MM:SS atau '-'
  nip: string;
  nama: string;
  jenis: JenisPresensi;
  status: StatusPresensi;
  fotoDataUrl?: string; // preview lokal atau signed url storage
  suratDataUrl?: string;
  lat?: number | null;
  lng?: number | null;
  jarakMeter?: number | null;
  sumber: 'kiosk' | 'admin' | 'migrasi';
}

export interface JadwalHari {
  masuk: string; // HH:MM
  batas: string; // HH:MM
  pulang: string; // HH:MM
  akhir: string; // HH:MM opsional
}

export type JadwalSemua = [JadwalHari[], JadwalHari[], JadwalHari[]];

export interface HariLibur {
  tanggal: string; // YYYY-MM-DD
  keterangan: string;
}

export interface LokasiTitik {
  slot: 1 | 2 | 3;
  nama: string;
  lat: string;
  lng: string;
  radius: string;
}

export interface TukinItem {
  bulan: string; // YYYY-MM
  nip: string;
  total: number;
  pctTerlambat: number;
  pctAlpa: number;
  pctSakit: number;
}

export interface InstansiSettings {
  nama: string;
  logoDataUrl: string;
  atasanTempat: string;
  atasanTanggal: string;
  atasanNama: string;
  atasanNip: string;
  kioskPinSalt?: string;
  kioskPinHash?: string;
}

export interface LisensiItem {
  kode: string;
  nama: string;
  mulai: string;
  akhir: string;
  aktif: boolean;
}

export interface UserProfile {
  id: string;
  email: string;
  nama: string;
  role: AppRole;
  pegawaiNip: string;
  noWa: string;
  aktif: boolean;
  lastLogin?: string;
  passwordSalt?: string; // khusus mode preview lokal (hash SHA-256)
  passwordHash?: string;
}

export interface WaSettings {
  provider: WaProvider;
  senderLabel: string;
  autoMasuk: boolean;
  autoTerlambat: boolean;
  autoPulang: boolean;
  autoAbsen: boolean;
}

export interface WaTemplate {
  kode: WaTemplateKode;
  judul: string;
  isiPesan: string;
  aktif: boolean;
}

export interface WaLogItem {
  id: string;
  pegawaiNip: string;
  namaPenerima: string;
  noWa: string;
  kategori: string;
  pesan: string;
  status: WaLogStatus;
  provider: WaProvider;
  errorDetail?: string;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  actorNama: string;
  aksi: string;
  target: string;
  detail: string;
  createdAt: string;
}

export interface PrintSettings {
  orientasi: 'Potret' | 'Lanskap';
  kertas: 'A4' | 'F4';
  kiri: number;
  kanan: number;
  atas: number;
  bawah: number;
}

export interface RekapHarianRow {
  tanggal: string;
  nip: string;
  nama: string;
  jamMasuk: string;
  jamPulang: string;
  status: string;
  fotoMasuk?: string;
  fotoPulang?: string;
  jarakMeter?: number | null;
}

export interface LegacyBackupFormat {
  app: string;
  waktu?: string;
  tabel: {
    Pegawai?: string[][];
    Presensi?: string[][];
    Tukin?: string[][];
  };
  setelan?: Record<string, string>;
}

export interface AppDatabase {
  pegawai: Pegawai[];
  presensi: PresensiRecord[];
  jadwal: JadwalSemua;
  libur: HariLibur[];
  lokasi: LokasiTitik[];
  tukin: TukinItem[];
  instansi: InstansiSettings;
  lisensi: LisensiItem[];
  users: UserProfile[];
  waSettings: WaSettings;
  waTemplates: WaTemplate[];
  waLogs: WaLogItem[];
  auditLogs: AuditLogItem[];
}

export type AdminTabId =
  | 'overview'
  | 'pegawai'
  | 'whatsapp'
  | 'users'
  | 'rekap'
  | 'jadwal'
  | 'lokasi'
  | 'tukin'
  | 'identitas'
  | 'migrasi';
