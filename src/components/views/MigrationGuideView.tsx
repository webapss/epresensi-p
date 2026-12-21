import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Circle,
  Copy,
  Download,
  Image as ImageIcon,
  Maximize2,
  Upload,
  X,
} from 'lucide-react';
import { LegacyBackupFormat, Pegawai } from '../../types/epresensi';
import { MIGRATION_ARTIFACTS } from '../../lib/migrationArtifacts';
import { ConversionSummary, convertLegacyBackupToSql, exportTextFile } from '../../lib/exporters';

interface MigrationGuideViewProps {
  onImportLegacyPegawai?: (list: Pegawai[]) => { tambah: number; ubah: number; gagal: number };
  onNotify: (msg: string, tone?: 'info' | 'success' | 'error') => void;
}

const PROGRESS_KEY = 'epresensi_install_checklist_v1';

interface VisualGuideStep {
  id: string;
  no: string;
  title: string;
  subtitle: string;
  image: string;
  imageAlt: string;
  imageCaption: string;
  actions: string[];
  cmd?: string;
  cmdLabel?: string;
  warning?: string;
}

const VISUAL_STEPS: VisualGuideStep[] = [
  {
    id: 'step-1',
    no: '01',
    title: 'Buat Akun & Proyek Baru di Supabase',
    subtitle: 'Siapkan database PostgreSQL cloud dan ambil alamat URL serta Publishable/Anon Key.',
    image: '/src/assets/images/guide_step1_supabase_project_1797840113762.jpg',
    imageAlt: 'Ilustrasi membuat proyek baru di Supabase, memilih region Singapore ap-southeast-1, dan menyalin Project URL serta anon key',
    imageCaption: 'Panel Supabase: pilih region Singapore (ap-southeast-1), lalu salin Project URL dan anon key dari menu Settings → API.',
    actions: [
      'Buka https://supabase.com lalu login memakai akun GitHub atau email Anda.',
      'Klik "New project", isi nama proyek (misal: epresensi-sekolah), dan buat Database Password yang kuat lalu simpan di password manager.',
      'Pilih Region: Southeast Asia (Singapore · ap-southeast-1) agar akses dari Indonesia cepat.',
      'Setelah proyek aktif (~1–2 menit), buka Settings → API (atau Data API) lalu salin dua nilai: Project URL dan anon / publishable key.',
    ],
    warning: 'Jangan pernah menyalin atau menempel service_role key ke GitHub Secrets, file .env frontend, atau browser.',
  },
  {
    id: 'step-2',
    no: '02',
    title: 'Jalankan Skema SQL Aman & Impor Data Lama',
    subtitle: 'Buat 13 tabel relasional, aturan keamanan RLS, RPC kiosk, dan bucket Storage privat.',
    image: '/src/assets/images/guide_step2_sql_editor_1797840113820.jpg',
    imageAlt: 'Ilustrasi Supabase SQL Editor menjalankan migrasi tabel pegawai, presensi, wa_logs, dan profiles dengan Row Level Security',
    imageCaption: 'Supabase SQL Editor: jalankan 001_initial_schema.sql terlebih dahulu, kemudian 002_safe_rpc_and_functions.sql.',
    actions: [
      'Di sidebar Supabase, buka menu SQL Editor → klik "New query".',
      'Buka sub-tab "Berkas SQL & Kode" di halaman ini, salin isi 001_initial_schema.sql, tempel ke SQL Editor, lalu klik Run.',
      'Buat query baru, salin isi 002_safe_rpc_and_functions.sql, lalu klik Run.',
      'Periksa menu Table Editor (pastikan muncul tabel pegawai, presensi, jadwal_shift, hari_libur, lokasi_presensi, tukin, profiles, wa_logs, dll.) dan menu Storage (bucket presensi-foto dan surat-izin berstatus Private).',
      'Jika punya Backup_Presensi_*.json dari Apps Script lama, ubah lewat sub-tab "Konverter Backup JSON" lalu jalankan file migrasi_data_epresensi.sql di SQL Editor.',
    ],
  },
  {
    id: 'step-3',
    no: '03',
    title: 'Buat Akun Superadmin Pertama di Supabase Auth',
    subtitle: 'Gantikan sistem password lama dengan autentikasi Supabase dan penetapan peran RBAC.',
    image: '/src/assets/images/guide_step3_auth_superadmin_1797840114005.jpg',
    imageAlt: 'Ilustrasi manajemen pengguna di Supabase Authentication untuk menambah user dan menetapkan peran superadmin',
    imageCaption: 'Authentication → Users: tambahkan akun admin utama, lalu naikkan perannya menjadi superadmin di tabel public.profiles.',
    actions: [
      'Buka menu Authentication → Users → klik "Add user" → pilih "Create new user".',
      'Masukkan email aktif Anda dan password kuat (minimal 8 karakter), centang "Auto Confirm User", lalu simpan.',
      'Buka kembali SQL Editor dan jalankan perintah SQL di bawah ini (ganti dengan email Anda) untuk menaikkan peran menjadi superadmin.',
      'Selanjutnya Anda bisa menambah akun admin, operator, atau pegawai langsung dari menu "Manajemen User" di dalam dashboard aplikasi.',
    ],
    cmd: `UPDATE public.profiles\nSET role = 'superadmin', aktif = true\nWHERE email = 'email-admin-anda@domain.com';`,
    cmdLabel: 'SQL promosi superadmin',
  },
  {
    id: 'step-4',
    no: '04',
    title: 'Pasang Secret WhatsApp & Deploy Edge Functions',
    subtitle: 'Aktifkan endpoint server-side untuk presensi GPS/kamera, notifikasi WA otomatis, dan manajemen user.',
    image: '/src/assets/images/guide_step4_edge_secrets_1797840115405.jpg',
    imageAlt: 'Ilustrasi terminal CLI mendeploy Supabase Edge Functions (presensi-checkin, send-wa-notification, admin-manage-user) beserta token rahasia WhatsApp',
    imageCaption: 'Supabase Edge Functions: token WhatsApp disimpan sebagai secret server-side, lalu deploy ketiga fungsi menggunakan Supabase CLI.',
    actions: [
      'Install Node.js (versi 20 atau 22) di komputer Anda, lalu buka terminal di dalam folder proyek hasil clone/unduh GitHub.',
      'Login ke Supabase CLI dan hubungkan ke proyek Anda memakai Project Ref (kode acak di URL dashboard Supabase).',
      'Simpan rahasia provider WhatsApp (Fonnte / Wablas / Meta Cloud API) ke Supabase Secrets—bukan di file kode.',
      'Deploy ketiga Edge Functions dengan perintah CLI di bawah ini.',
    ],
    cmd: `npx supabase login\nnpx supabase link --project-ref GANTI_PROJECT_REF\nnpx supabase secrets set WA_PROVIDER=fonnte WA_API_TOKEN=TOKEN_WA_ANDA INTERNAL_WA_KEY=KUNCI_ACAK_PANJANG\nnpx supabase functions deploy presensi-checkin --no-verify-jwt\nnpx supabase functions deploy send-wa-notification\nnpx supabase functions deploy admin-manage-user`,
    cmdLabel: 'Perintah Supabase CLI',
    warning: 'Gunakan perintah openssl rand -hex 24 (atau generator acak 32+ karakter) untuk mengisi INTERNAL_WA_KEY agar komunikasi internal tetap aman.',
  },
  {
    id: 'step-5',
    no: '05',
    title: 'Upload ke GitHub, Atur Secrets & Aktifkan GitHub Pages',
    subtitle: 'Siapkan build otomatis setiap kali Anda memperbarui kode di branch main.',
    image: '/src/assets/images/guide_step5_github_secrets_1797840115941.jpg',
    imageAlt: 'Ilustrasi pengaturan repositori GitHub menambahkan Repository Secrets dan mengaktifkan deployment GitHub Pages via GitHub Actions',
    imageCaption: 'GitHub Repository Settings: isi dua secrets (VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY), lalu ubah Source Pages ke "GitHub Actions".',
    actions: [
      'Buat repositori baru di GitHub (contoh: epresensi-pegawai) lalu push seluruh kode proyek termasuk folder .github/workflows/deploy-pages.yml.',
      'Penting untuk GitHub Pages: jika URL situs Anda memakai nama repo (https://username.github.io/epresensi-pegawai/), tambahkan base: "/epresensi-pegawai/" di dalam defineConfig() pada vite.config.ts sebelum push.',
      'Di repositori GitHub, buka Settings → Secrets and variables → Actions → klik "New repository secret".',
      'Tambahkan persis dua secret: VITE_SUPABASE_URL (Project URL Supabase) dan VITE_SUPABASE_ANON_KEY (anon/publishable key Supabase).',
      'Buka Settings → Pages → pada bagian Build and deployment / Source, pilih "GitHub Actions".',
    ],
    cmd: `git init\ngit add .\ngit commit -m "Deploy e-Presensi Supabase + GitHub Pages"\ngit branch -M main\ngit remote add origin https://github.com/USERNAME/epresensi-pegawai.git\ngit push -u origin main`,
    cmdLabel: 'Perintah push ke GitHub',
  },
  {
    id: 'step-6',
    no: '06',
    title: 'Verifikasi Deploy & Akses Aplikasi Online',
    subtitle: 'Pastikan workflow GitHub Actions berwarna hijau, lalu uji kiosk presensi & notifikasi WA.',
    image: '/src/assets/images/guide_step6_live_deploy_1797840116050.jpg',
    imageAlt: 'Ilustrasi pipeline CI/CD GitHub Actions selesai hijau dan aplikasi e-Presensi aktif di desktop admin serta ponsel pegawai',
    imageCaption: 'Pipeline selesai: aplikasi e-Presensi aktif diakses dari komputer admin maupun smartphone pegawai melalui alamat GitHub Pages HTTPS.',
    actions: [
      'Buka tab "Actions" di repositori GitHub. Tunggu workflow "Deploy e-Presensi ke GitHub Pages" selesai dengan tanda centang hijau (sekitar 1–2 menit).',
      'Buka tautan publik yang muncul (format: https://username.github.io/epresensi-pegawai/). GitHub Pages otomatis memakai HTTPS sehingga kamera dan GPS browser dapat berjalan.',
      'Klik "Masuk Admin", login dengan email superadmin yang sudah dibuat pada Langkah 03.',
      'Uji kelengkapan: tambah/impor pegawai beserta nomor WhatsApp (08xx → 628xx), atur jadwal shift & lokasi GPS, uji kirim 1 notifikasi WA, lalu arsipkan deployment Google Apps Script lama.',
    ],
    warning: 'Jika halaman GitHub Pages tampil kosong putih, periksa kembali nilai base di vite.config.ts agar sama persis dengan nama repositori GitHub Anda (dengan tanda / di awal dan akhir).',
  },
];

