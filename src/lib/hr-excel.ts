import type {
  HrChangeHistory,
  HrDependent,
  HrEducationRecord,
  HrEmergencyContact,
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeePayment,
} from "@/types";
import { saveBlobDownload } from "@/lib/native-download";
import { computeAgeFromIso, computeEmployeeAlertSummary, countMissingEmployeeDocuments } from "@/lib/hr-analytics";

export interface ParsedHrWorkbook {
  fileName: string;
  detectedSheets: string[];
  employees: Array<Record<string, unknown>>;
  emergency: Array<Record<string, unknown>>;
  education: Array<Record<string, unknown>>;
  documents: Array<Record<string, unknown>>;
  payments: Array<Record<string, unknown>>;
  dependents: Array<Record<string, unknown>>;
  history: Array<Record<string, unknown>>;
  warnings: string[];
}

function normKey(raw: unknown): string {
  return String(raw || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "");
}

export function normalizeExcelDate(val: unknown): string | null {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, "0");
    const d = String(val.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  if (typeof val === "number" && Number.isFinite(val) && val > 2000 && val < 100000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.round(val) * 86400000;
    const dt = new Date(utcMs);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(s);
  if (dmy) {
    return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  }
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

export function parseMoney(val: unknown): number {
  if (typeof val === "number" && Number.isFinite(val)) return Math.max(0, val);
  if (typeof val === "string") {
    const cleaned = val
      .replace(/\s+/g, "")
      .replace(/MZN|MT/gi, "")
      .replace(/\.(?=\d{3}(?:\D|$))/g, "")
      .replace(",", ".");
    const num = Number(cleaned);
    return Number.isFinite(num) ? Math.max(0, num) : 0;
  }
  return 0;
}

export function parseSimNao(val: unknown): boolean {
  if (typeof val === "boolean") return val;
  const s = normKey(val);
  return s === "sim" || s === "yes" || s === "true" || s === "1" || s === "s";
}

function pick(row: Record<string, unknown>, ...aliases: string[]): unknown {
  for (const alias of aliases) {
    const k = normKey(alias);
    if (k in row && row[k] !== "" && row[k] !== null && row[k] !== undefined) {
      return row[k];
    }
  }
  // Fuzzy fallback: partial containment
  const keys = Object.keys(row);
  for (const alias of aliases) {
    const k = normKey(alias);
    const hit = keys.find((existing) => existing.includes(k));
    if (hit && row[hit] !== "" && row[hit] !== null && row[hit] !== undefined) {
      return row[hit];
    }
  }
  return undefined;
}

function sheetToNormalizedRows(XLSX: typeof import("xlsx"), sheet: import("xlsx").WorkSheet) {
  const rawMatrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: "",
    raw: true,
  });
  if (rawMatrix.length < 2) return [];

  // Locate header row (first row with >= 2 non-empty string headers)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(5, rawMatrix.length); i++) {
    const nonEmpty = rawMatrix[i].filter((c) => String(c || "").trim().length > 0);
    if (nonEmpty.length >= 2) {
      headerRowIdx = i;
      break;
    }
  }

  const rawHeaders = rawMatrix[headerRowIdx].map((h) => normKey(h));
  const objects: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < rawMatrix.length; r++) {
    const line = rawMatrix[r];
    if (!line || line.every((cell) => String(cell ?? "").trim() === "")) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < rawHeaders.length; c++) {
      const h = rawHeaders[c];
      if (!h) continue;
      obj[h] = line[c];
    }
    objects.push(obj);
  }
  return objects;
}

