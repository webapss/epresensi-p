// Supabase Edge Function: admin-manage-user
// Mengelola akun Auth & role secara aman di server memakai SERVICE_ROLE_KEY
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const { data: caller, error: authErr } = await supabase.auth.getUser(jwt);
    if (authErr || !caller.user) return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: corsHeaders });

    const { data: callerProfile } = await supabase
      .from("profiles")
      .select("role, nama, aktif")
      .eq("id", caller.user.id)
      .single();

    if (!callerProfile?.aktif || !["superadmin", "admin"].includes(callerProfile.role)) {
      return new Response(JSON.stringify({ error: "Forbidden" }), { status: 403, headers: corsHeaders });
    }

    const { action, payload } = await req.json();

    if (action === "create") {
      const { email, password, nama, role, pegawai_nip, no_wa } = payload;
      if (callerProfile.role !== "superadmin" && ["superadmin", "admin"].includes(role)) {
        throw new Error("Hanya superadmin yang dapat membuat akun admin/superadmin.");
      }
      const { data: created, error } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nama },
      });
      if (error) throw error;

      await supabase.from("profiles").update({
        nama,
        role,
        pegawai_nip: pegawai_nip || null,
        no_wa: no_wa || null,
        aktif: true,
      }).eq("id", created.user.id);

      await supabase.from("audit_logs").insert({
        actor_id: caller.user.id,
        actor_nama: callerProfile.nama,
        aksi: "tambah_user",
        target: email,
        detail: { role },
      });

      return new Response(JSON.stringify({ ok: true, id: created.user.id }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "update") {
      const { id, nama, role, pegawai_nip, no_wa, aktif } = payload;
      if (callerProfile.role !== "superadmin") {
        throw new Error("Hanya superadmin yang dapat mengubah peran atau status pengguna.");
      }
      await supabase.from("profiles").update({
        nama,
        role,
        pegawai_nip: pegawai_nip || null,
        no_wa: no_wa || null,
        aktif: Boolean(aktif),
      }).eq("id", id);

      await supabase.from("audit_logs").insert({
        actor_id: caller.user.id,
        actor_nama: callerProfile.nama,
        aksi: "ubah_user",
        target: id,
        detail: { role, aktif },
      });

      return new Response(JSON.stringify({ ok: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error("Aksi tidak dikenal.");
  } catch (err) {
    return new Response(JSON.stringify({ ok: false, error: (err as Error).message }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