const ARCH_COMPARISON = [
  ['Sheet Pegawai (7 kolom)', 'Tabel public.pegawai + kolom no_wa, wa_aktif, kiosk_token (UUID acak)'],
  ['Sheet Presensi + Foto Drive', 'Tabel public.presensi + bucket privat presensi-foto & surat-izin (Signed URL)'],
  ['Sheet Tukin', 'Tabel public.tukin dengan FK ON UPDATE CASCADE & CHECK 0–100%'],
  ['PropertiesService JADWAL/LOKASI/LIBUR', 'Tabel relasional jadwal_shift, lokasi_presensi (max 3), hari_libur'],
  ['PropertiesService PASS / ADMIN / SUPER_PASS', 'Supabase Auth (auth.users) + tabel public.profiles + RBAC & trigger anti-eskalasi'],
  ['hash_(nip, "cari") (salt statis)', 'UUID acak kiosk_token per pegawai melalui RPC SECURITY DEFINER'],
  ['doPost(e) + CacheService 30 menit', 'Supabase Edge Functions (Deno) + JWT session Supabase Auth + PostgreSQL RLS'],
  ['Tidak ada notifikasi WhatsApp', 'Tabel wa_settings, wa_templates, wa_logs + Edge Function send-wa-notification'],
  ['Ekspor XLSX/PDF lewat temp Google Sheet', 'Client-side SheetJS (xlsx) & jsPDF (A4/F4) langsung di GitHub Pages'],
];