export async function parseHrExcelFile(file: File): Promise<ParsedHrWorkbook> {
  const XLSX = await import("xlsx");
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array", cellDates: false });

  const sheetMap = new Map<string, string>();
  for (const name of wb.SheetNames) {
    sheetMap.set(normKey(name), name);
  }

  const findSheet = (...candidates: string[]) => {
    for (const c of candidates) {
      const hit = sheetMap.get(normKey(c));
      if (hit) return wb.Sheets[hit];
    }
    return null;
  };

  const warnings: string[] = [];
  const employees: Array<Record<string, unknown>> = [];
  const emergency: Array<Record<string, unknown>> = [];
  const education: Array<Record<string, unknown>> = [];
  const documents: Array<Record<string, unknown>> = [];
  const payments: Array<Record<string, unknown>> = [];
  const dependents: Array<Record<string, unknown>> = [];
  const history: Array<Record<string, unknown>> = [];

  // 1. Colaboradores sheet (or first non-README sheet fallback for generic Excel/CSV)
  const colabSheet =
    findSheet("Colaboradores", "Colaborador", "Funcionarios", "Employees", "Dados") ||
    wb.Sheets[wb.SheetNames.find((n) => !["leia_me", "resumo", "listas"].includes(normKey(n))) || wb.SheetNames[0]];

  if (colabSheet) {
    const rows = sheetToNormalizedRows(XLSX, colabSheet);
    let seq = 1;
    for (const r of rows) {
      const fullName = String(
        pick(r, "Nome completo", "Nome", "Full name", "Colaborador", "Funcionario") || "",
      ).trim();
      if (!fullName) continue;
      let code = String(
        pick(r, "N de colaborador", "N.º de colaborador", "Codigo", "ID", "Employee code") || "",
      ).trim();
      if (!code) {
        code = `RH-${String(seq).padStart(3, "0")}`;
      }
      seq++;

      const statusRaw = String(pick(r, "Estado", "Status", "Situacao") || "Ativo").trim();
      const status = ["Ativo", "Suspenso", "Desligado"].includes(statusRaw)
        ? statusRaw
        : /susp/i.test(statusRaw)
          ? "Suspenso"
          : /deslig|inativ|sai/i.test(statusRaw)
            ? "Desligado"
            : "Ativo";

      employees.push({
        employee_code: code,
        full_name: fullName,
        preferred_name: pick(r, "Nome preferido", "Apelido") || null,
        birth_date: normalizeExcelDate(pick(r, "Data de nascimento", "Nascimento", "Birth date")),
        gender: pick(r, "Sexo", "Genero", "Gender") || null,
        nationality: pick(r, "Nacionalidade", "Nationality") || "Moçambicana",
        marital_status: pick(r, "Estado civil", "Marital status") || null,
        document_number: pick(r, "N do BI documento", "N.º do BI", "BI", "Documento") || null,
        document_expiry: normalizeExcelDate(pick(r, "Validade do documento", "Validade BI", "Expiry")),
        nuit: pick(r, "NUIT") ? String(pick(r, "NUIT")) : null,
        inss_number: pick(r, "N INSS", "INSS") ? String(pick(r, "N INSS", "INSS")) : null,
        phone: pick(r, "Telefone", "Telemovel", "Phone", "Contacto") ? String(pick(r, "Telefone", "Telemovel", "Phone", "Contacto")) : null,
        whatsapp: pick(r, "WhatsApp") ? String(pick(r, "WhatsApp")) : null,
        email: pick(r, "E-mail", "Email") ? String(pick(r, "E-mail", "Email")).trim() : null,
        province: pick(r, "Provincia", "Province") || null,
        city: pick(r, "Cidade Distrito", "Cidade", "Distrito", "City") || null,
        address: pick(r, "Bairro Endereco", "Endereco", "Morada", "Address") || null,
        job_title: pick(r, "Cargo Funcao", "Cargo", "Funcao", "Role", "Job title") || null,
        department: pick(r, "Departamento", "Department", "Area") || null,
        direct_manager: pick(r, "Chefia direta", "Supervisor", "Manager") || null,
        hire_date: normalizeExcelDate(pick(r, "Data de admissao", "Admissao", "Hire date")),
        contract_type: pick(r, "Tipo de contrato", "Contrato", "Contract type") || "Efetivo",
        work_location: pick(r, "Local de trabalho", "Local", "Work location") || null,
        work_schedule: pick(r, "Horario", "Schedule") || null,
        status,
        contract_end_date: normalizeExcelDate(pick(r, "Fim do contrato", "Contract end")),
        probation_end_date: normalizeExcelDate(pick(r, "Fim do periodo experimental", "Periodo experimental")),
        termination_date: normalizeExcelDate(pick(r, "Data de saida", "Demissao")),
        notes: pick(r, "Observacoes", "Notas", "Notes") || null,
      });

      // Fallback: if single-sheet Excel includes salary column right on main sheet
      const inlineSalary = pick(r, "Salario base", "Salario", "Vencimento", "Base salary");
      if (inlineSalary !== undefined && !findSheet("Pagamentos", "Salarios", "Payments")) {
        payments.push({
          employee_code: code,
          payment_method: pick(r, "Forma de pagamento", "Pagamento") || "Banco",
          bank_or_operator: pick(r, "Banco Operadora", "Banco", "Operadora") || null,
          account_number: pick(r, "N da conta", "Conta", "M-Pesa") || null,
          base_salary: parseMoney(inlineSalary),
          allowances: parseMoney(pick(r, "Subsidios", "Subsidio", "Allowances")),
        });
      }
    }
  } else {
    warnings.push("Não foi encontrada uma aba de colaboradores válida.");
  }

  // 2. Emergência
  const emgSheet = findSheet("Emergência", "Emergencia", "Emergency");
  if (emgSheet) {
    for (const r of sheetToNormalizedRows(XLSX, emgSheet)) {
      const code = String(pick(r, "N de colaborador", "Codigo") || "").trim();
      const contactName = String(pick(r, "Contacto de emergencia nome", "Contacto de emergencia", "Nome") || "").trim();
      if (!code || !contactName) continue;
      emergency.push({
        employee_code: code,
        contact_name: contactName,
        relationship: pick(r, "Parentesco", "Relacao") || null,
        phone: pick(r, "Telefone", "Contacto") ? String(pick(r, "Telefone", "Contacto")) : null,
      });
    }
  }

  // 3. Formação
  const eduSheet = findSheet("Formação", "Formacao", "Education");
  if (eduSheet) {
    for (const r of sheetToNormalizedRows(XLSX, eduSheet)) {
      const code = String(pick(r, "N de colaborador", "Codigo") || "").trim();
      const level = pick(r, "Nivel academico", "Nivel");
      const inst = pick(r, "Instituicao de ensino", "Instituicao");
      const course = pick(r, "Curso Area", "Curso");
      if (!code || (!level && !inst && !course)) continue;
      education.push({
        employee_code: code,
        academic_level: level ? String(level) : null,
        institution: inst ? String(inst) : null,
        course_area: course ? String(course) : null,
        certificates: pick(r, "Outras formacoes e certificados", "Certificados") ? String(pick(r, "Outras formacoes e certificados", "Certificados")) : null,
        languages: pick(r, "Linguas", "Idiomas") ? String(pick(r, "Linguas", "Idiomas")) : null,
        previous_experience: pick(r, "Experiencia anterior") ? String(pick(r, "Experiencia anterior")) : null,
      });
    }
  }

  // 4. Documentos
  const docSheet = findSheet("Documentos", "Documents");
  if (docSheet) {
    for (const r of sheetToNormalizedRows(XLSX, docSheet)) {
      const code = String(pick(r, "N de colaborador", "Codigo") || "").trim();
      const docCols = [
        pick(r, "Copia do BI"),
        pick(r, "Copia do NUIT"),
        pick(r, "Curriculo", "CV"),
        pick(r, "Certificados"),
        pick(r, "Fotografia tipo passe", "Foto"),
        pick(r, "Contrato assinado"),
        pick(r, "Termo de confidencialidade", "NDA"),
        pick(r, "Declaracao de consentimento", "Consentimento"),
        pick(r, "Link da pasta", "Pasta", "Link"),
        pick(r, "Data da ultima verificacao"),
      ];
      const hasAnyFlag = docCols.some(
        (v) => v !== undefined && String(v).trim() !== "",
      );
      if (!code || !hasAnyFlag) continue;
      documents.push({
        employee_code: code,
        has_bi: parseSimNao(pick(r, "Copia do BI")),
        has_nuit: parseSimNao(pick(r, "Copia do NUIT")),
        has_cv: parseSimNao(pick(r, "Curriculo", "CV")),
        has_certificates: parseSimNao(pick(r, "Certificados")),
        has_photo: parseSimNao(pick(r, "Fotografia tipo passe", "Foto")),
        has_signed_contract: parseSimNao(pick(r, "Contrato assinado")),
        has_nda: parseSimNao(pick(r, "Termo de confidencialidade", "NDA")),
        has_consent: parseSimNao(pick(r, "Declaracao de consentimento", "Consentimento")),
        folder_url: pick(r, "Link da pasta", "Pasta", "Link") ? String(pick(r, "Link da pasta", "Pasta", "Link")) : null,
        last_verified_at: normalizeExcelDate(pick(r, "Data da ultima verificacao")),
      });
    }
  }

  // 5. Pagamentos
  const paySheet = findSheet("Pagamentos", "Salarios", "Payments");
  if (paySheet) {
    for (const r of sheetToNormalizedRows(XLSX, paySheet)) {
      const code = String(pick(r, "N de colaborador", "Codigo") || "").trim();
      const base = pick(r, "Salario base", "Salario");
      const allow = pick(r, "Subsidios", "Subsidio");
      const method = pick(r, "Forma de pagamento");
      if (!code || (base === undefined && !method)) continue;
      payments.push({
        employee_code: code,
        payment_method: method ? String(method) : "Banco",
        bank_or_operator: pick(r, "Banco Operadora", "Banco", "Operadora") ? String(pick(r, "Banco Operadora", "Banco", "Operadora")) : null,
        account_number: pick(r, "N da conta", "Conta", "Numero M-Pesa") ? String(pick(r, "N da conta", "Conta", "Numero M-Pesa")) : null,
        base_salary: parseMoney(base),
        allowances: parseMoney(allow),
      });
    }
  }

  // 6. Dependentes
  const depSheet = findSheet("Dependentes", "Dependents");
  if (depSheet) {
    for (const r of sheetToNormalizedRows(XLSX, depSheet)) {
      const code = String(pick(r, "N de colaborador", "Codigo") || "").trim();
      const dname = String(pick(r, "Nome do dependente", "Dependente") || "").trim();
      if (!code || !dname) continue;
      dependents.push({
        employee_code: code,
        dependent_name: dname,
        relationship: pick(r, "Parentesco") || null,
        birth_date: normalizeExcelDate(pick(r, "Data de nascimento")),
      });
    }
  }

  // 7. Histórico
  const histSheet = findSheet("Histórico", "Historico", "History");
  if (histSheet) {
    for (const r of sheetToNormalizedRows(XLSX, histSheet)) {
      const code = String(pick(r, "N de colaborador", "Codigo") || "").trim();
      const ctype = String(pick(r, "Tipo de alteracao", "Tipo") || "").trim();
      if (!code || !ctype) continue;
      history.push({
        change_date: normalizeExcelDate(pick(r, "Data da alteracao", "Data")) || new Date().toISOString().slice(0, 10),
        employee_code: code,
        change_type: ctype,
        previous_value: pick(r, "Valor anterior") ? String(pick(r, "Valor anterior")) : null,
        new_value: pick(r, "Novo valor") ? String(pick(r, "Novo valor")) : null,
        recorded_by: pick(r, "Registado por") ? String(pick(r, "Registado por")) : "Importação Excel",
      });
    }
  }

  if (employees.length === 0) {
    warnings.push("Nenhum colaborador válido encontrado no ficheiro carregado.");
  }

  return {
    fileName: file.name,
    detectedSheets: wb.SheetNames,
    employees,
    emergency,
    education,
    documents,
    payments,
    dependents,
    history,
    warnings,
  };
}

