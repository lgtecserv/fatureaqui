import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { corsHeaders } from "../_shared/cors.ts";

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing Supabase environment variables");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json().catch(() => ({}));

    const internalSecret = req.headers.get("X-Internal-Secret") || "";
    const expectedSecret =
      Deno.env.get("WEBHOOK_INTERNAL_SECRET") || "fatureaqui_internal_secret_9f8b7c6d5e4f3a2b1";
    const isInternalTrigger = Boolean(internalSecret) && internalSecret === expectedSecret;

    let targetCompanyId: string | null = null;
    let ignoreTimeGate = false;

    if (isInternalTrigger) {
      ignoreTimeGate = Boolean(body?.ignore_time_gate);
      if (typeof body?.company_id === "string" && body.company_id) {
        targetCompanyId = body.company_id;
      }
    } else {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user },
        error: userErr,
      } = await userClient.auth.getUser();
      if (userErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const { data: comp } = await adminClient
        .from("companies")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle();

      if (!comp) {
        return new Response(JSON.stringify({ processed: 0 }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      targetCompanyId = comp.id;
      ignoreTimeGate = true;
    }

    const { data, error } = await adminClient.rpc("process_payment_schedule_reminders", {
      p_company_id: targetCompanyId,
      p_ignore_time_gate: ignoreTimeGate,
    });

    if (error) throw error;

    return new Response(JSON.stringify({ ok: true, remindersSent: Number(data) || 0 }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Internal error";
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
