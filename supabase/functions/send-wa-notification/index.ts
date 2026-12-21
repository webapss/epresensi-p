// Supabase Edge Function: send-wa-notification
// Secrets: supabase secrets set WA_PROVIDER=fonnte WA_API_TOKEN=xxxx INTERNAL_WA_KEY=xxxx
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-internal-key",
};

const normalisasiWA = (raw: string) => {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("0")) return "62" + digits.slice(1);
  if (digits.startsWith("8")) return "62" + digits;
  return digits;
};

async function dispatchToGateway(provider: string, to: string, message: string) {
  const token = Deno.env.get("WA_API_TOKEN") || "";
  if (!token) throw new Error("WA_API_TOKEN belum diset di Supabase Secrets.");

  if (provider === "fonnte") {
    const res = await fetch(Deno.env.get("WA_API_URL") || "https://api.fonnte.com/send", {
      method: "POST",
      headers: { Authorization: token, "Content-Type": "application/json" },
      body: JSON.stringify({ target: to, message, countryCode: "62" }),
    });
    const json = await res.json();
    if (!res.ok || json.status === false) throw new Error(json.reason || "Fonnte gagal mengirim.");
    return String(json.id?.[0] || "sent");
  }

  if (provider === "wablas") {
    const res = await fetch(Deno.env.get("WA_API_URL") || "https://pati.wablas.com/api/send-message", {
      method: "POST",
      headers: { Authorization: token, "Content-Type": "application/json" },
      body: JSON.stringify({ phone: to, message }),
    });
    const json = await res.json();
    if (!res.ok || json.status === false) throw new Error(json.message || "Wablas gagal mengirim.");
    return String(json.data?.messages?.[0]?.id || "sent");
  }

  if (provider === "meta_cloud") {
    const phoneId = Deno.env.get("WA_PHONE_NUMBER_ID") || "";
    const res = await fetch(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to,
        type: "text",
        text: { body: message },
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error?.message || "Meta Cloud API gagal.");
    return String(json.messages?.[0]?.id || "sent");
  }

  throw new Error(`Provider WhatsApp tidak didukung: ${provider}`);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Autentikasi: internal key (dari Edge Function check-in) ATAU JWT staff (admin/superadmin/operator)
    const internalKey = Deno.env.get("INTERNAL_WA_KEY");
    const reqInternal = req.headers.get("x-internal-key");
    let actorId: string | null = null;

    if (internalKey && reqInternal === internalKey) {
      actorId = null;
    } else {
      const authHeader = req.headers.get("Authorization") || "";
      const jwt = authHeader.replace(/^Bearer\s+/i, "");
      const { data: userData, error: userErr } = await supabase.auth.getUser(jwt);
      if (userErr || !userData.user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

      const { data: profile } = await supabase
        .from("profiles")
        .select("role, aktif")
        .eq("id", userData.user.id)
        .single();
      if (!profile?.aktif || !["superadmin", "admin", "operator"].includes(profile.role)) {
        return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: corsHeaders });
      }
      actorId = userData.user.id;
    }

    const { recipients } = await req.json();
    if (!Array.isArray(recipients) || recipients.length === 0 || recipients.length > 200) {
      throw new Error("Daftar penerima harus 1–200 orang per permintaan.");
    }

    const provider = Deno.env.get("WA_PROVIDER") || "fonnte";
    const results: Array<{ no_wa: string; status: string; error?: string }> = [];

    for (const item of recipients) {
      const noWa = normalisasiWA(item.no_wa);
      const pesan = String(item.pesan || "").trim().slice(0, 2000);
      if (!/^62\d{8,14}$/.test(noWa) || !pesan) {
        results.push({ no_wa: noWa, status: "gagal", error: "Nomor WA atau pesan tidak valid." });
        continue;
      }

      try {
        const msgId = await dispatchToGateway(provider, noWa, pesan);
        await supabase.from("wa_logs").insert({
          pegawai_nip: item.nip || null,
          nama_penerima: item.nama || noWa,
          no_wa: noWa,
          kategori: item.kategori || "manual",
          pesan,
          status: "terkirim",
          provider,
          provider_msg_id: msgId,
          sent_by: actorId,
          sent_at: new Date().toISOString(),
        });
        results.push({ no_wa: noWa, status: "terkirim" });
      } catch (e) {
        const detail = (e as Error).message;
        await supabase.from("wa_logs").insert({
          pegawai_nip: item.nip || null,
          nama_penerima: item.nama || noWa,
          no_wa: noWa,
          kategori: item.kategori || "manual",
          pesan,
          status: "gagal",
          provider,
          error_detail: detail,
          sent_by: actorId,
        });
        results.push({ no_wa: noWa, status: "gagal", error: detail });
      }
    }

    return new Response(JSON.stringify({ ok: true, results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