const TROUBLESHOOTING = [
  {
    issue: 'Halaman GitHub Pages putih kosong / aset 404',
    fix: 'Tambahkan properti base: "/nama-repo/" di vite.config.ts (sesuaikan nama repositori GitHub Anda), commit, lalu push ulang.',
  },
  {
    issue: 'Kamera atau GPS tidak mau terbuka saat dibuka di HP',
    fix: 'Pastikan alamat diawali https:// (GitHub Pages default HTTPS) dan izin Kamera/Lokasi di browser disetel ke "Izinkan".',
  },
  {
    issue: 'Error "permission denied" saat membaca tabel Supabase',
    fix: 'Pastikan akun sudah memiliki baris di public.profiles dengan aktif = true dan role yang sesuai (superadmin / admin / operator).',
  },
  {
    issue: 'Notifikasi WhatsApp masuk status gagal',
    fix: 'Periksa masa aktif & token WA gateway Anda, pastikan format nomor diawali 628..., lalu cek ulang supabase secrets list.',
  },
];

function loadCheckedSteps(): string[] {
  try {
    const raw = localStorage.getItem(PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : [];
  } catch {
    return [];
  }
}

export function MigrationGuideView({ onImportLegacyPegawai, onNotify }: MigrationGuideViewProps) {
  const [section, setSection] = useState<'visual' | 'converter' | 'artifacts' | 'compare'>('visual');
  const [checked, setChecked] = useState<string[]>(() => loadCheckedSteps());
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [zoomed, setZoomed] = useState<VisualGuideStep | null>(null);
  const [selectedArtifactId, setSelectedArtifactId] = useState(MIGRATION_ARTIFACTS[0].id);
  const [copiedId, setCopiedId] = useState('');
  const [conversion, setConversion] = useState<ConversionSummary | null>(null);

  const activeArtifact =
    MIGRATION_ARTIFACTS.find((a) => a.id === selectedArtifactId) || MIGRATION_ARTIFACTS[0];

  const toggleStep = (id: string) => {
    setChecked((prev) => {
      const next = prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id];
      try {
        localStorage.setItem(PROGRESS_KEY, JSON.stringify(next));
      } catch {
        // ignore storage quota
      }
      return next;
    });
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(''), 1800);
      onNotify('Kode disalin ke clipboard.', 'success');
    } catch {
      onNotify('Gagal menyalin otomatis. Gunakan tombol Unduh.', 'error');
    }
  };

  const handleConvertLegacyJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text()) as LegacyBackupFormat;
      const summary = convertLegacyBackupToSql(parsed);
      setConversion(summary);
      onNotify(
        `Konversi selesai: ${summary.pegawaiCount} pegawai, ${summary.presensiCount} presensi, ${summary.tukinCount} Tukin siap dimigrasikan.`,
        'success',
      );
    } catch (err) {
      onNotify((err as Error).message, 'error');
    }
  };

  const doneCount = checked.length;
  const pctDone = Math.round((doneCount / VISUAL_STEPS.length) * 100);

  return (
    <div className="space-y-6">
      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap rounded-lg border border-[#d8e2e0] bg-white p-1">
          {([
            ['visual', 'Panduan Visual (6 Tahap)'],
            ['converter', 'Konverter Backup JSON'],
            ['artifacts', 'Berkas SQL & Kode'],
            ['compare', 'Peta Migrasi & Keamanan'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                section === id ? 'bg-[#0f5e56] text-white' : 'text-[#394f4c] hover:text-[#102624]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="text-xs text-[#506663] tabular-nums">
          Progres instalasi: <span className="font-semibold text-[#102624]">{doneCount} / {VISUAL_STEPS.length}</span> tahap ({pctDone}%)
        </div>
      </div>

      {/* SECTION 1: PANDUAN VISUAL BERGAMBAR */}
      {section === 'visual' && (
        <div className="space-y-6">
          {/* Progress header card */}
          <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div className="max-w-2xl">
                <h2 className="text-lg font-semibold text-[#102624]">
                  Panduan Instalasi &amp; Deploy: Supabase + GitHub Pages
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-[#506663]">
                  Ikuti 6 tahap bergambar di bawah ini dari pembuatan proyek database hingga aplikasi e-Presensi dapat diakses online secara aman. Klik gambar mana saja untuk memperbesar.
                </p>
              </div>
              <span className="font-mono text-sm font-semibold text-[#0f5e56] tabular-nums">
                {pctDone}% selesai
              </span>
            </div>
            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#e8eeed]">
              <div
                className="h-full bg-[#0f5e56] transition-all duration-300"
                style={{ width: `${pctDone}%` }}
              />
            </div>
          </section>

          {/* 6 Visual Step Cards */}
          <div className="space-y-6">
            {VISUAL_STEPS.map((step) => {
              const isDone = checked.includes(step.id);
              const imgFailed = failedImages[step.id];

              return (
                <article
                  key={step.id}
                  className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6"
                >
                  <div className="grid gap-6 lg:grid-cols-12 items-start">
                    {/* Left: Illustration */}
                    <div className="lg:col-span-5">
                      <figure>
                        <button
                          type="button"
                          onClick={() => !imgFailed && setZoomed(step)}
                          className="group relative block w-full overflow-hidden rounded-xl border border-[#d8e2e0] bg-[#f4f7f6] aspect-[16/9] text-left cursor-pointer"
                          aria-label={`Perbesar ilustrasi langkah ${step.no}`}
                        >
                          {!imgFailed ? (
                            <>
                              <img
                                src={step.image}
                                alt={step.imageAlt}
                                referrerPolicy="no-referrer"
                                onError={() => setFailedImages((p) => ({ ...p, [step.id]: true }))}
                                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
                              />
                              <span className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-lg bg-[#102624]/80 px-2.5 py-1 text-[11px] font-medium text-white opacity-90 transition-opacity group-hover:opacity-100">
                                <Maximize2 className="h-3 w-3" />
                                Perbesar
                              </span>
                            </>
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-[#506663]">
                              <ImageIcon className="h-6 w-6 text-[#0f5e56]" />
                              <span className="text-xs font-medium text-[#102624]">Langkah {step.no}: {step.title}</span>
                            </div>
                          )}
                        </button>
                        <figcaption className="mt-2 text-xs leading-relaxed text-[#506663]">
                          {step.imageCaption}
                        </figcaption>
                      </figure>
                    </div>

                    {/* Right: Text Instructions */}
                    <div className="lg:col-span-7 space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="font-mono text-xs font-semibold text-[#0f5e56] tabular-nums">
                            Langkah {step.no}
                          </p>
                          <h3 className="mt-0.5 text-base font-semibold text-[#102624]">
                            {step.title}
                          </h3>
                          <p className="mt-1 text-xs text-[#506663]">{step.subtitle}</p>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleStep(step.id)}
                          className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                            isDone
                              ? 'border-[#0f5e56] bg-[#edf5f4] text-[#0b423c]'
                              : 'border-[#d8e2e0] bg-white text-[#394f4c] hover:bg-[#f4f7f6]'
                          }`}
                        >
                          {isDone ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Circle className="h-3.5 w-3.5" />}
                          {isDone ? 'Selesai' : 'Tandai selesai'}
                        </button>
                      </div>

                      <ol className="space-y-2 text-sm text-[#102624]">
                        {step.actions.map((act, idx) => (
                          <li key={idx} className="flex items-start gap-2.5">
                            <span className="mt-0.5 font-mono text-xs text-[#506663] tabular-nums">
                              {idx + 1}.
                            </span>
                            <span className="leading-relaxed text-xs sm:text-[13px]">{act}</span>
                          </li>
                        ))}
                      </ol>

                      {step.cmd && (
                        <div className="rounded-xl border border-[#d8e2e0] bg-[#102624] p-3.5">
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-[#a3c2be]">
                              {step.cmdLabel || 'Perintah Terminal / SQL'}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(step.id, step.cmd || '')}
                              className="inline-flex items-center gap-1 rounded-md border border-white/20 px-2.5 py-1 text-[11px] text-white hover:bg-white/10 cursor-pointer"
                            >
                              {copiedId === step.id ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                              {copiedId === step.id ? 'Disalin' : 'Salin'}
                            </button>
                          </div>
                          <pre className="overflow-x-auto font-mono text-[11px] leading-relaxed text-[#e3eeec]">
                            {step.cmd}
                          </pre>
                        </div>
                      )}

                      {step.warning && (
                        <p className="rounded-xl border border-[#e8d5a8] bg-[#fdf8ec] px-3.5 py-2.5 text-xs leading-relaxed text-[#6b4f12]">
                          <strong>Catatan penting:</strong> {step.warning}
                        </p>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Troubleshooting */}
          <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-[#102624]">
              Pemecahan Masalah Umum (Troubleshooting)
            </h2>
            <div className="mt-4 divide-y divide-[#e8eeed]">
              {TROUBLESHOOTING.map((t) => (
                <div key={t.issue} className="grid gap-1 py-3 sm:grid-cols-12 sm:gap-4 text-xs">
                  <p className="font-semibold text-[#102624] sm:col-span-5">{t.issue}</p>
                  <p className="leading-relaxed text-[#506663] sm:col-span-7">{t.fix}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* SECTION 2: KONVERTER BACKUP JSON */}
      {section === 'converter' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-[#102624]">
                Konverter Backup JSON Lama ke SQL PostgreSQL Aman
              </h2>
              <p className="mt-1 text-xs text-[#506663]">
                Unggah berkas <code className="font-mono">Backup_Presensi_*.json</code> dari aplikasi lama Anda. Proses berjalan sepenuhnya di browser tanpa mengirim data ke server pihak ketiga.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-xl bg-[#0f5e56] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#0d4f48] whitespace-nowrap cursor-pointer">
              <Upload className="h-4 w-4" />
              Pilih Berkas Backup (.json)
              <input type="file" accept=".json" onChange={handleConvertLegacyJson} className="sr-only" />
            </label>
          </div>

          {!conversion && (
            <div className="mt-6 rounded-xl border border-dashed border-[#c7d6d3] bg-[#f9fbfa] p-8 text-center text-xs text-[#506663]">
              Belum ada berkas backup yang dipilih. Ekspor terlebih dahulu dari menu <strong>Backup data</strong> di aplikasi e-Presensi lama Anda, lalu unggah di sini untuk menghasilkan skrip SQL aman.
            </div>
          )}

          {conversion && (
            <div className="mt-5 space-y-4 border-t border-[#e8eeed] pt-4">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 text-xs">
                <div>
                  <p className="text-[#506663]">Pegawai</p>
                  <p className="font-mono text-xl font-semibold text-[#102624] tabular-nums">{conversion.pegawaiCount}</p>
                </div>
                <div>
                  <p className="text-[#506663]">Presensi</p>
                  <p className="font-mono text-xl font-semibold text-[#102624] tabular-nums">{conversion.presensiCount}</p>
                </div>
                <div>
                  <p className="text-[#506663]">Data Tukin</p>
                  <p className="font-mono text-xl font-semibold text-[#102624] tabular-nums">{conversion.tukinCount}</p>
                </div>
                <div>
                  <p className="text-[#506663]">Hash Lama Dibuang</p>
                  <p className="font-mono text-xl font-semibold text-[#0f5e56] tabular-nums">{conversion.skippedHashes.length}</p>
                </div>
              </div>

              {conversion.skippedHashes.length > 0 && (
                <p className="text-xs text-[#506663]">
                  Properti kredensial lama yang diabaikan demi keamanan: <span className="font-mono text-[#102624]">{conversion.skippedHashes.join(', ')}</span>.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    exportTextFile(conversion.sqlContent, 'migrasi_data_epresensi.sql', 'application/sql;charset=utf-8')
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f5e56] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  Unduh migrasi_data_epresensi.sql
                </button>
                <button
                  type="button"
                  onClick={() => handleCopy('converted-sql', conversion.sqlContent)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8e2e0] bg-white px-4 py-2 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
                >
                  {copiedId === 'converted-sql' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  Salin SQL
                </button>
                {onImportLegacyPegawai && conversion.parsedPegawai.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      const res = onImportLegacyPegawai(conversion.parsedPegawai);
                      onNotify(`Impor pratinjau pegawai: ${res.tambah} ditambah, ${res.ubah} diperbarui.`, 'success');
                    }}
                    className="rounded-lg border border-[#0f5e56] bg-white px-4 py-2 text-xs font-semibold text-[#0f5e56] hover:bg-[#edf5f4] cursor-pointer"
                  >
                    Muat Pegawai ke Pratinjau
                  </button>
                )}
              </div>

              <pre className="max-h-72 overflow-auto rounded-xl border border-[#d8e2e0] bg-[#102624] p-4 font-mono text-[11px] leading-relaxed text-[#e3eeec]">
                {conversion.sqlContent}
              </pre>
            </div>
          )}
        </section>
      )}

      {/* SECTION 3: BERKAS SQL & KODE */}
      {section === 'artifacts' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[#102624]">
                Berkas Skema SQL, Edge Functions &amp; GitHub Actions
              </h2>
              <p className="mt-0.5 text-xs text-[#506663]">
                Salin atau unduh langsung berkas produksi yang siap dijalankan di Supabase dan GitHub.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleCopy(activeArtifact.id, activeArtifact.content)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#d8e2e0] bg-white px-3 py-1.5 text-xs font-medium text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
              >
                {copiedId === activeArtifact.id ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                Salin Berkas
              </button>
              <button
                type="button"
                onClick={() =>
                  exportTextFile(
                    activeArtifact.content,
                    activeArtifact.filename.split('/').pop() || activeArtifact.filename,
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f5e56] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0d4f48] cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh
              </button>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5">
            {MIGRATION_ARTIFACTS.map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setSelectedArtifactId(a.id)}
                className={`rounded-md border px-2.5 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  a.id === activeArtifact.id
                    ? 'border-[#0f5e56] bg-[#edf5f4] text-[#0b423c]'
                    : 'border-[#d8e2e0] bg-white text-[#506663] hover:text-[#102624]'
                }`}
              >
                {a.label}
              </button>
            ))}
          </div>

          <p className="mt-3 text-xs text-[#506663]">{activeArtifact.summary}</p>
          <pre className="mt-2.5 max-h-[520px] overflow-auto rounded-xl border border-[#d8e2e0] bg-[#102624] p-4 font-mono text-[11px] leading-relaxed text-[#e3eeec]">
            {activeArtifact.content}
          </pre>
        </section>
      )}

      {/* SECTION 4: PETA MIGRASI & KEAMANAN */}
      {section === 'compare' && (
        <section className="rounded-2xl border border-[#d8e2e0] bg-white p-5 sm:p-6">
          <h2 className="text-base font-semibold text-[#102624]">
            Perbandingan Arsitektur &amp; Peningkatan Keamanan
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-[#506663] max-w-3xl">
            Pemetaan lengkap dari skrip Google Apps Script &amp; Google Sheets lama ke arsitektur Supabase PostgreSQL, RLS, Edge Functions, dan GitHub Pages.
          </p>

          <div className="mt-5 overflow-x-auto border-t border-[#e8eeed] pt-4">
            <table className="w-full text-left text-xs">
              <thead className="text-[#506663]">
                <tr className="border-b border-[#e8eeed]">
                  <th className="py-2 pr-4 font-medium">Sistem Lama (Apps Script &amp; Sheet)</th>
                  <th className="py-2 font-medium">Sistem Baru (Supabase &amp; GitHub)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#e8eeed] text-[#102624]">
                {ARCH_COMPARISON.map(([oldWay, newWay]) => (
                  <tr key={oldWay}>
                    <td className="py-2.5 pr-4 text-[#506663]">{oldWay}</td>
                    <td className="py-2.5 font-medium">{newWay}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Image Lightbox Modal */}
      {zoomed && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-[#102624]/85 p-4"
          onClick={() => setZoomed(null)}
        >
          <div
            className="w-full max-w-5xl rounded-2xl border border-[#d8e2e0] bg-white p-4 sm:p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 pb-3">
              <div>
                <p className="font-mono text-xs font-semibold text-[#0f5e56]">Langkah {zoomed.no}</p>
                <h3 className="text-base font-semibold text-[#102624]">{zoomed.title}</h3>
              </div>
              <button
                type="button"
                aria-label="Tutup pratinjau gambar"
                onClick={() => setZoomed(null)}
                className="rounded-lg border border-[#d8e2e0] p-1.5 text-[#102624] hover:bg-[#f4f7f6] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-hidden rounded-xl border border-[#e8eeed] bg-[#f4f7f6]">
              <img
                src={zoomed.image}
                alt={zoomed.imageAlt}
                referrerPolicy="no-referrer"
                className="max-h-[72vh] w-full object-contain"
              />
            </div>
            <p className="mt-3 text-xs text-[#506663]">{zoomed.imageCaption}</p>
          </div>
        </div>
      )}
    </div>
  );
}
