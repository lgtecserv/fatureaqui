import { supabase } from "@/lib/supabase";
import { computeAgeFromIso } from "@/lib/hr-analytics";
import { normalizeExcelDate, parseMoney, parseSimNao } from "@/lib/hr-excel";
import { validateAppsScriptWebAppUrl } from "@/lib/hr-sheets-url";
import type {
  HrChangeHistory,
  HrDependent,
  HrEducationRecord,
  HrEmergencyContact,
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeePayment,
  HrSheetConnection,
} from "@/types";

export { validateAppsScriptWebAppUrl };

export interface IncomingHrPayload {
  employees: Array<Record<string, unknown>>;
  emergency: Array<Record<string, unknown>>;
  education: Array<Record<string, unknown>>;
  documents: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  dependents: Array<Record<string, unknown>>;
  history: Array<Record<string, unknown>>;
}

function isNonNull<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

async function callGoogleAppsScript(params: {
  webhookUrl: string;
  method: "GET" | "POST";
  body?: Record<string, unknown>;
}): Promise<Record<string, unknown>> {
  const check = validateAppsScriptWebAppUrl(params.webhookUrl);
  if (!check.valid) {
    throw new Error(check.reason || "URL do Google Apps Script inválido.");
  }

  // 1. Prefer same-origin server proxy (/api/hr-sheets-proxy) to bypass browser CORS edge cases
  let transportFallbackNeeded = false;
  try {
    const proxyRes = await fetch("/api/hr-sheets-proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(params),
    });
    const contentType = proxyRes.headers.get("content-type") || "";
    if (proxyRes.status !== 404 && contentType.includes("application/json")) {
      const json = (await proxyRes.json()) as {
        ok?: boolean;
        error?: string;
        data?: Record<string, unknown>;
      };
      if (!proxyRes.ok || json.ok === false) {
        throw new Error(json.error || `Erro HTTP ${proxyRes.status} ao contactar Google Sheets.`);
      }
      return json.data || {};
    }
    transportFallbackNeeded = true;
  } catch (err) {
    // Only fall back on transport errors or missing route (e.g. static Capacitor bundle);
    // rethrow explicit JSON application errors returned by the proxy.
    if (err instanceof Error && !/Failed to fetch|NetworkError|Load failed/i.test(err.message)) {
      if (!transportFallbackNeeded) throw err;
    }
    transportFallbackNeeded = true;
  }

  // 2. Fallback: direct simple-CORS fetch to Google Apps Script (text/plain / plain GET)
  let targetUrl = params.webhookUrl.trim();
  const useGet = params.method === "GET";
  if (useGet && params.body) {
    const u = new URL(targetUrl);
    for (const [k, v] of Object.entries(params.body)) {
      if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
    }
    targetUrl = u.toString();
  }

  const res = await fetch(targetUrl, {
    method: useGet ? "GET" : "POST",
    redirect: "follow",
    ...(useGet
      ? {}
      : {
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify(params.body || {}),
        }),
  });
  const txt = (await res.text()).trim();
  if (!res.ok) {
    throw new Error(`Google Sheets devolveu erro HTTP ${res.status}.`);
  }
  if (txt.startsWith("<") || /accounts\.google\.com/i.test(txt)) {
    throw new Error(
      "O Google Apps Script devolveu página de login. Verifique se publicou com acesso 'Qualquer pessoa' e usou o URL /exec.",
    );
  }
  return (JSON.parse(txt || "{}") as Record<string, unknown>) || {};
}

