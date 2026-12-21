-- =====================================================================
-- e-Presensi Pegawai: Fungsi RPC Aman (Kiosk Anonim, Geofencing, Pin)
-- Jalankan setelah 001_initial_schema.sql
-- =====================================================================

-- 1. Haversine jarak dalam meter (dipakai oleh RPC & Edge Function)
CREATE OR REPLACE FUNCTION public.haversine_meter(
  lat1 double precision,
  lng1 double precision,
  lat2 double precision,
  lng2 double precision
)
RETURNS integer
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT round(
    12742000 * asin(
      sqrt(
        least(
          1.0,
          power(sin(radians(lat2 - lat1) / 2), 2) +
          cos(radians(lat1)) * cos(radians(lat2)) *
          power(sin(radians(lng2 - lng1) / 2), 2)
        )
      )
    )
  )::integer;
$$;

-- 2. Info publik minimal untuk header kiosk (tanpa data sensitif)
CREATE OR REPLACE FUNCTION public.get_public_instansi()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'nama_instansi', nama_instansi,
    'logo_path', logo_path
  )
  FROM public.instansi_settings
  WHERE id = 1;
$$;

GRANT EXECUTE ON FUNCTION public.get_public_instansi() TO anon, authenticated;

-- 3. Cek status lisensi aktif untuk kiosk (hanya boolean & masa akhir)
CREATE OR REPLACE FUNCTION public.get_public_lisensi_status()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE(
    (
      SELECT jsonb_build_object(
        'aktif', (mulai <= current_date AND current_date <= akhir),
        'nama', nama,
        'akhir', akhir
      )
      FROM public.lisensi
      WHERE aktif = true
      ORDER BY akhir DESC
      LIMIT 1
    ),
    jsonb_build_object('aktif', true, 'nama', 'Mode Standar', 'akhir', null)
  );
$$;

GRANT EXECUTE ON FUNCTION public.get_public_lisensi_status() TO anon, authenticated;

-- 4. Pencarian pegawai dari kiosk (NIP disamarkan, memakai kiosk_token acak)
CREATE OR REPLACE FUNCTION public.cari_pegawai_kiosk(p_query text)
RETURNS TABLE (
  no_urut integer,
  nama text,
  nip_akhir text,
  kiosk_token uuid
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q text := lower(trim(COALESCE(p_query, '')));
  v_is_num boolean := v_q ~ '^\d{1,4}$';
BEGIN
  IF NOT v_is_num AND char_length(v_q) < 3 THEN
    RETURN;
  END IF;

  RETURN QUERY
  WITH urut AS (
    SELECT
      row_number() OVER (
        ORDER BY
          COALESCE(NULLIF(array_position(ARRAY['PNS','PPPK','PPPKPW','TKS'], p.status_kepegawaian), 0), 99),
          COALESCE(NULLIF(array_position(ARRAY['IV.d','IV.c','IV.b','IV.a','III.d','III.c','III.b','III.a',
            'II.d','II.c','II.b','II.a','XII','XI','X','IX','VIII','VII','VI','V','IV','III','II','I'], p.golongan), 0), 99),
          p.nama
      )::integer AS nr,
      p.nama,
      right(p.nip, 4) AS akhir,
      p.kiosk_token
    FROM public.pegawai p
    WHERE p.aktif = true
  )
  SELECT u.nr, u.nama, u.akhir, u.kiosk_token
  FROM urut u
  WHERE (v_is_num AND u.nr = v_q::integer)
     OR (NOT v_is_num AND lower(u.nama) LIKE '%' || v_q || '%')
  LIMIT 5;
END;
$$;

GRANT EXECUTE ON FUNCTION public.cari_pegawai_kiosk(text) TO anon, authenticated;

-- 5. Validasi NIP atau kiosk_token sebelum membuka kamera
CREATE OR REPLACE FUNCTION public.cek_pegawai_kiosk(p_identifier text)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id text := trim(COALESCE(p_identifier, ''));
  v_rec record;
BEGIN
  IF v_id ~ '^[0-9a-fA-F-]{36}$' THEN
    SELECT nama, right(nip, 4) AS nip_akhir, kiosk_token, shift
      INTO v_rec
      FROM public.pegawai
      WHERE kiosk_token = v_id::uuid AND aktif = true;
  ELSIF v_id ~ '^\d{5,20}$' THEN
    SELECT nama, right(nip, 4) AS nip_akhir, kiosk_token, shift
      INTO v_rec
      FROM public.pegawai
      WHERE nip = v_id AND aktif = true;
  ELSE
    RAISE EXCEPTION 'Masukkan nama, nomor urut, atau NIP yang valid.';
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pegawai tidak terdaftar atau nonaktif. Hubungi admin.';
  END IF;

  RETURN jsonb_build_object(
    'nama', v_rec.nama,
    'nip_akhir', v_rec.nip_akhir,
    'kiosk_token', v_rec.kiosk_token,
    'shift', v_rec.shift
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.cek_pegawai_kiosk(text) TO anon, authenticated;

-- 6. Pengaturan & verifikasi PIN layar penuh (bcrypt melalui pgcrypto)
CREATE OR REPLACE FUNCTION public.set_kiosk_pin(p_pin text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin_or_super() THEN
    RAISE EXCEPTION 'Hanya admin atau superadmin yang dapat mengubah PIN layar penuh.';
  END IF;
  IF char_length(COALESCE(p_pin, '')) < 4 THEN
    RAISE EXCEPTION 'PIN layar penuh minimal 4 karakter.';
  END IF;

  UPDATE public.instansi_settings
  SET kiosk_pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10))
  WHERE id = 1;
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_kiosk_pin(text) TO authenticated;

CREATE OR REPLACE FUNCTION public.verify_kiosk_pin(p_pin text)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_hash text;
BEGIN
  SELECT kiosk_pin_hash INTO v_hash FROM public.instansi_settings WHERE id = 1;
  IF v_hash IS NULL THEN
    RAISE EXCEPTION 'Admin belum membuat password layar penuh.';
  END IF;
  IF p_pin IS NULL THEN
    RETURN true;
  END IF;
  RETURN v_hash = extensions.crypt(p_pin, v_hash);
END;
$$;

GRANT EXECUTE ON FUNCTION public.verify_kiosk_pin(text) TO anon, authenticated;
