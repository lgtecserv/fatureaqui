import type {
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeePayment,
} from "@/types";

export interface HrComplianceAlert {
  employeeId: string;
  employeeCode: string;
  fullName: string;
  severity: "critical" | "warning" | "info";
  kind: "bi_expired" | "bi_expiring" | "contract_ended" | "contract_ending" | "probation_ending" | "missing_docs" | "birthday";
  label: string;
  daysDelta?: number;
}

export function computeAgeFromIso(birthDate?: string | null): number | null {
  if (!birthDate) return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(birthDate.trim());
  if (!parts) return null;
  const bYear = Number(parts[1]);
  const bMonth = Number(parts[2]) - 1;
  const bDay = Number(parts[3]);
  const now = new Date();
  let age = now.getFullYear() - bYear;
  if (
    now.getMonth() < bMonth ||
    (now.getMonth() === bMonth && now.getDate() < bDay)
  ) {
    age--;
  }
  return age >= 0 && age < 120 ? age : null;
}

export function daysDiffFromToday(isoDate?: string | null): number | null {
  if (!isoDate) return null;
  const parts = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!parts) return null;
  const now = new Date();
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const targetUtc = Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
  return Math.round((targetUtc - todayUtc) / 86400000);
}

export function countMissingEmployeeDocuments(doc?: HrEmployeeDocument | null): number {
  if (!doc) return 8;
  return [
    doc.has_bi,
    doc.has_nuit,
    doc.has_cv,
    doc.has_certificates,
    doc.has_photo,
    doc.has_signed_contract,
    doc.has_nda,
    doc.has_consent,
  ].filter((v) => !v).length;
}

export function computeEmployeeAlertSummary(
  emp: HrEmployee,
  doc?: HrEmployeeDocument | null,
): { primaryLabel: string; severity: "ok" | "info" | "warning" | "critical"; alerts: HrComplianceAlert[] } {
  const alerts: HrComplianceAlert[] = [];
  if (emp.status !== "Ativo") {
    return { primaryLabel: emp.status, severity: "ok", alerts };
  }

  const biDiff = daysDiffFromToday(emp.document_expiry);
  if (biDiff !== null) {
    if (biDiff < 0) {
      alerts.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        fullName: emp.full_name,
        severity: "critical",
        kind: "bi_expired",
        label: `BI expirado (${Math.abs(biDiff)}d)`,
        daysDelta: biDiff,
      });
    } else if (biDiff <= 60) {
      alerts.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        fullName: emp.full_name,
        severity: biDiff <= 15 ? "critical" : "warning",
        kind: "bi_expiring",
        label: biDiff === 0 ? "BI expira hoje" : `BI expira em ${biDiff}d`,
        daysDelta: biDiff,
      });
    }
  }

  const contractDiff = daysDiffFromToday(emp.contract_end_date);
  if (contractDiff !== null) {
    if (contractDiff < 0) {
      alerts.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        fullName: emp.full_name,
        severity: "critical",
        kind: "contract_ended",
        label: "Contrato terminado",
        daysDelta: contractDiff,
      });
    } else if (contractDiff <= 60) {
      alerts.push({
        employeeId: emp.id,
        employeeCode: emp.employee_code,
        fullName: emp.full_name,
        severity: contractDiff <= 15 ? "critical" : "warning",
        kind: "contract_ending",
        label: contractDiff === 0 ? "Contrato termina hoje" : `Contrato termina em ${contractDiff}d`,
        daysDelta: contractDiff,
      });
    }
  }

  const probDiff = daysDiffFromToday(emp.probation_end_date);
  if (probDiff !== null && probDiff >= 0 && probDiff <= 30) {
    alerts.push({
      employeeId: emp.id,
      employeeCode: emp.employee_code,
      fullName: emp.full_name,
      severity: "info",
      kind: "probation_ending",
      label: probDiff === 0 ? "Período experimental termina hoje" : `Experiência termina em ${probDiff}d`,
      daysDelta: probDiff,
    });
  }

  const missingCount = countMissingEmployeeDocuments(doc);
  if (missingCount > 0) {
    alerts.push({
      employeeId: emp.id,
      employeeCode: emp.employee_code,
      fullName: emp.full_name,
      severity: "info",
      kind: "missing_docs",
      label: `${missingCount} doc(s) em falta`,
    });
  }

  if (emp.birth_date) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(emp.birth_date);
    if (m) {
      const now = new Date();
      if (Number(m[2]) === now.getMonth() + 1 && Number(m[3]) === now.getDate()) {
        alerts.push({
          employeeId: emp.id,
          employeeCode: emp.employee_code,
          fullName: emp.full_name,
          severity: "info",
          kind: "birthday",
          label: "Aniversário hoje!",
        });
      }
    }
  }

  const top = alerts.find((a) => a.severity === "critical")
    || alerts.find((a) => a.severity === "warning")
    || alerts.find((a) => a.kind !== "missing_docs")
    || alerts[0];

  const severity = alerts.some((a) => a.severity === "critical")
    ? "critical"
    : alerts.some((a) => a.severity === "warning")
      ? "warning"
      : alerts.length > 0
        ? "info"
        : "ok";

  return {
    primaryLabel: top ? top.label : "OK",
    severity,
    alerts,
  };
}

/**
 * Computes Mozambique monthly IRPS estimate + INSS (3% employee / 4% employer)
 * neatly while letting HR override IRPS per item when needed.
 */
export function computeMozPayrollBreakdown(
  payment: Pick<HrEmployeePayment, "base_salary" | "allowances" | "inss_employee_pct" | "inss_employer_pct" | "irps_monthly">,
  overtimeBonus = 0,
  deductions = 0,
) {
  const base = Math.max(0, Number(payment.base_salary) || 0);
  const allowances = Math.max(0, Number(payment.allowances) || 0);
  const gross = Math.max(0, base + allowances + overtimeBonus - deductions);
  const inssEmpPct = Number(payment.inss_employee_pct ?? 3) / 100;
  const inssErPct = Number(payment.inss_employer_pct ?? 4) / 100;
  const inssEmployee = Math.round(gross * inssEmpPct * 100) / 100;
  const inssEmployer = Math.round(gross * inssErPct * 100) / 100;

  let irps = Number(payment.irps_monthly || 0);
  if (irps <= 0) {
    // Standard Mozambique IRPS monthly reference bracket approximation for taxable income > 20,250 MZN
    const taxable = Math.max(0, gross - inssEmployee);
    if (taxable > 144750) irps = (taxable - 144750) * 0.32 + 25800;
    else if (taxable > 60750) irps = (taxable - 60750) * 0.25 + 4800;
    else if (taxable > 32750) irps = (taxable - 32750) * 0.2 + 1250;
    else if (taxable > 20250) irps = (taxable - 20250) * 0.1;
    else irps = 0;
    irps = Math.round(irps * 100) / 100;
  }

  const net = Math.max(0, Math.round((gross - inssEmployee - irps) * 100) / 100);
  return {
    base,
    allowances,
    gross,
    inssEmployee,
    inssEmployer,
    irps,
    net,
  };
}