export async function syncHrPayloadToDb(params: {
  companyId: string;
  payload: Partial<IncomingHrPayload>;
  canImportSalaries: boolean;
  replaceDependents?: boolean;
  includeHistory?: boolean;
  direction: "sheets_to_app" | "excel_import";
  summaryLabel?: string;
}): Promise<number> {
  const {
    companyId,
    payload,
    canImportSalaries,
    replaceDependents = true,
    includeHistory = false,
    direction,
    summaryLabel,
  } = params;

  const rawEmployees = Array.isArray(payload.employees) ? payload.employees : [];
  const rawEmergency = Array.isArray(payload.emergency) ? payload.emergency : [];
  const rawEducation = Array.isArray(payload.education) ? payload.education : [];
  const rawDocuments = Array.isArray(payload.documents) ? payload.documents : [];
  const rawPayments = Array.isArray(payload.payments) ? payload.payments : [];
  const rawDependents = Array.isArray(payload.dependents) ? payload.dependents : [];
  const rawHistory = Array.isArray(payload.history) ? payload.history : [];

  let seq = 1;
  const empRows = rawEmployees
    .map((r) => {
      const fullName = String(r.full_name || "").trim();
      if (!fullName) return null;
      const code = String(r.employee_code || "").trim() || `RH-${String(seq++).padStart(3, "0")}`;
      const statusRaw = String(r.status || "Ativo").trim();
      const validStatus = ["Ativo", "Suspenso", "Desligado"].includes(statusRaw)
        ? statusRaw
        : "Ativo";
      return {
        company_id: companyId,
        employee_code: code,
        full_name: fullName,
        preferred_name: r.preferred_name ? String(r.preferred_name).trim() : null,
        birth_date: normalizeExcelDate(r.birth_date),
        gender: r.gender ? String(r.gender).trim() : null,
        nationality: r.nationality ? String(r.nationality).trim() : "Moçambicana",
        marital_status: r.marital_status ? String(r.marital_status).trim() : null,
        document_number: r.document_number ? String(r.document_number).trim() : null,
        document_expiry: normalizeExcelDate(r.document_expiry),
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
        hire_date: normalizeExcelDate(r.hire_date),
        contract_type: r.contract_type ? String(r.contract_type).trim() : "Efetivo",
        work_location: r.work_location ? String(r.work_location).trim() : null,
        work_schedule: r.work_schedule ? String(r.work_schedule).trim() : null,
        status: validStatus,
        contract_end_date: normalizeExcelDate(r.contract_end_date),
        probation_end_date: normalizeExcelDate(r.probation_end_date),
        termination_date: normalizeExcelDate(r.termination_date),
        notes: r.notes ? String(r.notes).trim() : null,
      };
    })
    .filter(isNonNull);

  if (empRows.length > 0) {
    const { error: empErr } = await supabase
      .from("hr_employees")
      .upsert(empRows, { onConflict: "company_id,employee_code" });
    if (empErr) throw empErr;
  }

  const { data: dbEmps, error: fetchErr } = await supabase
    .from("hr_employees")
    .select("id, employee_code")
    .eq("company_id", companyId);
  if (fetchErr) throw fetchErr;
  const codeMap = new Map<string, string>(
    (dbEmps || []).map((e) => [String(e.employee_code).trim(), e.id]),
  );

  let rowsAffected = empRows.length;

  if (rawEmergency.length > 0) {
    const rows = rawEmergency
      .map((r) => {
        const empId = codeMap.get(String(r.employee_code || "").trim());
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
      .filter(isNonNull);
    if (rows.length > 0) {
      const { error } = await supabase
        .from("hr_emergency_contacts")
        .upsert(rows, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += rows.length;
    }
  }

  if (rawEducation.length > 0) {
    const rows = rawEducation
      .map((r) => {
        const empId = codeMap.get(String(r.employee_code || "").trim());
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
      .filter(isNonNull);
    if (rows.length > 0) {
      const { error } = await supabase
        .from("hr_education_records")
        .upsert(rows, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += rows.length;
    }
  }

  if (rawDocuments.length > 0) {
    const rows = rawDocuments
      .map((r) => {
        const empId = codeMap.get(String(r.employee_code || "").trim());
        if (!empId) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          has_bi: parseSimNao(r.has_bi),
          has_nuit: parseSimNao(r.has_nuit),
          has_cv: parseSimNao(r.has_cv),
          has_certificates: parseSimNao(r.has_certificates),
          has_photo: parseSimNao(r.has_photo),
          has_signed_contract: parseSimNao(r.has_signed_contract),
          has_nda: parseSimNao(r.has_nda),
          has_consent: parseSimNao(r.has_consent),
          folder_url: r.folder_url ? String(r.folder_url).trim() : null,
          last_verified_at: normalizeExcelDate(r.last_verified_at),
        };
      })
      .filter(isNonNull);
    if (rows.length > 0) {
      const { error } = await supabase
        .from("hr_employee_documents")
        .upsert(rows, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += rows.length;
    }
  }

  if (canImportSalaries && rawPayments.length > 0) {
    const rows = rawPayments
      .map((r) => {
        const empId = codeMap.get(String(r.employee_code || "").trim());
        if (!empId) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          payment_method: r.payment_method ? String(r.payment_method).trim() : "Banco",
          bank_or_operator: r.bank_or_operator ? String(r.bank_or_operator).trim() : null,
          account_number: r.account_number ? String(r.account_number).trim() : null,
          base_salary: parseMoney(r.base_salary),
          allowances: parseMoney(r.allowances),
        };
      })
      .filter(isNonNull);
    if (rows.length > 0) {
      const { error } = await supabase
        .from("hr_employee_payments")
        .upsert(rows, { onConflict: "employee_id" });
      if (error) throw error;
      rowsAffected += rows.length;
    }
  }

  if (rawDependents.length > 0 && replaceDependents) {
    const affectedEmpIds = Array.from(
      new Set(
        rawDependents
          .map((d) => codeMap.get(String(d.employee_code || "").trim()))
          .filter(isNonNull),
      ),
    );
    if (affectedEmpIds.length > 0) {
      await supabase.from("hr_dependents").delete().in("employee_id", affectedEmpIds);
      const depRows = rawDependents
        .map((d) => {
          const empId = codeMap.get(String(d.employee_code || "").trim());
          const dname = String(d.dependent_name || "").trim();
          if (!empId || !dname) return null;
          return {
            company_id: companyId,
            employee_id: empId,
            dependent_name: dname,
            relationship: d.relationship ? String(d.relationship).trim() : null,
            birth_date: normalizeExcelDate(d.birth_date),
          };
        })
        .filter(isNonNull);
      if (depRows.length > 0) {
        const { error } = await supabase.from("hr_dependents").insert(depRows);
        if (error) throw error;
        rowsAffected += depRows.length;
      }
    }
  }

  if (rawHistory.length > 0 && includeHistory) {
    const histRows = rawHistory
      .map((h) => {
        const empId = codeMap.get(String(h.employee_code || "").trim());
        const ctype = String(h.change_type || "").trim();
        if (!empId || !ctype) return null;
        return {
          company_id: companyId,
          employee_id: empId,
          change_date: normalizeExcelDate(h.change_date) || new Date().toISOString().slice(0, 10),
          change_type: ctype,
          previous_value: h.previous_value ? String(h.previous_value) : null,
          new_value: h.new_value ? String(h.new_value) : null,
          recorded_by: h.recorded_by
            ? String(h.recorded_by)
            : direction === "excel_import"
              ? "Excel"
              : "Google Sheets",
        };
      })
      .filter(isNonNull);
    if (histRows.length > 0) {
      const { error } = await supabase.from("hr_change_history").insert(histRows);
      if (error) throw error;
      rowsAffected += histRows.length;
    }
  }

  if (direction === "sheets_to_app") {
    await supabase
      .from("hr_sheet_connections")
      .update({
        last_synced_at: new Date().toISOString(),
        last_sync_direction: "sheets_to_app",
        last_sync_status: "success",
        last_error: null,
      })
      .eq("company_id", companyId);
  }

  await supabase.from("hr_sheet_sync_logs").insert({
    company_id: companyId,
    direction,
    status: "success",
    rows_affected: empRows.length > 0 ? empRows.length : rowsAffected,
    summary:
      summaryLabel ||
      (direction === "sheets_to_app"
        ? `Sincronizados ${rowsAffected} registo(s) a partir de Google Sheets.`
        : `Importados ${empRows.length} colaborador(es) a partir de Excel.`),
  });

  return rowsAffected;
}

export async function buildSheetsSnapshotFromDb(
  companyId: string,
  includePayments: boolean,
): Promise<Record<string, unknown[][]>> {
  const [empRes, emgRes, eduRes, docRes, payRes, depRes, histRes] = await Promise.all([
    supabase.from("hr_employees").select("*").eq("company_id", companyId).order("employee_code"),
    supabase.from("hr_emergency_contacts").select("*").eq("company_id", companyId),
    supabase.from("hr_education_records").select("*").eq("company_id", companyId),
    supabase.from("hr_employee_documents").select("*").eq("company_id", companyId),
    includePayments
      ? supabase.from("hr_employee_payments").select("*").eq("company_id", companyId)
      : Promise.resolve({ data: [] as HrEmployeePayment[], error: null }),
    supabase.from("hr_dependents").select("*").eq("company_id", companyId),
    supabase
      .from("hr_change_history")
      .select("*")
      .eq("company_id", companyId)
      .order("change_date", { ascending: false })
      .limit(300),
  ]);

  if (empRes.error) throw empRes.error;
  const emps = (empRes.data || []) as HrEmployee[];
  const idToEmp = new Map(emps.map((e) => [e.id, e]));

  const colaboradores = emps.map((e) => [
    e.employee_code,
    e.full_name,
    e.preferred_name || "",
    e.birth_date || "",
    computeAgeFromIso(e.birth_date) ?? "",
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
    "",
    e.notes || "",
    (e.updated_at || "").slice(0, 10),
  ]);

  const emergencia = ((emgRes.data || []) as HrEmergencyContact[]).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    return [
      emp?.employee_code || "",
      emp?.full_name || "",
      r.contact_name,
      r.relationship || "",
      r.phone || "",
    ];
  });

  const formacao = ((eduRes.data || []) as HrEducationRecord[]).map((r) => {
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

  const yn = (b?: boolean) => (b ? "Sim" : "Não");
  const documentos = ((docRes.data || []) as HrEmployeeDocument[]).map((r) => {
    const emp = idToEmp.get(r.employee_id);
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

  const pagamentos = ((payRes.data || []) as HrEmployeePayment[]).map((r) => {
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

  const dependentes = ((depRes.data || []) as HrDependent[]).map((r) => {
    const emp = idToEmp.get(r.employee_id);
    return [
      emp?.employee_code || "",
      emp?.full_name || "",
      r.dependent_name,
      r.relationship || "",
      r.birth_date || "",
    ];
  });

  const historico = ((histRes.data || []) as HrChangeHistory[]).map((r) => {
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

  const snapshot: Record<string, unknown[][]> = {
    Colaboradores: colaboradores,
    "Emergência": emergencia,
    "Formação": formacao,
    Documentos: documentos,
    Dependentes: dependentes,
    "Histórico": historico,
  };
  if (includePayments) {
    snapshot.Pagamentos = pagamentos;
  }
  return snapshot;
}

export async function pushCompanyHrToGoogleSheets(params: {
  companyId: string;
  canViewSalaries?: boolean;
  silent?: boolean;
}): Promise<{ ok: boolean; skipped?: boolean; reason?: string; rowsPushed?: number }> {
  const { companyId, canViewSalaries = false, silent = false } = params;

  const { data: conn } = await supabase
    .from("hr_sheet_connections")
    .select("*")
    .eq("company_id", companyId)
    .maybeSingle();

  const typedConn = conn as HrSheetConnection | null;
  if (!typedConn?.apps_script_webhook_url) {
    if (silent) return { ok: false, skipped: true, reason: "no_webhook_url" };
    throw new Error("Configure primeiro o URL da App da Web do Google Apps Script (/exec).");
  }

  if (silent && !typedConn.auto_sync_enabled) {
    return { ok: true, skipped: true, reason: "auto_sync_disabled" };
  }

  const check = validateAppsScriptWebAppUrl(typedConn.apps_script_webhook_url);
  if (!check.valid) {
    if (silent) return { ok: false, skipped: true, reason: "invalid_webhook_url" };
    throw new Error(check.reason);
  }

  try {
    const snapshot = await buildSheetsSnapshotFromDb(companyId, canViewSalaries);
    const res = await callGoogleAppsScript({
      webhookUrl: typedConn.apps_script_webhook_url,
      method: "POST",
      body: {
        action: "write_snapshot",
        sync_secret: typedConn.sync_secret,
        company_id: companyId,
        sheets: snapshot,
      },
    });

    if (res.ok === false) {
      throw new Error(
        String(res.error || "O script do Google Sheets recusou o pedido (verifique o código copiado)."),
      );
    }

    const totalRows = snapshot.Colaboradores.length;
    await supabase
      .from("hr_sheet_connections")
      .update({
        last_synced_at: new Date().toISOString(),
        last_sync_direction: "app_to_sheets",
        last_sync_status: "success",
        last_error: null,
      })
      .eq("company_id", companyId);

    await supabase.from("hr_sheet_sync_logs").insert({
      company_id: companyId,
      direction: "app_to_sheets",
      status: "success",
      rows_affected: totalRows,
      summary: `Enviados ${totalRows} colaboradores para o Google Sheets.`,
    });

    return { ok: true, rowsPushed: totalRows };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao enviar dados para o Google Sheets.";
    await supabase
      .from("hr_sheet_connections")
      .update({
        last_sync_status: "error",
        last_sync_direction: "app_to_sheets",
        last_error: msg.slice(0, 200),
      })
      .eq("company_id", companyId);
    if (silent) return { ok: false, skipped: true, reason: msg };
    throw err;
  }
}

export async function pullCompanyHrFromGoogleSheets(params: {
  companyId: string;
  canViewSalaries: boolean;
}): Promise<{ rowsAffected: number }> {
  const { companyId, canViewSalaries } = params;

  const { data: conn } = await supabase
    .from("hr_sheet_connections")
    .select("*")
    .eq("company_id", companyId)
    .maybeSingle();

  const typedConn = conn as HrSheetConnection | null;
  if (!typedConn?.apps_script_webhook_url) {
    throw new Error("Configure primeiro o URL da App da Web do Google Apps Script (/exec).");
  }

  const check = validateAppsScriptWebAppUrl(typedConn.apps_script_webhook_url);
  if (!check.valid) {
    throw new Error(check.reason);
  }

  try {
    const rawData = await callGoogleAppsScript({
      webhookUrl: typedConn.apps_script_webhook_url,
      method: "GET",
      body: {
        sync_secret: typedConn.sync_secret,
        action: "read_snapshot",
      },
    });

    if (rawData.ok === false) {
      throw new Error(
        String(rawData.error || "Segredo inválido no Google Sheets. Copie o Script atualizado."),
      );
    }

    const rowsAffected = await syncHrPayloadToDb({
      companyId,
      payload: rawData as Partial<IncomingHrPayload>,
      canImportSalaries: canViewSalaries,
      replaceDependents: true,
      includeHistory: false,
      direction: "sheets_to_app",
    });

    return { rowsAffected };
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Erro ao puxar dados do Google Sheets.";
    await supabase
      .from("hr_sheet_connections")
      .update({
        last_sync_status: "error",
        last_sync_direction: "sheets_to_app",
        last_error: msg.slice(0, 200),
      })
      .eq("company_id", companyId);
    throw err;
  }
}