export async function exportHrWorkbookToExcel(params: {
  companyName: string;
  employees: HrEmployee[];
  emergencyByEmp: Record<string, HrEmergencyContact>;
  educationByEmp: Record<string, HrEducationRecord>;
  documentsByEmp: Record<string, HrEmployeeDocument>;
  paymentsByEmp: Record<string, HrEmployeePayment>;
  dependents: HrDependent[];
  history: HrChangeHistory[];
  includePaymentsSheet: boolean;
}) {
  const XLSX = await import("xlsx");
  const wb = XLSX.utils.book_new();
  const empById = new Map(params.employees.map((e) => [e.id, e]));

  // Sheet 1: Leia-me
  const readmeRows = [
    [`${params.companyName} — Base de dados de Recursos Humanos (FatureAqui)`],
    ["Exportado automaticamente pelo módulo de Recursos Humanos FatureAqui."],
    ["Cada colaborador tem um N.º único (ex.: LG-001) que liga todas as abas."],
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(readmeRows), "Leia-me");

  // Sheet 2: Resumo
  const active = params.employees.filter((e) => e.status === "Ativo").length;
  const suspended = params.employees.filter((e) => e.status === "Suspenso").length;
  const dismissed = params.employees.filter((e) => e.status === "Desligado").length;
  const totalPayroll = params.includePaymentsSheet
    ? Object.values(params.paymentsByEmp).reduce(
        (sum, p) => sum + Number(p.base_salary || 0) + Number(p.allowances || 0),
        0,
      )
    : null;
  const resumoRows = [
    [`${params.companyName} — Resumo de Recursos Humanos`],
    ["Total de colaboradores", params.employees.length],
    ["Ativos", active],
    ["Suspensos", suspended],
    ["Desligados", dismissed],
    ...(totalPayroll !== null ? [["Folha mensal bruta (MZN)", totalPayroll]] : []),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resumoRows), "Resumo");

  // Sheet 3: Colaboradores
  const colabHeaders = [
    "N.º de colaborador", "Nome completo", "Nome preferido", "Data de nascimento", "Idade (auto)",
    "Sexo", "Nacionalidade", "Estado civil", "N.º do BI / documento", "Validade do documento",
    "NUIT", "N.º INSS", "Telefone", "WhatsApp", "E-mail", "Província", "Cidade / Distrito",
    "Bairro / Endereço", "Cargo / Função", "Departamento", "Chefia direta", "Data de admissão",
    "Tipo de contrato", "Local de trabalho", "Horário", "Estado", "Fim do contrato",
    "Fim do período experimental", "Data de saída", "Alerta (auto)", "Observações", "Última atualização",
  ];
  const colabData = params.employees.map((e) => {
    const doc = params.documentsByEmp[e.id];
    const alert = computeEmployeeAlertSummary(e, doc);
    return [
      e.employee_code, e.full_name, e.preferred_name || "", e.birth_date || "",
      computeAgeFromIso(e.birth_date) ?? "", e.gender || "", e.nationality || "",
      e.marital_status || "", e.document_number || "", e.document_expiry || "",
      e.nuit || "", e.inss_number || "", e.phone || "", e.whatsapp || "", e.email || "",
      e.province || "", e.city || "", e.address || "", e.job_title || "", e.department || "",
      e.direct_manager || "", e.hire_date || "", e.contract_type || "", e.work_location || "",
      e.work_schedule || "", e.status, e.contract_end_date || "", e.probation_end_date || "",
      e.termination_date || "", alert.primaryLabel, e.notes || "", (e.updated_at || "").slice(0, 10),
    ];
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([colabHeaders, ...colabData]), "Colaboradores");

  // Sheet 4: Emergência
  const emgHeaders = ["N.º de colaborador", "Nome do colaborador", "Contacto de emergência: nome", "Parentesco", "Telefone"];
  const emgData = params.employees
    .filter((e) => params.emergencyByEmp[e.id])
    .map((e) => {
      const r = params.emergencyByEmp[e.id];
      return [e.employee_code, e.full_name, r.contact_name, r.relationship || "", r.phone || ""];
    });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([emgHeaders, ...emgData]), "Emergência");

  // Sheet 5: Formação
  const eduHeaders = ["N.º de colaborador", "Nome do colaborador", "Nível académico", "Instituição de ensino", "Curso / Área", "Outras formações e certificados", "Línguas", "Experiência anterior"];
  const eduData = params.employees
    .filter((e) => params.educationByEmp[e.id])
    .map((e) => {
      const r = params.educationByEmp[e.id];
      return [e.employee_code, e.full_name, r.academic_level || "", r.institution || "", r.course_area || "", r.certificates || "", r.languages || "", r.previous_experience || ""];
    });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([eduHeaders, ...eduData]), "Formação");

  // Sheet 6: Documentos
  const yn = (b?: boolean) => (b ? "Sim" : "Não");
  const docHeaders = [
    "N.º de colaborador", "Nome do colaborador", "Cópia do BI", "Cópia do NUIT", "Currículo",
    "Certificados", "Fotografia tipo passe", "Contrato assinado", "Termo de confidencialidade",
    "Declaração de consentimento", "Em falta (auto)", "Link da pasta", "Data da última verificação",
  ];
  const docData = params.employees.map((e) => {
    const r = params.documentsByEmp[e.id];
    return [
      e.employee_code, e.full_name, yn(r?.has_bi), yn(r?.has_nuit), yn(r?.has_cv),
      yn(r?.has_certificates), yn(r?.has_photo), yn(r?.has_signed_contract), yn(r?.has_nda),
      yn(r?.has_consent), countMissingEmployeeDocuments(r), r?.folder_url || "", r?.last_verified_at || "",
    ];
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([docHeaders, ...docData]), "Documentos");

  // Sheet 7: Pagamentos (only included if caller has salary clearance!)
  if (params.includePaymentsSheet) {
    const payHeaders = [
      "N.º de colaborador", "Nome do colaborador", "Forma de pagamento", "Banco / Operadora",
      "N.º da conta / Número M-Pesa", "Salário base (MZN)", "Subsídios (MZN)", "Total mensal (MZN)",
    ];
    const payData = params.employees.map((e) => {
      const r = params.paymentsByEmp[e.id];
      const base = Number(r?.base_salary || 0);
      const allow = Number(r?.allowances || 0);
      return [
        e.employee_code, e.full_name, r?.payment_method || "Banco", r?.bank_or_operator || "",
        r?.account_number || "", base, allow, base + allow,
      ];
    });
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([payHeaders, ...payData]), "Pagamentos");
  }

  // Sheet 8: Dependentes
  const depHeaders = ["N.º de colaborador", "Nome do colaborador", "Nome do dependente", "Parentesco", "Data de nascimento"];
  const depData = params.dependents.map((d) => {
    const emp = empById.get(d.employee_id);
    return [emp?.employee_code || "", emp?.full_name || "", d.dependent_name, d.relationship || "", d.birth_date || ""];
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([depHeaders, ...depData]), "Dependentes");

  // Sheet 9: Histórico
  const histHeaders = ["Data da alteração", "N.º de colaborador", "Nome do colaborador", "Tipo de alteração", "Valor anterior", "Novo valor", "Registado por"];
  const histData = params.history.map((h) => {
    const emp = empById.get(h.employee_id);
    return [h.change_date, emp?.employee_code || "", emp?.full_name || "", h.change_type, h.previous_value || "", h.new_value || "", h.recorded_by || "RH"];
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([histHeaders, ...histData]), "Histórico");

  const outArray = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
  const blob = new Blob([outArray], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const slug = (params.companyName || "Empresa").replace(/[^\w-]+/g, "_");
  const dateIso = new Date().toISOString().slice(0, 10);
  await saveBlobDownload(
    blob,
    `Base_RH_${slug}_${dateIso}.xlsx`,
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  );
  return true;
}
