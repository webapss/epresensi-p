-- =====================================================================
-- e-Presensi Pegawai: Skema Migrasi Aman (Supabase PostgreSQL + RLS)
-- Menggantikan: Google Sheets (Pegawai, Presensi, Tukin) & PropertiesService
-- =====================================================================

-- 1. Ekstensi yang dibutuhkan
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 2. Enum Peran & Status
DO $$ BEGIN
  CREATE TYPE public.app_role AS ENUM ('superadmin', 'admin', 'operator', 'pegawai');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.jenis_presensi AS ENUM ('Masuk', 'Pulang');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.status_presensi AS ENUM (
    'Tepat waktu', 'Terlambat', 'Pulang', 'Izin', 'Sakit', 'Alpa'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.wa_status AS ENUM ('antre', 'terkirim', 'gagal', 'dilewati');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Fungsi utilitas updated_at
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- 4. Tabel Profiles (terhubung ke Supabase Auth `auth.users`)
CREATE TABLE IF NOT EXISTS public.profiles (
  id          uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email       text UNIQUE,
  nama        text NOT NULL CHECK (char_length(trim(nama)) >= 2),
  role        public.app_role NOT NULL DEFAULT 'pegawai',
  pegawai_nip text,
  no_wa       text,
  aktif       boolean NOT NULL DEFAULT true,
  last_login  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 5. Tabel Pegawai (migrasi dari Sheet "Pegawai" + kolom WhatsApp & token kiosk acak)
CREATE TABLE IF NOT EXISTS public.pegawai (
  nip                 text PRIMARY KEY CHECK (nip ~ '^\d{5,20}$'),
  nama                text NOT NULL CHECK (char_length(trim(nama)) >= 1),
  jabatan             text NOT NULL DEFAULT '',
  status_kepegawaian  text NOT NULL DEFAULT ''
                      CHECK (status_kepegawaian IN ('', 'PNS', 'PPPK', 'PPPKPW', 'TKS')),
  jenis_ptk           text NOT NULL DEFAULT '',
  golongan            text NOT NULL DEFAULT ''
                      CHECK (golongan IN ('', 'IV.d','IV.c','IV.b','IV.a','III.d','III.c','III.b','III.a',
                        'II.d','II.c','II.b','II.a','XII','XI','X','IX','VIII','VII','VI','V','IV','III','II','I')),
  shift               smallint NOT NULL DEFAULT 1 CHECK (shift BETWEEN 1 AND 3),
  no_wa               text CHECK (no_wa IS NULL OR no_wa = '' OR no_wa ~ '^62\d{8,14}$'),
  wa_aktif            boolean NOT NULL DEFAULT true,
  kiosk_token         uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  aktif               boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS profiles_pegawai_nip_fkey;
ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_pegawai_nip_fkey
  FOREIGN KEY (pegawai_nip) REFERENCES public.pegawai(nip)
  ON UPDATE CASCADE ON DELETE SET NULL;

-- 6. Tabel Presensi (migrasi dari Sheet "Presensi" + koordinat & Storage path privat)
CREATE TABLE IF NOT EXISTS public.presensi (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tanggal      date NOT NULL,
  jam          text NOT NULL, -- format HH:MM:SS atau '-' untuk absen izin/sakit/alpa
  pegawai_nip  text NOT NULL REFERENCES public.pegawai(nip)
               ON UPDATE CASCADE ON DELETE RESTRICT,
  nama_snapshot text NOT NULL,
  jenis        public.jenis_presensi NOT NULL,
  status       public.status_presensi NOT NULL,
  foto_path    text,          -- path di bucket privat `presensi-foto`
  surat_path   text,          -- path di bucket privat `surat-izin`
  lat          double precision,
  lng          double precision,
  jarak_meter  integer,
  catatan      text,
  sumber       text NOT NULL DEFAULT 'kiosk' CHECK (sumber IN ('kiosk', 'admin', 'migrasi')),
  created_by   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT presensi_unik_harian UNIQUE (tanggal, pegawai_nip, jenis)
);

CREATE INDEX IF NOT EXISTS idx_presensi_tanggal ON public.presensi (tanggal DESC);
CREATE INDEX IF NOT EXISTS idx_presensi_nip_tgl ON public.presensi (pegawai_nip, tanggal DESC);

-- 7. Tabel Jadwal Shift (migrasi dari Property "JADWAL": 3 shift x 7 hari)
CREATE TABLE IF NOT EXISTS public.jadwal_shift (
  shift       smallint NOT NULL CHECK (shift BETWEEN 1 AND 3),
  hari        smallint NOT NULL CHECK (hari BETWEEN 0 AND 6), -- 0 = Minggu ... 6 = Sabtu
  jam_masuk   text NOT NULL DEFAULT '' CHECK (jam_masuk = '' OR jam_masuk ~ '^\d{2}:\d{2}$'),
  batas_telat text NOT NULL DEFAULT '' CHECK (batas_telat = '' OR batas_telat ~ '^\d{2}:\d{2}$'),
  jam_pulang  text NOT NULL DEFAULT '' CHECK (jam_pulang = '' OR jam_pulang ~ '^\d{2}:\d{2}$'),
  batas_pulang text NOT NULL DEFAULT '' CHECK (batas_pulang = '' OR batas_pulang ~ '^\d{2}:\d{2}$'),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (shift, hari)
);

-- 8. Tabel Hari Libur (migrasi dari Property "LIBUR")
CREATE TABLE IF NOT EXISTS public.hari_libur (
  tanggal    date PRIMARY KEY,
  keterangan text NOT NULL CHECK (char_length(trim(keterangan)) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Tabel Lokasi Presensi / Geofencing (maksimal 3 titik)
CREATE TABLE IF NOT EXISTS public.lokasi_presensi (
  slot       smallint PRIMARY KEY CHECK (slot BETWEEN 1 AND 3),
  nama       text NOT NULL DEFAULT '',
  lat        double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng        double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m   integer NOT NULL CHECK (radius_m > 0 AND radius_m <= 50000),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Tabel Tunjangan Kinerja / Tukin (migrasi dari Sheet "Tukin")
CREATE TABLE IF NOT EXISTS public.tukin (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bulan         text NOT NULL CHECK (bulan ~ '^\d{4}-\d{2}$'),
  pegawai_nip   text NOT NULL REFERENCES public.pegawai(nip)
                ON UPDATE CASCADE ON DELETE CASCADE,
  total_tukin   numeric(14,2) NOT NULL CHECK (total_tukin >= 0),
  pct_terlambat numeric(5,2) NOT NULL DEFAULT 0 CHECK (pct_terlambat BETWEEN 0 AND 100),
  pct_alpa      numeric(5,2) NOT NULL DEFAULT 0 CHECK (pct_alpa BETWEEN 0 AND 100),
  pct_sakit     numeric(5,2) NOT NULL DEFAULT 0 CHECK (pct_sakit BETWEEN 0 AND 100),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bulan, pegawai_nip)
);

-- 11. Tabel Pengaturan Instansi & Penandatangan (singleton id = 1)
CREATE TABLE IF NOT EXISTS public.instansi_settings (
  id             smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  nama_instansi  text NOT NULL DEFAULT 'SMP Negeri',
  logo_path      text,
  atasan_tempat  text NOT NULL DEFAULT '',
  atasan_tanggal date,
  atasan_nama    text NOT NULL DEFAULT '',
  atasan_nip     text NOT NULL DEFAULT '',
  kiosk_pin_hash text, -- bcrypt hash lewat pgcrypto, bukan SHA-256 manual
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- 12. Tabel Lisensi (hanya superadmin)
CREATE TABLE IF NOT EXISTS public.lisensi (
  kode       text PRIMARY KEY,
  nama       text NOT NULL,
  mulai      date NOT NULL,
  akhir      date NOT NULL CHECK (akhir >= mulai),
  aktif      boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 13. Tabel Pengaturan, Template & Log Notifikasi WhatsApp
-- Catatan keamanan: WA_API_TOKEN disimpan hanya di Supabase Edge Function Secrets!
CREATE TABLE IF NOT EXISTS public.wa_settings (
  id            smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  provider      text NOT NULL DEFAULT 'fonnte'
                CHECK (provider IN ('fonnte', 'wablas', 'meta_cloud', 'manual_link')),
  sender_label  text NOT NULL DEFAULT 'e-Presensi Admin',
  auto_masuk    boolean NOT NULL DEFAULT true,
  auto_terlambat boolean NOT NULL DEFAULT true,
  auto_pulang   boolean NOT NULL DEFAULT true,
  auto_absen    boolean NOT NULL DEFAULT true,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wa_templates (
  kode       text PRIMARY KEY CHECK (kode IN ('masuk', 'terlambat', 'pulang', 'absen', 'pengingat', 'rekap')),
  judul      text NOT NULL,
  isi_pesan  text NOT NULL,
  aktif      boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.wa_logs (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pegawai_nip    text REFERENCES public.pegawai(nip) ON UPDATE CASCADE ON DELETE SET NULL,
  nama_penerima  text NOT NULL,
  no_wa          text NOT NULL,
  kategori       text NOT NULL,
  pesan          text NOT NULL,
  status         public.wa_status NOT NULL DEFAULT 'antre',
  provider       text NOT NULL,
  provider_msg_id text,
  error_detail   text,
  sent_by        uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  sent_at        timestamptz
);

CREATE INDEX IF NOT EXISTS idx_wa_logs_created ON public.wa_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wa_logs_status ON public.wa_logs (status);

-- 14. Tabel Audit Log
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id   uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  actor_nama text NOT NULL DEFAULT 'system',
  aksi       text NOT NULL,
  target     text NOT NULL DEFAULT '',
  detail     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs (created_at DESC);

-- 15. Triggers updated_at
DO $$
DECLARE tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles','pegawai','presensi','jadwal_shift',
    'lokasi_presensi','tukin','instansi_settings','wa_settings','wa_templates'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%I_updated_at ON public.%I', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%I_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at()', tbl, tbl);
  END LOOP;
END $$;

-- 16. Otomatis buat profile saat user baru mendaftar di auth.users
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, nama, role, aktif)
  VALUES (
    NEW.id,
    NEW.email,
    COALESCE(NULLIF(trim(NEW.raw_user_meta_data->>'nama'), ''), split_part(NEW.email, '@', 1)),
    'pegawai',
    true
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 17. Helper functions untuk RLS (SECURITY DEFINER + search_path aman)
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS public.app_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT role FROM public.profiles
  WHERE id = auth.uid() AND aktif = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_admin_or_super()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_app_role() IN ('superadmin', 'admin'), false);
$$;

CREATE OR REPLACE FUNCTION public.is_staff_operator()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(public.current_app_role() IN ('superadmin', 'admin', 'operator'), false);
$$;

-- Cegah user non-superadmin menaikkan role dirinya sendiri
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND public.current_app_role() IS DISTINCT FROM 'superadmin' THEN
    IF NEW.role IS DISTINCT FROM OLD.role OR NEW.aktif IS DISTINCT FROM OLD.aktif THEN
      RAISE EXCEPTION 'Hanya superadmin yang dapat mengubah peran atau status aktif akun.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_escalation();

-- 18. Aktifkan Row Level Security di SEMUA tabel
ALTER TABLE public.profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pegawai           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.presensi          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.jadwal_shift      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hari_libur        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lokasi_presensi   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tukin             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.instansi_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lisensi           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_settings       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_templates      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_logs           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs        ENABLE ROW LEVEL SECURITY;

-- Policies: profiles
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT
  USING (id = auth.uid() OR public.is_admin_or_super());

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE
  USING (id = auth.uid() OR public.current_app_role() = 'superadmin')
  WITH CHECK (id = auth.uid() OR public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS profiles_super_insert ON public.profiles;
CREATE POLICY profiles_super_insert ON public.profiles FOR INSERT
  WITH CHECK (public.current_app_role() = 'superadmin');

DROP POLICY IF EXISTS profiles_super_delete ON public.profiles;
CREATE POLICY profiles_super_delete ON public.profiles FOR DELETE
  USING (public.current_app_role() = 'superadmin');

-- Policies: pegawai
DROP POLICY IF EXISTS pegawai_select ON public.pegawai;
CREATE POLICY pegawai_select ON public.pegawai FOR SELECT
  USING (
    public.is_staff_operator()
    OR nip = (SELECT pegawai_nip FROM public.profiles WHERE id = auth.uid())
  );

DROP POLICY IF EXISTS pegawai_write ON public.pegawai;
CREATE POLICY pegawai_write ON public.pegawai FOR ALL
  USING (public.is_admin_or_super())
  WITH CHECK (public.is_admin_or_super());

-- Policies: presensi
DROP POLICY IF EXISTS presensi_select ON public.presensi;
CREATE POLICY presensi_select ON public.presensi FOR SELECT
  USING (
    public.is_staff_operator()
    OR pegawai_nip = (SELECT pegawai_nip FROM public.profiles WHERE id = auth.uid())
  );

DROP POLICY IF EXISTS presensi_insert ON public.presensi;
CREATE POLICY presensi_insert ON public.presensi FOR INSERT
  WITH CHECK (public.is_staff_operator());

DROP POLICY IF EXISTS presensi_update ON public.presensi;
CREATE POLICY presensi_update ON public.presensi FOR UPDATE
  USING (public.is_admin_or_super())
  WITH CHECK (public.is_admin_or_super());

DROP POLICY IF EXISTS presensi_delete ON public.presensi;
CREATE POLICY presensi_delete ON public.presensi FOR DELETE
  USING (public.is_admin_or_super());

-- Policies: jadwal_shift, hari_libur, lokasi_presensi
DROP POLICY IF EXISTS jadwal_read ON public.jadwal_shift;
CREATE POLICY jadwal_read ON public.jadwal_shift FOR SELECT USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS jadwal_write ON public.jadwal_shift;
CREATE POLICY jadwal_write ON public.jadwal_shift FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

DROP POLICY IF EXISTS libur_read ON public.hari_libur;
CREATE POLICY libur_read ON public.hari_libur FOR SELECT USING (auth.uid() IS NOT NULL);
DROP POLICY IF EXISTS libur_write ON public.hari_libur;
CREATE POLICY libur_write ON public.hari_libur FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

DROP POLICY IF EXISTS lokasi_read ON public.lokasi_presensi;
CREATE POLICY lokasi_read ON public.lokasi_presensi FOR SELECT USING (public.is_staff_operator());
DROP POLICY IF EXISTS lokasi_write ON public.lokasi_presensi;
CREATE POLICY lokasi_write ON public.lokasi_presensi FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

-- Policies: tukin
DROP POLICY IF EXISTS tukin_read ON public.tukin;
CREATE POLICY tukin_read ON public.tukin FOR SELECT
  USING (
    public.is_admin_or_super()
    OR pegawai_nip = (SELECT pegawai_nip FROM public.profiles WHERE id = auth.uid())
  );
DROP POLICY IF EXISTS tukin_write ON public.tukin;
CREATE POLICY tukin_write ON public.tukin FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

-- Policies: instansi_settings
DROP POLICY IF EXISTS instansi_read ON public.instansi_settings;
CREATE POLICY instansi_read ON public.instansi_settings FOR SELECT USING (public.is_staff_operator());
DROP POLICY IF EXISTS instansi_write ON public.instansi_settings;
CREATE POLICY instansi_write ON public.instansi_settings FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

-- Policies: lisensi (hanya superadmin)
DROP POLICY IF EXISTS lisensi_super ON public.lisensi;
CREATE POLICY lisensi_super ON public.lisensi FOR ALL
  USING (public.current_app_role() = 'superadmin')
  WITH CHECK (public.current_app_role() = 'superadmin');

-- Policies: WA settings, templates, logs
DROP POLICY IF EXISTS wa_settings_read ON public.wa_settings;
CREATE POLICY wa_settings_read ON public.wa_settings FOR SELECT USING (public.is_staff_operator());
DROP POLICY IF EXISTS wa_settings_write ON public.wa_settings;
CREATE POLICY wa_settings_write ON public.wa_settings FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

DROP POLICY IF EXISTS wa_templates_read ON public.wa_templates;
CREATE POLICY wa_templates_read ON public.wa_templates FOR SELECT USING (public.is_staff_operator());
DROP POLICY IF EXISTS wa_templates_write ON public.wa_templates;
CREATE POLICY wa_templates_write ON public.wa_templates FOR ALL
  USING (public.is_admin_or_super()) WITH CHECK (public.is_admin_or_super());

DROP POLICY IF EXISTS wa_logs_read ON public.wa_logs;
CREATE POLICY wa_logs_read ON public.wa_logs FOR SELECT USING (public.is_staff_operator());
DROP POLICY IF EXISTS wa_logs_insert ON public.wa_logs;
CREATE POLICY wa_logs_insert ON public.wa_logs FOR INSERT WITH CHECK (public.is_staff_operator());

-- Policies: audit_logs (read-only untuk admin/superadmin, insert lewat server/service_role)
DROP POLICY IF EXISTS audit_read ON public.audit_logs;
CREATE POLICY audit_read ON public.audit_logs FOR SELECT USING (public.is_admin_or_super());

-- 19. Seed data awal (idempoten)
INSERT INTO public.instansi_settings (id, nama_instansi)
VALUES (1, 'SMP Negeri')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.wa_settings (id, provider, sender_label)
VALUES (1, 'fonnte', 'e-Presensi Admin')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.wa_templates (kode, judul, isi_pesan) VALUES
  ('masuk', 'Notifikasi Absen Masuk', 'Halo *{{nama}}*, presensi *MASUK* Anda pada {{tanggal}} pukul {{jam}} tercatat *{{status}}*. Terima kasih. — {{sekolah}}'),
  ('terlambat', 'Notifikasi Terlambat', 'Halo *{{nama}}*, presensi *MASUK* Anda pada {{tanggal}} pukul {{jam}} tercatat *Terlambat*. Mohon perhatiannya untuk kedatangan berikutnya. — {{sekolah}}'),
  ('pulang', 'Notifikasi Absen Pulang', 'Halo *{{nama}}*, presensi *PULANG* Anda pada {{tanggal}} pukul {{jam}} telah tercatat. Hati-hati di perjalanan. — {{sekolah}}'),
  ('absen', 'Pemberitahuan Izin/Sakit/Alpa', 'Yth. *{{nama}}*, status kehadiran Anda pada {{tanggal}} diperbarui admin menjadi *{{status}}*. Hubungi TU jika ada koreksi. — {{sekolah}}'),
  ('pengingat', 'Pengingat Belum Presensi', 'Pengingat presensi {{sekolah}}: Yth. *{{nama}}*, hingga pukul {{jam}} ({{tanggal}}) Anda belum tercatat absen {{jenis}}. Mohon segera melakukan presensi.'),
  ('rekap', 'Ringkasan Kehadiran Bulanan', 'Rekap {{sekolah}} periode {{tanggal}} untuk *{{nama}}* (NIP {{nip}}): Hadir {{hadir}} hari, Terlambat {{terlambat}}, Izin {{izin}}, Sakit {{sakit}}, Alpa {{alpa}}.')
ON CONFLICT (kode) DO NOTHING;

-- Default jadwal 3 shift x 7 hari (Shift 1 Senin-Sabtu 06:00-14:00)
INSERT INTO public.jadwal_shift (shift, hari, jam_masuk, batas_telat, jam_pulang, batas_pulang)
SELECT s, h,
  CASE WHEN s = 1 AND h BETWEEN 1 AND 6 THEN '06:00' ELSE '' END,
  CASE WHEN s = 1 AND h BETWEEN 1 AND 6 THEN '07:15' ELSE '' END,
  CASE WHEN s = 1 AND h BETWEEN 1 AND 6 THEN '14:00' ELSE '' END,
  ''
FROM generate_series(1, 3) s
CROSS JOIN generate_series(0, 6) h
ON CONFLICT (shift, hari) DO NOTHING;

-- 20. Storage Buckets Privat & Policies
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('presensi-foto', 'presensi-foto', false, 1572864, ARRAY['image/jpeg']),
  ('surat-izin', 'surat-izin', false, 1048576, ARRAY['image/jpeg', 'image/png', 'application/pdf']),
  ('instansi-assets', 'instansi-assets', true, 524288, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS storage_foto_staff_read ON storage.objects;
CREATE POLICY storage_foto_staff_read ON storage.objects FOR SELECT
  USING (bucket_id IN ('presensi-foto', 'surat-izin') AND public.is_staff_operator());

DROP POLICY IF EXISTS storage_surat_admin_write ON storage.objects;
CREATE POLICY storage_surat_admin_write ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'surat-izin' AND public.is_admin_or_super());

DROP POLICY IF EXISTS storage_assets_public_read ON storage.objects;
CREATE POLICY storage_assets_public_read ON storage.objects FOR SELECT
  USING (bucket_id = 'instansi-assets');

DROP POLICY IF EXISTS storage_assets_admin_write ON storage.objects;
CREATE POLICY storage_assets_admin_write ON storage.objects FOR ALL
  USING (bucket_id = 'instansi-assets' AND public.is_admin_or_super())
  WITH CHECK (bucket_id = 'instansi-assets' AND public.is_admin_or_super());
