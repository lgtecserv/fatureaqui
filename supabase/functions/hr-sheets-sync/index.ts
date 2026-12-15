import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { corsHeaders } from "../_shared/cors.ts";

function jsonRes(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function normalizeDateIso(val: unknown): string | null {
  if (val === null || val === undefined || val === "") return null;
  if (typeof val === "number" && Number.isFinite(val)) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

function toNum(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const cleaned = val.replace(/\s+/g, "").replace(/MZN|MT/gi, "").replace(",", ".");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

function toBoolSimNao(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  const s = String(val || "").trim().toLowerCase();
  return s === "sim" || s === "yes" || s === "true" || s === "1" || s === "ok";
}

function calcAge(birthIso: string | null): string | number {
  if (!birthIso) return "";
  const b = new Date(birthIso);
  if (Number.isNaN(b.getTime())) return "";
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age >= 0 ? age : "";
}

async function applyIncomingPayloadToDb(
  adminClient: ReturnType<typeof createClient>,
  companyId: string,
  payload: Record<string, unknown>,
  direction: "sheets_to_app" | "excel_import",
) {
  const employees = Array.isArray(payload.employees) ? payload.employees : [];
  const emergency = Array.isArray(payload.emergency) ? payload.emergency : [];
  const education = Array.isArray(payload.education) ? payload.education : [];
  const documents = Array.isArray(payload.documents) ? payload.documents : [];
  const payments = Array.isArray(payload.payments) ? payload.payments : [];
  const dependents = Array.isArray(payload.dependents) ? payload.dependents : [];
  const history = Array.isArray(payload.history) ? payload.history : [];

  let rowsAffected = 0;

  if (employees.length > 0) {
    const empRecords = employees
      .map((r: Record<string, unknown>) => {
        const code = String(r.employee_code || "").trim();
        const fullName = String(r.full_name || "").trim();
        if (!code || !fullName) return null;
        const statusRaw = String(r.status || "Ativo").trim();
        const validStatus = ["Ativo", "Suspenso", "Desligado"].includes(statusRaw)
          ? statusRaw
          : "Ativo";
        return {
          company_id: companyId,
          employee_code: code,
          full_name: fullName,
          preferred_name: r.preferred_name ? String(r.preferred_name).trim() : null,
          birth_date: normalizeDateIso(r.birth_date),
          gender: r.gender ? String(r.gender).trim() : null,
          nationality: r.nationality ? String(r.nationality).trim() : "Moçambicana",
          marital_status: r.marital_status ? String(r.marital_status).trim() : null,
          document_number: r.document_number ? String(r.document_number).trim() : null,
          document_expiry: normalizeDateIso(r.document_expiry),
          nuit: r.nuit ? String(r.nuit).trim() : null,
          inss_number: r.inss_number ? String(r.inss_number).trim() : null,
          phone: r.phone ? String(r.phone).trim() : null,
          whatsapp: r.whatsapp ? String(r.whatsapp).trim() : null,
          email: r.email ? String(r.email).trim() : null,
          province: r.province ? String(r.province).trim() : null,
          city: r.city ? String(r.city).trim() : null,
          address: r.address ? String(r.address).trim() : null,
          job_title: r.job_title ? String(r.job_title).trim() : null,
          department: r.department ? String(r.department).trim() : null,
          direct_manager: r.direct_manager ? String(r.direct_manager).trim() : null,
          hire_date: normalizeDateIso(r.hire_date),
          contract_type: r.contract_type ? String(r.contract_type).trim() : "Efetivo",
          work_location: r.work_location ? String(r.work_location).trim() : null,
          work_schedule: r.work_schedule ? String(r.work_schedule).trim() : null,
          status: validStatus,
          contract_end_date: normalizeDateIso(r.contract_end_date),
          probation_end_date: normalizeDateIso(r.probation_end_date),
          termination_date: normalizeDateIso(r.termination_date),
          notes: r.notes ? String(r.notes).trim() : null,
        };
      })
      .filter(Boolean);

    if (empRecords.length > 0) {
      const { error: empErr } = await adminClient
        .from("hr_employees")
        .upsert(empRecords, { onConflict: "company_id,employee_code" });
      if (empErr) throw empErr;
      rowsAffected += empRecords.length;
    }
  }

  // Fetch updated employee_code -> id map
  const { data: allEmps } = await adminClient
    .from("hr_employees")
    .select("id, employee_code")
    .eq("company_id", companyId);
  const codeToId = new Map<string, string>(
    (allEmps || []).map((e) => [String(e.employee_code).trim(), e.id]),
  );

  if (emergency.length > 0) {
    const recs = emergency
      .map((r: Record<string, unknown>) => {
        const empId = codeToId.get(String(r.employee_code || "").trim());
        const cname = String(r.contact_name || "").trim();
        if (!empId || !cname) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          contact_name: cname,
          relationship: r.relationship ? String(r.relationship).trim() : null,
          phone: r.phone ? String(r.phone).trim() : null,
        };
      })
      .filter(Boolean);
    if (recs.length > 0) {
      const { error } = await adminClient
        .from("hr_emergency_contacts")
        .upsert(recs, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += recs.length;
    }
  }

  if (education.length > 0) {
    const recs = education
      .map((r: Record<string, unknown>) => {
        const empId = codeToId.get(String(r.employee_code || "").trim());
        if (!empId) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          academic_level: r.academic_level ? String(r.academic_level).trim() : null,
          institution: r.institution ? String(r.institution).trim() : null,
          course_area: r.course_area ? String(r.course_area).trim() : null,
          certificates: r.certificates ? String(r.certificates).trim() : null,
          languages: r.languages ? String(r.languages).trim() : null,
          previous_experience: r.previous_experience
            ? String(r.previous_experience).trim()
            : null,
        };
      })
      .filter(Boolean);
    if (recs.length > 0) {
      const { error } = await adminClient
        .from("hr_education_records")
        .upsert(recs, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += recs.length;
    }
  }

  if (documents.length > 0) {
    const recs = documents
      .map((r: Record<string, unknown>) => {
        const empId = codeToId.get(String(r.employee_code || "").trim());
        if (!empId) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          has_bi: toBoolSimNao(r.has_bi),
          has_nuit: toBoolSimNao(r.has_nuit),
          has_cv: toBoolSimNao(r.has_cv),
          has_certificates: toBoolSimNao(r.has_certificates),
          has_photo: toBoolSimNao(r.has_photo),
          has_signed_contract: toBoolSimNao(r.has_signed_contract),
          has_nda: toBoolSimNao(r.has_nda),
          has_consent: toBoolSimNao(r.has_consent),
          folder_url: r.folder_url ? String(r.folder_url).trim() : null,
          last_verified_at: normalizeDateIso(r.last_verified_at),
        };
      })
      .filter(Boolean);
    if (recs.length > 0) {
      const { error } = await adminClient
        .from("hr_employee_documents")
        .upsert(recs, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += recs.length;
    }
  }

  if (payments.length > 0) {
    const recs = payments
      .map((r: Record<string, unknown>) => {
        const empId = codeToId.get(String(r.employee_code || "").trim());
        if (!empId) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          payment_method: r.payment_method ? String(r.payment_method).trim() : "Banco",
          bank_or_operator: r.bank_or_operator ? String(r.bank_or_operator).trim() : null,
          account_number: r.account_number ? String(r.account_number).trim() : null,
          base_salary: Math.max(0, toNum(r.base_salary)),
          allowances: Math.max(0, toNum(r.allowances)),
        };
      })
      .filter(Boolean);
    if (recs.length > 0) {
      const { error } = await adminClient
        .from("hr_employee_payments")
        .upsert(recs, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += recs.length;
    }
  }

  if (dependents.length > 0 && payload.replace_dependents === true) {
    const affectedEmpIds = Array.from(
      new Set(
        dependents
          .map((d: Record<string, unknown>) => codeToId.get(String(d.employee_code || "").trim()))
          .filter(Boolean),
      ),
    ) as string[];
    if (affectedEmpIds.length > 0) {
      await adminClient.from("hr_dependents").delete().in("employee_id", affectedEmpIds);
    }
    const depRecs = dependents
      .map((d: Record<string, unknown>) => {
        const empId = codeToId.get(String(d.employee_code || "").trim());
        const dname = String(d.dependent_name || "").trim();
        if (!empId || !dname) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          dependent_name: dname,
          relationship: d.relationship ? String(d.relationship).trim() : null,
          birth_date: normalizeDateIso(d.birth_date),
        };
      })
      .filter(Boolean);
    if (depRecs.length > 0) {
      const { error } = await adminClient.from("hr_dependents").insert(depRecs);
      if (error) throw error;
      rowsAffected += depRecs.length;
    }
  }

  if (history.length > 0 && payload.replace_history === true) {
    const histRecs = history
      .map((h: Record<string, unknown>) => {
        const empId = codeToId.get(String(h.employee_code || "").trim());
        const ctype = String(h.change_type || "").trim();
        if (!empId || !ctype) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          change_date: normalizeDateIso(h.change_date) || new Date().toISOString().slice(0, 10),
          change_type: ctype,
          previous_value: h.previous_value ? String(h.previous_value) : null,
          new_value: h.new_value ? String(h.new_value) : null,
          recorded_by: h.recorded_by ? String(h.recorded_by) : "Google Sheets",
        };
      })
      .filter(Boolean);
    if (histRecs.length > 0) {
      const { error } = await adminClient.from("hr_change_history").insert(histRecs);
      if (error) throw error;
      rowsAffected += histRecs.length;
    }
  }

  await adminClient
    .from("hr_sheet_connections")
    .update({
      last_synced_at: new Date().toISOString(),
      last_sync_direction: direction,
      last_sync_status: "success",
      last_error: null,
    })
    .eq("company_id", companyId);

  await adminClient.from("hr_sheet_sync_logs").insert({
    company_id: companyId,
    direction,
    status: "success",
    rows_affected: rowsAffected,
    summary: `Sincronizados ${rowsAffected} registo(s) a partir de ${direction === "sheets_to_app" ? "Google Sheets" : "Excel"}.`,
  });

  return rowsAffected;
}

async function buildSnapshotForSheets(
  adminClient: ReturnType<typeof createClient>,
  companyId: string,
  includePayments: boolean,
) {
  const [empRes, emgRes, eduRes, docRes, payRes, depRes, histRes] = await Promise.all([
    adminClient.from("hr_employees").select("*").eq("company_id", companyId).order("employee_code"),
    adminClient.from("hr_emergency_contacts").select("*").eq("company_id", companyId),
    adminClient.from("hr_education_records").select("*").eq("company_id", companyId),
    adminClient.from("hr_employee_documents").select("*").eq("company_id", companyId),
    includePayments
      ? adminClient.from("hr_employee_payments").select("*").eq("company_id", companyId)
      : Promise.resolve({ data: [] }),
    adminClient.from("hr_dependents").select("*").eq("company_id", companyId),
    adminClient
      .from("hr_change_history")
      .select("*")
      .eq("company_id", companyId)
      .order("change_date", { ascending: false })
      .limit(300),
  ]);

  const emps = empRes.data || [];
  const idToEmp = new Map(emps.map((e) => [e.id, e]));

  const colaboradores = emps.map((e) => [
    e.employee_code,
    e.full_name,
    e.preferred_name || "",
    e.birth_date || "",
    calcAge(e.birth_date),
    e.gender || "",
    e.nationality || "",
    e.marital_status || "",
    e.document_number || "",
    e.document_expiry || "",
    e.nuit || "",
    e.inss_number || "",
    e.phone || "",
    e.whatsapp || "",
    e.email || "",
    e.province || "",
    e.city || "",
    e.address || "",
    e.job_title || "",
    e.department || "",
    e.direct_manager || "",
    e.hire_date || "",
    e.contract_type || "",
    e.work_location || "",
    e.work_schedule || "",
    e.status || "Ativo",
    e.contract_end_date || "",
    e.probation_end_date || "",
    e.termination_date || "",
    "", // Alerta fórmula no Sheets ou preenchido
    e.notes || "",
    (e.updated_at || "").slice(0, 10),
  ]);

  const emergencia = (emgRes.data || []).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    return [emp?.employee_code || "", emp?.full_name || "", r.contact_name, r.relationship || "", r.phone || ""];
  });

  const formacao = (eduRes.data || []).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    return [
      emp?.employee_code || "",
      emp?.full_name || "",
      r.academic_level || "",
      r.institution || "",
      r.course_area || "",
      r.certificates || "",
      r.languages || "",
      r.previous_experience || "",
    ];
  });

  const documentos = (docRes.data || []).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    const yn = (b: boolean) => (b ? "Sim" : "Não");
    const missing = [
      r.has_bi,
      r.has_nuit,
      r.has_cv,
      r.has_certificates,
      r.has_photo,
      r.has_signed_contract,
      r.has_nda,
      r.has_consent,
    ].filter((x) => !x).length;
    return [
      emp?.employee_code || "",
      emp?.full_name || "",
      yn(r.has_bi),
      yn(r.has_nuit),
      yn(r.has_cv),
      yn(r.has_certificates),
      yn(r.has_photo),
      yn(r.has_signed_contract),
      yn(r.has_nda),
      yn(r.has_consent),
      missing,
      r.folder_url || "",
      r.last_verified_at || "",
    ];
  });

  const pagamentos = (payRes.data || []).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    const base = Number(r.base_salary || 0);
    const allow = Number(r.allowances || 0);
    return [
      emp?.employee_code || "",
      emp?.full_name || "",
      r.payment_method || "Banco",
      r.bank_or_operator || "",
      r.account_number || "",
      base,
      allow,
      base + allow,
    ];
  });

  const dependentes = (depRes.data || []).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    return [emp?.employee_code || "", emp?.full_name || "", r.dependent_name, r.relationship || "", r.birth_date || ""];
  });

  const historico = (histRes.data || []).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    return [
      r.change_date,
      emp?.employee_code || "",
      emp?.full_name || "",
      r.change_type,
      r.previous_value || "",
      r.new_value || "",
      r.recorded_by || "RH",
    ];
  });

  const baseSnapshot: Record<string, unknown[][]> = {
    Colaboradores: colaboradores,
    "Emergência": emergencia,
    "Formação": formacao,
    Documentos: documentos,
    Dependentes: dependentes,
    "Histórico": historico,
  };
  if (includePayments) {
    baseSnapshot.Pagamentos = pagamentos;
  }
  return baseSnapshot;
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method === "GET") {
    return jsonRes({ ok: true, service: "hr-sheets-sync" });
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

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || "");

    // Branch 1: Incoming webhook push directly from Google Apps Script (onEdit / onChange / sync)
    if (action === "ingest_from_sheets") {
      const companyId = String(body.company_id || "");
      const secret = req.headers.get("X-HR-Sync-Secret") || String(body.sync_secret || "");
      if (!companyId || !secret) {
        return jsonRes({ error: "company_id e sync_secret são obrigatórios." }, 400);
      }

      const { data: conn } = await adminClient
        .from("hr_sheet_connections")
        .select("*")
        .eq("company_id", companyId)
        .eq("sync_secret", secret)
        .maybeSingle();

      if (!conn) {
        return jsonRes({ error: "Chave de sincronização inválida." }, 401);
      }
      if (!conn.auto_sync_enabled && body.force !== true) {
        return jsonRes({ ok: true, skipped: true, reason: "auto_sync_disabled" });
      }

      const rowsAffected = await applyIncomingPayloadToDb(
        adminClient,
        companyId,
        body,
        "sheets_to_app",
      );
      return jsonRes({ ok: true, rowsAffected });
    }

    // Branch 2: Authenticated user call from FatureAqui frontend
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader) return jsonRes({ error: "Não autenticado." }, 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const {
      data: { user: caller },
      error: userErr,
    } = await userClient.auth.getUser();
    if (userErr || !caller) return jsonRes({ error: "Sessão inválida." }, 401);

    const companyId = String(body.company_id || "");
    if (!companyId) return jsonRes({ error: "company_id obrigatório." }, 400);

    const { data: canAccess } = await adminClient.rpc("can_access_hr_company", {
      p_company_id: companyId,
      p_user_id: caller.id,
    });
    if (!canAccess) {
      return jsonRes({ error: "Sem permissão para aceder aos dados de RH desta empresa." }, 403);
    }

    const { data: conn } = await adminClient
      .from("hr_sheet_connections")
      .select("*")
      .eq("company_id", companyId)
      .maybeSingle();

    if (action === "push_to_sheets") {
      if (!conn?.apps_script_webhook_url) {
        return jsonRes({ ok: false, skipped: true, reason: "no_webhook_url" });
      }

      const { data: canSalaries } = await adminClient.rpc("can_access_hr_salaries", {
        p_company_id: companyId,
        p_user_id: caller.id,
      });

      const snapshot = await buildSnapshotForSheets(
        adminClient,
        companyId,
        Boolean(canSalaries),
      );

      const sheetRes = await fetch(conn.apps_script_webhook_url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "write_snapshot",
          sync_secret: conn.sync_secret,
          company_id: companyId,
          sheets: snapshot,
        }),
      });

      const resText = await sheetRes.text();
      if (!sheetRes.ok) {
        await adminClient
          .from("hr_sheet_connections")
          .update({
            last_sync_status: "error",
            last_sync_direction: "app_to_sheets",
            last_error: `HTTP ${sheetRes.status}: ${resText.slice(0, 200)}`,
          })
          .eq("company_id", companyId);
        return jsonRes({ error: `Google Sheets devolveu erro (${sheetRes.status}).` }, 502);
      }

      const totalRows = snapshot.Colaboradores.length;
      await adminClient
        .from("hr_sheet_connections")
        .update({
          last_synced_at: new Date().toISOString(),
          last_sync_direction: "app_to_sheets",
          last_sync_status: "success",
          last_error: null,
        })
        .eq("company_id", companyId);

      await adminClient.from("hr_sheet_sync_logs").insert({
        company_id: companyId,
        direction: "app_to_sheets",
        status: "success",
        rows_affected: totalRows,
        summary: `Enviados ${totalRows} colaboradores para o Google Sheets.`,
      });

      return jsonRes({ ok: true, rowsPushed: totalRows });
    }

    if (action === "pull_from_sheets") {
      if (!conn?.apps_script_webhook_url) {
        return jsonRes({ error: "Configure primeiro o URL do Google Apps Script." }, 400);
      }

      const sheetRes = await fetch(conn.apps_script_webhook_url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "read_snapshot",
          sync_secret: conn.sync_secret,
          company_id: companyId,
        }),
      });

      if (!sheetRes.ok) {
        const errText = await sheetRes.text();
        await adminClient
          .from("hr_sheet_connections")
          .update({
            last_sync_status: "error",
            last_sync_direction: "sheets_to_app",
            last_error: `HTTP ${sheetRes.status}: ${errText.slice(0, 200)}`,
          })
          .eq("company_id", companyId);
        return jsonRes({ error: `Erro ao ler do Google Sheets (${sheetRes.status}).` }, 502);
      }

      const data = (await sheetRes.json()) as Record<string, unknown>;
      const rowsAffected = await applyIncomingPayloadToDb(
        adminClient,
        companyId,
        data,
        "sheets_to_app",
      );
      return jsonRes({ ok: true, rowsAffected });
    }

    return jsonRes({ error: "Ação inválida." }, 400);
  } catch (err) {
    console.error("hr-sheets-sync error:", err);
    return jsonRes(
      { error: err instanceof Error ? err.message : "Erro na sincronização de RH." },
      500,
    );
  }
});
