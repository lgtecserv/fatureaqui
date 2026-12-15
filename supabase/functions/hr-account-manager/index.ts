import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { corsHeaders } from "../_shared/cors.ts";

async function hashPin(companyId: string, pin: string): Promise<string> {
  const bytes = new TextEncoder().encode(`fatureaqui-hr-pin:${companyId}:${pin.trim()}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method === "GET") {
    return jsonRes({ ok: true, service: "hr-account-manager" });
  }
  if (req.method !== "POST") {
    return jsonRes({ error: "Method not allowed" }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey || !anonKey) {
      throw new Error("Missing Supabase environment variables");
    }

    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader) return jsonRes({ error: "Não autenticado." }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    const {
      data: { user: caller },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !caller) return jsonRes({ error: "Sessão inválida." }, 401);

    const body = await req.json();
    const action = String(body.action || "");

    // Resolve company: either caller is company owner, OR (for verify_pin) active HR user
    const { data: ownedCompany } = await adminClient
      .from("companies")
      .select("id, name, user_id")
      .eq("user_id", caller.id)
      .maybeSingle();

    if (action === "verify_pin") {
      const targetCompanyId =
        ownedCompany?.id ||
        (typeof body.company_id === "string" ? body.company_id : "");
      if (!targetCompanyId) return jsonRes({ error: "Empresa não encontrada." }, 404);

      const { data: profile } = await adminClient
        .from("hr_profiles")
        .select("id, pin_hash, hr_user_id")
        .eq("company_id", targetCompanyId)
        .maybeSingle();

      if (!profile) return jsonRes({ valid: false, error: "Perfil RH não encontrado." }, 404);
      if (ownedCompany?.id !== targetCompanyId && profile.hr_user_id !== caller.id) {
        return jsonRes({ error: "Sem permissão para validar PIN." }, 403);
      }
      if (!profile.pin_hash) {
        return jsonRes({ valid: true, hasPin: false });
      }
      const submitted = await hashPin(targetCompanyId, String(body.pin || ""));
      return jsonRes({ valid: submitted === profile.pin_hash, hasPin: true });
    }

    // All management actions require company owner
    if (!ownedCompany) {
      return jsonRes(
        { error: "Apenas a conta proprietária da empresa pode configurar o Perfil de RH." },
        403,
      );
    }

    const companyId = ownedCompany.id;

    // Enforce Plano Business access server-side when 0043 RPC is deployed
    const { data: hasBiz, error: bizErr } = await adminClient.rpc(
      "company_has_business_access",
      { p_company_id: companyId },
    );
    if (!bizErr && hasBiz === false) {
      return jsonRes(
        {
          error:
            "O módulo de Recursos Humanos e o Perfil exclusivo RH requerem o Plano Business ativo.",
        },
        403,
      );
    }

    const { data: existingProfile } = await adminClient
      .from("hr_profiles")
      .select("*")
      .eq("company_id", companyId)
      .maybeSingle();

    if (action === "provision") {
      const hrName = String(body.hr_name || "").trim();
      const hrEmail = String(body.hr_email || "").trim().toLowerCase();
      const hrPhone = String(body.hr_phone || "").trim() || null;
      const password = typeof body.password === "string" ? body.password : "";
      const pin = typeof body.pin === "string" ? body.pin.trim() : "";
      const strictHrOnly = body.strict_hr_only !== false;
      const restrictSalaryToHr = body.restrict_salary_to_hr !== false;

      if (!hrName || !hrEmail || !hrEmail.includes("@")) {
        return jsonRes({ error: "Informe nome completo e e-mail válido para o Perfil RH." }, 400);
      }

      if (hrEmail === (caller.email || "").toLowerCase()) {
        return jsonRes(
          {
            error:
              "O e-mail do Perfil de RH deve ser diferente do e-mail principal da empresa para manter o acesso isolado.",
          },
          400,
        );
      }

      let hrUserId = existingProfile?.hr_user_id || null;

      if (!hrUserId) {
        if (password.length < 6) {
          return jsonRes(
            { error: "Defina uma senha com pelo menos 6 caracteres para o utilizador de RH." },
            400,
          );
        }

        // Scalable auth lookup via RPC first; falls back to paginated listUsers if 0042 not yet applied
        let matchedUser: { id: string; user_metadata?: Record<string, unknown> } | null = null;
        const { data: lookupUid, error: lookupErr } = await adminClient.rpc(
          "find_auth_user_id_by_email",
          { p_email: hrEmail },
        );
        if (!lookupErr && lookupUid) {
          const { data: gotUser } = await adminClient.auth.admin.getUserById(String(lookupUid));
          if (gotUser?.user) matchedUser = gotUser.user;
        } else if (lookupErr) {
          const { data: listData } = await adminClient.auth.admin.listUsers({
            page: 1,
            perPage: 1000,
          });
          matchedUser =
            (listData?.users || []).find((u) => (u.email || "").toLowerCase() === hrEmail) || null;
        }

        if (matchedUser) {
          const { data: otherOwned } = await adminClient
            .from("companies")
            .select("id")
            .eq("user_id", matchedUser.id)
            .maybeSingle();
          if (otherOwned) {
            return jsonRes(
              {
                error:
                  "Este e-mail já pertence a outra empresa no FatureAqui. Utilize um e-mail exclusivo para o perfil de Recursos Humanos.",
              },
              409,
            );
          }

          const { data: otherHr } = await adminClient
            .from("hr_profiles")
            .select("company_id")
            .eq("hr_user_id", matchedUser.id)
            .maybeSingle();
          if (otherHr && otherHr.company_id !== companyId) {
            return jsonRes(
              { error: "Este utilizador já está vinculado ao RH de outra empresa." },
              409,
            );
          }

          const { error: updErr } = await adminClient.auth.admin.updateUserById(matchedUser.id, {
            password,
            email_confirm: true,
            user_metadata: {
              ...matchedUser.user_metadata,
              full_name: hrName,
              hr_company_id: companyId,
              account_role: "hr_manager",
            },
          });
          if (updErr) throw updErr;
          hrUserId = matchedUser.id;
        } else {
          const { data: created, error: createErr } = await adminClient.auth.admin.createUser({
            email: hrEmail,
            password,
            email_confirm: true,
            user_metadata: {
              full_name: hrName,
              hr_company_id: companyId,
              account_role: "hr_manager",
            },
          });
          if (createErr || !created.user) {
            throw createErr || new Error("Não foi possível criar utilizador de RH.");
          }
          hrUserId = created.user.id;
        }
      } else {
        const updatePayload: Record<string, unknown> = {
          user_metadata: {
            full_name: hrName,
            hr_company_id: companyId,
            account_role: "hr_manager",
          },
        };
        if (password && password.length >= 6) {
          updatePayload.password = password;
        }
        if (hrEmail !== existingProfile?.hr_email?.toLowerCase()) {
          updatePayload.email = hrEmail;
          updatePayload.email_confirm = true;
        }
        const { error: updErr } = await adminClient.auth.admin.updateUserById(
          hrUserId,
          updatePayload,
        );
        if (updErr) throw updErr;
      }

      const pinHash = pin
        ? await hashPin(companyId, pin)
        : existingProfile?.pin_hash || null;

      const { data: savedProfile, error: saveErr } = await adminClient
        .from("hr_profiles")
        .upsert(
          {
            company_id: companyId,
            hr_user_id: hrUserId,
            hr_name: hrName,
            hr_email: hrEmail,
            hr_phone: hrPhone,
            strict_hr_only: strictHrOnly,
            restrict_salary_to_hr: restrictSalaryToHr,
            pin_hash: pinHash,
            is_active: true,
            created_by: caller.id,
          },
          { onConflict: "company_id" },
        )
        .select("*")
        .single();

      if (saveErr) throw saveErr;
      const safeProfile = {
        ...savedProfile,
        pin_hash: undefined,
        has_pin: Boolean(savedProfile.pin_hash),
      };
      return jsonRes({ ok: true, profile: safeProfile });
    }

    if (action === "update_settings") {
      if (!existingProfile) {
        return jsonRes({ error: "Perfil de RH ainda não foi criado." }, 404);
      }

      const nextActive =
        typeof body.is_active === "boolean" ? body.is_active : existingProfile.is_active;
      const nextStrict =
        typeof body.strict_hr_only === "boolean"
          ? body.strict_hr_only
          : existingProfile.strict_hr_only;
      const nextSalaryLock =
        typeof body.restrict_salary_to_hr === "boolean"
          ? body.restrict_salary_to_hr
          : existingProfile.restrict_salary_to_hr;

      let nextPinHash = existingProfile.pin_hash;
      if (typeof body.new_pin === "string") {
        nextPinHash = body.new_pin.trim()
          ? await hashPin(companyId, body.new_pin.trim())
          : null;
      }

      if (
        typeof body.new_password === "string" &&
        body.new_password.trim().length >= 6 &&
        existingProfile.hr_user_id
      ) {
        const { error: pwErr } = await adminClient.auth.admin.updateUserById(
          existingProfile.hr_user_id,
          { password: body.new_password.trim() },
        );
        if (pwErr) throw pwErr;
      }

      const { data: updated, error: updErr } = await adminClient
        .from("hr_profiles")
        .update({
          hr_name: typeof body.hr_name === "string" && body.hr_name.trim()
            ? body.hr_name.trim()
            : existingProfile.hr_name,
          hr_phone: typeof body.hr_phone === "string" ? body.hr_phone.trim() || null : existingProfile.hr_phone,
          strict_hr_only: nextStrict,
          restrict_salary_to_hr: nextSalaryLock,
          is_active: nextActive,
          pin_hash: nextPinHash,
        })
        .eq("id", existingProfile.id)
        .select("*")
        .single();

      if (updErr) throw updErr;
      const safeUpdated = {
        ...updated,
        pin_hash: undefined,
        has_pin: Boolean(updated.pin_hash),
      };
      return jsonRes({ ok: true, profile: safeUpdated });
    }

    return jsonRes({ error: "Ação desconhecida." }, 400);
  } catch (err) {
    console.error("hr-account-manager error:", err);
    return jsonRes(
      { error: err instanceof Error ? err.message : "Erro ao gerir perfil RH." },
      500,
    );
  }
});
