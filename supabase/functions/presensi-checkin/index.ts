// Supabase Edge Function: presensi-checkin
// Deploy: supabase functions deploy presensi-checkin --no-verify-jwt
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ABSEN = ["Izin", "Sakit", "Alpa"];
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
const fmtMin = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

function rentang(h: { jam_masuk: string; batas_telat: string; jam_pulang: string; batas_pulang: string }) {
  const m = toMin(h.jam_masuk);
  const after = (t: string, base: number) => { const x = toMin(t); return x < base ? x + 1440 : x; };
  const b = after(h.batas_telat, m);
  const p = after(h.jam_pulang, b);
  return { m, b, p, a: h.batas_pulang ? after(h.batas_pulang, p) : null };
}

function haversineMeter(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 +
    Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return Math.round(12742000 * Math.asin(Math.sqrt(Math.min(1, a))));
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const { identifier, fotoBase64, posisi } = await req.json();
    if (!identifier || typeof fotoBase64 !== "string") {
      throw new Error("Data presensi tidak lengkap.");
    }
    if (!/^data:image\/jpeg;base64,/.test(fotoBase64) || fotoBase64.length > 2_000_000) {
      throw new Error("Foto tidak valid atau terlalu besar (maks. 1.5 MB).");
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // 1. Cari pegawai dengan kiosk_token (UUID) atau NIP
    const id = String(identifier).trim();
    const isUuid = /^[0-9a-fA-F-]{36}$/.test(id);
    const { data: peg, error: pegErr } = await supabase
      .from("pegawai")
      .select("nip, nama, shift, no_wa, wa_aktif, aktif")
      .eq(isUuid ? "kiosk_token" : "nip", id)
      .single();

    if (pegErr || !peg || !peg.aktif) {
      throw new Error("Pegawai tidak terdaftar atau nonaktif.");
    }

    // 2. Cek Geofencing (maksimal 3 lokasi)
    const { data: lokasiList } = await supabase.from("lokasi_presensi").select("*");
    let jarakMeter: number | null = null;
    if (lokasiList && lokasiList.length > 0) {
      if (!posisi || !Number.isFinite(posisi.lat) || !Number.isFinite(posisi.lng)) {
        throw new Error("Lokasi GPS tidak terbaca. Aktifkan izin lokasi.");
      }
      const evaluasi = lokasiList.map((l) => ({
        ...l,
        jarak: haversineMeter(posisi.lat, posisi.lng, l.lat, l.lng),
      }));
      const cocok = evaluasi.find((h) => h.jarak <= h.radius_m);
      if (!cocok) {
        evaluasi.sort((a, b) => (a.jarak - a.radius_m) - (b.jarak - b.radius_m));
        const d = evaluasi[0];
        throw new Error(`Anda di luar area presensi: ${d.jarak} m dari ${d.nama || "titik terdekat"} (batas ${d.radius_m} m).`);
      }
      jarakMeter = cocok.jarak;
    }

    // 3. Zona waktu Indonesia (WIB = Asia/Jakarta, sesuaikan WITA/WIT bila perlu)
    const tz = Deno.env.get("APP_TIMEZONE") || "Asia/Jakarta";
    const now = new Date();
    const fmtDate = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const fmtTime = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(d);

    const hariIni = fmtDate(now);
    const kemarin = fmtDate(new Date(now.getTime() - 86_400_000));
    const jam = fmtTime(now);
    const kini = toMin(jam);

    const [{ data: jadwalRows }, { data: liburRows }, { data: existingRows }] = await Promise.all([
      supabase.from("jadwal_shift").select("*").eq("shift", peg.shift),
      supabase.from("hari_libur").select("*").in("tanggal", [hariIni, kemarin]),
      supabase.from("presensi").select("*").eq("pegawai_nip", peg.nip).in("tanggal", [hariIni, kemarin]),
    ]);

    const liburMap = Object.fromEntries((liburRows || []).map((r) => [r.tanggal, r.keterangan]));
    const jadwalByDay = Object.fromEntries((jadwalRows || []).map((r) => [r.hari, r]));

    const shiftTgl = (tgl: string) => {
      if (liburMap[tgl]) return null;
      const h = jadwalByDay[new Date(tgl + "T00:00:00Z").getUTCDay()];
      return h && h.jam_masuk ? rentang(h) : null;
    };

    const baris = (tgl: string) => (existingRows || []).filter((r) => r.tanggal === tgl);

    let tgl = kemarin;
    let r = shiftTgl(kemarin);
    let t = kini + 1440;
    const malam = r && r.p >= 1440 && t <= (r.a ?? r.p + 240) &&
      !baris(kemarin).some((d) => d.jenis === "Pulang" || ABSEN.includes(d.status)) &&
      (baris(kemarin).length > 0 || t < r.p);

    if (!malam) {
      tgl = hariIni;
      r = shiftTgl(hariIni);
      t = kini;
      if (liburMap[hariIni]) throw new Error(`Hari ini libur: ${liburMap[hariIni]}`);
      if (!r) throw new Error("Hari ini libur (tidak ada jadwal presensi).");
    }

    const ada = baris(tgl);
    if (ada.some((d) => ABSEN.includes(d.status))) {
      throw new Error(`Anda tercatat ${ada[0].status}. Hubungi admin.`);
    }
    if (ada.length >= 2) throw new Error("Presensi masuk dan pulang sudah lengkap.");

    let jenis: "Masuk" | "Pulang";
    let status: "Tepat waktu" | "Terlambat" | "Pulang";
    if (ada.length === 0) {
      if (t < r!.m) throw new Error(`Absen masuk dibuka pukul ${fmtMin(r!.m)}.`);
      jenis = "Masuk";
      status = t > r!.b ? "Terlambat" : "Tepat waktu";
    } else {
      if (t < r!.p) throw new Error(`Absen pulang baru dibuka pukul ${fmtMin(r!.p)}.`);
      if (r!.a && t > r!.a) throw new Error(`Batas absen pulang pukul ${fmtMin(r!.a)} sudah lewat.`);
      jenis = "Pulang";
      status = "Pulang";
    }

    // 4. Upload foto ke bucket privat `presensi-foto`
    const b64 = fotoBase64.split(",")[1];
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const fotoPath = `${tgl}/${peg.nip}_${jenis}_${Date.now()}.jpg`;
    const { error: upErr } = await supabase.storage
      .from("presensi-foto")
      .upload(fotoPath, bytes, { contentType: "image/jpeg", upsert: false });
    if (upErr) throw new Error(`Gagal menyimpan foto: ${upErr.message}`);

    // 5. Simpan record presensi
    const { error: insErr } = await supabase.from("presensi").insert({
      tanggal: tgl,
      jam,
      pegawai_nip: peg.nip,
      nama_snapshot: peg.nama,
      jenis,
      status,
      foto_path: fotoPath,
      lat: posisi?.lat ?? null,
      lng: posisi?.lng ?? null,
      jarak_meter: jarakMeter,
      sumber: "kiosk",
    });
    if (insErr) throw new Error(insErr.message);

    // 6. Picu notifikasi WhatsApp otomatis (non-blocking)
    const { data: waCfg } = await supabase.from("wa_settings").select("*").eq("id", 1).single();
    const shouldSend = peg.wa_aktif && peg.no_wa && waCfg && (
      (jenis === "Masuk" && status === "Tepat waktu" && waCfg.auto_masuk) ||
      (jenis === "Masuk" && status === "Terlambat" && waCfg.auto_terlambat) ||
      (jenis === "Pulang" && waCfg.auto_pulang)
    );

    if (shouldSend) {
      const tplKode = jenis === "Pulang" ? "pulang" : status === "Terlambat" ? "terlambat" : "masuk";
      const [{ data: tpl }, { data: inst }] = await Promise.all([
        supabase.from("wa_templates").select("isi_pesan").eq("kode", tplKode).single(),
        supabase.from("instansi_settings").select("nama_instansi").eq("id", 1).single(),
      ]);
      const pesan = (tpl?.isi_pesan || "Presensi {{jenis}} {{nama}} pukul {{jam}} ({{status}}).")
        .replaceAll("{{nama}}", peg.nama)
        .replaceAll("{{nip}}", peg.nip)
        .replaceAll("{{tanggal}}", tgl)
        .replaceAll("{{jam}}", jam)
        .replaceAll("{{jenis}}", jenis)
        .replaceAll("{{status}}", status)
        .replaceAll("{{sekolah}}", inst?.nama_instansi || "");

      const internalKey = Deno.env.get("INTERNAL_WA_KEY");
      if (internalKey) {
        fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-wa-notification`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "x-internal-key": internalKey },
          body: JSON.stringify({
            recipients: [{ nip: peg.nip, nama: peg.nama, no_wa: peg.no_wa, pesan, kategori: tplKode }],
          }),
        }).catch(() => {});
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        message: `${peg.nama}, presensi ${jenis.toLowerCase()} tercatat pukul ${jam} (${status}).`,
        data: { tanggal: tgl, jam, jenis, status, jarak_meter: jarakMeter },
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ ok: false, error: (err as Error).message }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
