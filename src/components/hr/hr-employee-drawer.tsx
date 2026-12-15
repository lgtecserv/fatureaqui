import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import {
  BookOpen,
  Briefcase,
  CheckSquare,
  FileSignature,
  History,
  Loader2,
  PhoneCall,
  Plus,
  Save,
  Trash2,
  User,
  Users,
  Wallet,
  X,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { pushCompanyHrToGoogleSheets } from "@/lib/hr-sheets-sync";
import { MT } from "@/lib/format";
import { computeAgeFromIso, computeEmployeeAlertSummary } from "@/lib/hr-analytics";
import type {
  HrChangeHistory,
  HrDependent,
  HrEducationRecord,
  HrEmergencyContact,
  HrEmployee,
  HrEmployeeDocument,
  HrEmployeePayment,
  HrEmployeeStatus,
} from "@/types";

const MZ_PROVINCES = [
  "Maputo Cidade",
  "Maputo Província",
  "Gaza",
  "Inhambane",
  "Sofala",
  "Manica",
  "Tete",
  "Zambézia",
  "Nampula",
  "Cabo Delgado",
  "Niassa",
];

const CONTRACT_TYPES = ["Efetivo", "Prazo certo", "Estágio", "Prestação de serviços"];
const DEPARTMENTS = [
  "Administração",
  "Recursos Humanos",
  "Financeiro",
  "Comercial / Vendas",
  "Assistência Técnica",
  "Operações",
  "TI / Informática",
  "Logística",
];

type DrawerTab = "profile" | "emergency" | "education" | "documents" | "payments" | "history";

export function HrEmployeeDrawer({
  isOpen,
  onClose,
  companyId,
  nextSuggestedCode,
  employee,
  emergency,
  education,
  docRecord,
  payment,
  dependents,
  history,
  canViewSalaries,
  recorderLabel,
  onSaved,
}: {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  nextSuggestedCode: string;
  employee: HrEmployee | null;
  emergency: HrEmergencyContact | null;
  education: HrEducationRecord | null;
  docRecord: HrEmployeeDocument | null;
  payment: HrEmployeePayment | null;
  dependents: HrDependent[];
  history: HrChangeHistory[];
  canViewSalaries: boolean;
  recorderLabel: string;
  onSaved: () => void;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<DrawerTab>("profile");
  const [saving, setSaving] = useState(false);

  // Master employee fields
  const [employeeCode, setEmployeeCode] = useState("");
  const [fullName, setFullName] = useState("");
  const [preferredName, setPreferredName] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [gender, setGender] = useState("Masculino");
  const [nationality, setNationality] = useState("Moçambicana");
  const [maritalStatus, setMaritalStatus] = useState("Solteiro(a)");
  const [docNumber, setDocNumber] = useState("");
  const [docExpiry, setDocExpiry] = useState("");
  const [nuit, setNuit] = useState("");
  const [inssNumber, setInssNumber] = useState("");
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [email, setEmail] = useState("");
  const [province, setProvince] = useState("Maputo Cidade");
  const [city, setCity] = useState("");
  const [address, setAddress] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [department, setDepartment] = useState("");
  const [directManager, setDirectManager] = useState("");
  const [hireDate, setHireDate] = useState("");
  const [contractType, setContractType] = useState("Efetivo");
  const [workLocation, setWorkLocation] = useState("");
  const [workSchedule, setWorkSchedule] = useState("08:00–17:00");
  const [status, setStatus] = useState<HrEmployeeStatus>("Ativo");
  const [contractEndDate, setContractEndDate] = useState("");
  const [probationEndDate, setProbationEndDate] = useState("");
  const [terminationDate, setTerminationDate] = useState("");
  const [notes, setNotes] = useState("");

  // Emergency + Dependents
  const [emgName, setEmgName] = useState("");
  const [emgRelation, setEmgRelation] = useState("");
  const [emgPhone, setEmgPhone] = useState("");
  const [depRows, setDepRows] = useState<
    Array<{ dependent_name: string; relationship: string; birth_date: string }>
  >([]);

  // Education
  const [academicLevel, setAcademicLevel] = useState("");
  const [institution, setInstitution] = useState("");
  const [courseArea, setCourseArea] = useState("");
  const [certificates, setCertificates] = useState("");
  const [languages, setLanguages] = useState("");
  const [prevExp, setPrevExp] = useState("");

  // Documents Checklist
  const [hasBi, setHasBi] = useState(false);
  const [hasNuit, setHasNuit] = useState(false);
  const [hasCv, setHasCv] = useState(false);
  const [hasCerts, setHasCerts] = useState(false);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [hasContract, setHasContract] = useState(false);
  const [hasNda, setHasNda] = useState(false);
  const [hasConsent, setHasConsent] = useState(false);
  const [folderUrl, setFolderUrl] = useState("");
  const [lastVerifiedAt, setLastVerifiedAt] = useState("");

  // Payments (restricted)
  const [payMethod, setPayMethod] = useState("Banco");
  const [bankOperator, setBankOperator] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [baseSalary, setBaseSalary] = useState("0");
  const [allowances, setAllowances] = useState("0");
  const [inssEmpPct, setInssEmpPct] = useState("3");
  const [inssErPct, setInssErPct] = useState("4");
  const [irpsMonthly, setIrpsMonthly] = useState("0");

  useEffect(() => {
    if (!isOpen) return;
    setTab("profile");
    setEmployeeCode(employee?.employee_code || nextSuggestedCode);
    setFullName(employee?.full_name || "");
    setPreferredName(employee?.preferred_name || "");
    setBirthDate(employee?.birth_date || "");
    setGender(employee?.gender || "Masculino");
    setNationality(employee?.nationality || "Moçambicana");
    setMaritalStatus(employee?.marital_status || "Solteiro(a)");
    setDocNumber(employee?.document_number || "");
    setDocExpiry(employee?.document_expiry || "");
    setNuit(employee?.nuit || "");
    setInssNumber(employee?.inss_number || "");
    setPhone(employee?.phone || "");
    setWhatsapp(employee?.whatsapp || "");
    setEmail(employee?.email || "");
    setProvince(employee?.province || "Maputo Cidade");
    setCity(employee?.city || "");
    setAddress(employee?.address || "");
    setJobTitle(employee?.job_title || "");
    setDepartment(employee?.department || "");
    setDirectManager(employee?.direct_manager || "");
    setHireDate(employee?.hire_date || "");
    setContractType(employee?.contract_type || "Efetivo");
    setWorkLocation(employee?.work_location || "");
    setWorkSchedule(employee?.work_schedule || "08:00–17:00");
    setStatus(employee?.status || "Ativo");
    setContractEndDate(employee?.contract_end_date || "");
    setProbationEndDate(employee?.probation_end_date || "");
    setTerminationDate(employee?.termination_date || "");
    setNotes(employee?.notes || "");

    setEmgName(emergency?.contact_name || "");
    setEmgRelation(emergency?.relationship || "");
    setEmgPhone(emergency?.phone || "");
    setDepRows(
      dependents.map((d) => ({
        dependent_name: d.dependent_name,
        relationship: d.relationship || "",
        birth_date: d.birth_date || "",
      })),
    );

    setAcademicLevel(education?.academic_level || "");
    setInstitution(education?.institution || "");
    setCourseArea(education?.course_area || "");
    setCertificates(education?.certificates || "");
    setLanguages(education?.languages || "");
    setPrevExp(education?.previous_experience || "");

    setHasBi(Boolean(docRecord?.has_bi));
    setHasNuit(Boolean(docRecord?.has_nuit));
    setHasCv(Boolean(docRecord?.has_cv));
    setHasCerts(Boolean(docRecord?.has_certificates));
    setHasPhoto(Boolean(docRecord?.has_photo));
    setHasContract(Boolean(docRecord?.has_signed_contract));
    setHasNda(Boolean(docRecord?.has_nda));
    setHasConsent(Boolean(docRecord?.has_consent));
    setFolderUrl(docRecord?.folder_url || "");
    setLastVerifiedAt(docRecord?.last_verified_at || "");

    setPayMethod(payment?.payment_method || "Banco");
    setBankOperator(payment?.bank_or_operator || "");
    setAccountNumber(payment?.account_number || "");
    setBaseSalary(String(payment?.base_salary ?? 0));
    setAllowances(String(payment?.allowances ?? 0));
    setInssEmpPct(String(payment?.inss_employee_pct ?? 3));
    setInssErPct(String(payment?.inss_employer_pct ?? 4));
    setIrpsMonthly(String(payment?.irps_monthly ?? 0));
  }, [isOpen, employee, emergency, education, docRecord, payment, dependents, nextSuggestedCode]);

  if (!isOpen) return null;

  const computedAge = computeAgeFromIso(birthDate);
  const totalComp = (Number(baseSalary) || 0) + (Number(allowances) || 0);
  const alertInfo = employee
    ? computeEmployeeAlertSummary(employee, docRecord)
    : null;

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!employeeCode.trim() || !fullName.trim()) {
      toast.error("Código do colaborador e Nome completo são obrigatórios.");
      setTab("profile");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        company_id: companyId,
        employee_code: employeeCode.trim(),
        full_name: fullName.trim(),
        preferred_name: preferredName.trim() || null,
        birth_date: birthDate || null,
        gender: gender || null,
        nationality: nationality.trim() || "Moçambicana",
        marital_status: maritalStatus || null,
        document_number: docNumber.trim() || null,
        document_expiry: docExpiry || null,
        nuit: nuit.trim() || null,
        inss_number: inssNumber.trim() || null,
        phone: phone.trim() || null,
        whatsapp: whatsapp.trim() || null,
        email: email.trim() || null,
        province: province || null,
        city: city.trim() || null,
        address: address.trim() || null,
        job_title: jobTitle.trim() || null,
        department: department.trim() || null,
        direct_manager: directManager.trim() || null,
        hire_date: hireDate || null,
        contract_type: contractType || "Efetivo",
        work_location: workLocation.trim() || null,
        work_schedule: workSchedule.trim() || null,
        status,
        contract_end_date: contractEndDate || null,
        probation_end_date: probationEndDate || null,
        termination_date: terminationDate || null,
        notes: notes.trim() || null,
      };

      const upsertRow: Record<string, unknown> = employee?.id
        ? { id: employee.id, ...payload }
        : payload;

      const { data: savedEmp, error: empErr } = await supabase
        .from("hr_employees")
        .upsert(upsertRow as never, {
          onConflict: "company_id,employee_code",
        })
        .select("*")
        .single();
      if (empErr || !savedEmp) throw empErr || new Error("Erro ao guardar colaborador.");

      const empId = savedEmp.id;

      // Save Emergency Contact
      if (emgName.trim()) {
        await supabase.from("hr_emergency_contacts").upsert(
          {
            company_id: companyId,
            employee_id: empId,
            contact_name: emgName.trim(),
            relationship: emgRelation.trim() || null,
            phone: emgPhone.trim() || null,
          },
          { onConflict: "employee_id" },
        );
      }

      // Replace Dependents
      await supabase.from("hr_dependents").delete().eq("employee_id", empId);
      const validDeps = depRows.filter((d) => d.dependent_name.trim().length > 0);
      if (validDeps.length > 0) {
        await supabase.from("hr_dependents").insert(
          validDeps.map((d) => ({
            company_id: companyId,
            employee_id: empId,
            dependent_name: d.dependent_name.trim(),
            relationship: d.relationship.trim() || null,
            birth_date: d.birth_date || null,
          })),
        );
      }

      // Save Education
      if (academicLevel || institution || courseArea || certificates || languages || prevExp) {
        await supabase.from("hr_education_records").upsert(
          {
            company_id: companyId,
            employee_id: empId,
            academic_level: academicLevel || null,
            institution: institution.trim() || null,
            course_area: courseArea.trim() || null,
            certificates: certificates.trim() || null,
            languages: languages.trim() || null,
            previous_experience: prevExp.trim() || null,
          },
          { onConflict: "employee_id" },
        );
      }

      // Save Documents Checklist
      await supabase.from("hr_employee_documents").upsert(
        {
          company_id: companyId,
          employee_id: empId,
          has_bi: hasBi,
          has_nuit: hasNuit,
          has_cv: hasCv,
          has_certificates: hasCerts,
          has_photo: hasPhoto,
          has_signed_contract: hasContract,
          has_nda: hasNda,
          has_consent: hasConsent,
          folder_url: folderUrl.trim() || null,
          last_verified_at: lastVerifiedAt || null,
        },
        { onConflict: "employee_id" },
      );

      // Save Restricted Payments + log salary changes
      const changeEntries: Array<Record<string, unknown>> = [];
      const todayIso = new Date().toISOString().slice(0, 10);
      if (employee) {
        if ((employee.job_title || "") !== jobTitle.trim()) {
          changeEntries.push({
            company_id: companyId,
            employee_id: empId,
            change_date: todayIso,
            change_type: "Cargo",
            previous_value: employee.job_title || "-",
            new_value: jobTitle.trim() || "-",
            recorded_by: recorderLabel,
          });
        }
        if ((employee.department || "") !== department.trim()) {
          changeEntries.push({
            company_id: companyId,
            employee_id: empId,
            change_date: todayIso,
            change_type: "Departamento",
            previous_value: employee.department || "-",
            new_value: department.trim() || "-",
            recorded_by: recorderLabel,
          });
        }
        if (employee.status !== status) {
          changeEntries.push({
            company_id: companyId,
            employee_id: empId,
            change_date: todayIso,
            change_type: "Estado",
            previous_value: employee.status,
            new_value: status,
            recorded_by: recorderLabel,
          });
        }
      }

      if (canViewSalaries) {
        const nextBase = Math.max(0, Number(baseSalary) || 0);
        const nextAllow = Math.max(0, Number(allowances) || 0);
        if (payment && Number(payment.base_salary) !== nextBase) {
          changeEntries.push({
            company_id: companyId,
            employee_id: empId,
            change_date: todayIso,
            change_type: "Salário",
            previous_value: MT(Number(payment.base_salary) || 0),
            new_value: MT(nextBase),
            recorded_by: recorderLabel,
          });
        }

        await supabase.from("hr_employee_payments").upsert(
          {
            company_id: companyId,
            employee_id: empId,
            payment_method: payMethod || "Banco",
            bank_or_operator: bankOperator.trim() || null,
            account_number: accountNumber.trim() || null,
            base_salary: nextBase,
            allowances: nextAllow,
            inss_employee_pct: Math.max(0, Number(inssEmpPct) || 3),
            inss_employer_pct: Math.max(0, Number(inssErPct) || 4),
            irps_monthly: Math.max(0, Number(irpsMonthly) || 0),
          },
          { onConflict: "employee_id" },
        );
      }

      if (changeEntries.length > 0) {
        await supabase.from("hr_change_history").insert(changeEntries);
      }

      // Push updates automatically to Google Sheets if connected
      void pushCompanyHrToGoogleSheets({
        companyId,
        canViewSalaries,
        silent: true,
      });

      toast.success("Ficha do colaborador guardada!");
      onSaved();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar colaborador.");
    } finally {
      setSaving(false);
    }
  };

  const tabs: Array<{ id: DrawerTab; label: string; icon: typeof User }> = [
    { id: "profile", label: "Colaborador", icon: User },
    { id: "emergency", label: "Emergência & Dependentes", icon: PhoneCall },
    { id: "education", label: "Formação", icon: BookOpen },
    { id: "documents", label: "Documentos", icon: CheckSquare },
    ...(canViewSalaries ? [{ id: "payments" as const, label: "Pagamentos", icon: Wallet }] : []),
    { id: "history", label: "Histórico", icon: History },
  ];

  const handleGenerateEmploymentContract = () => {
    const prefill = {
      type: contractType === "Prazo certo" ? "trabalho_prazo_certo" : "trabalho_indeterminado",
      title: `Contrato de Trabalho - ${fullName || employeeCode}`,
      counterpartyName: fullName,
      counterpartyNuit: nuit,
      counterpartyPhone: phone,
      counterpartyEmail: email,
      counterpartyAddress: address || city,
      prompt: `Redija um contrato de trabalho (${contractType}) segundo a Lei do Trabalho n.º 13/2023 de Moçambique para ${fullName} (BI: ${docNumber || "a preencher"}, NUIT: ${nuit || "a preencher"}), função de ${jobTitle || "Colaborador"} no departamento de ${department || "Geral"}, início em ${hireDate || "imediato"}, horário ${workSchedule}, remuneração base mensal de ${canViewSalaries ? MT(Number(baseSalary) || 0) : "a definir"}.`,
    };
    window.sessionStorage.setItem("fatureaqui_contract_prefill", JSON.stringify(prefill));
    onClose();
    navigate({ to: "/painel/contratos" });
    toast.info("Dados enviados para o Gerador de Contratos IA!");
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-black/55 p-2 sm:p-5 backdrop-blur-sm">
      <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4 sm:px-6 bg-muted/20">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-primary px-2.5 py-0.5 font-mono text-xs font-bold text-primary-foreground">
                {employeeCode || nextSuggestedCode}
              </span>
              <h2 className="truncate text-base sm:text-lg font-bold text-foreground">
                {fullName || "Novo Colaborador"}
              </h2>
              {alertInfo && alertInfo.primaryLabel !== "OK" && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                    alertInfo.severity === "critical"
                      ? "bg-destructive/15 text-destructive"
                      : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                  }`}
                >
                  {alertInfo.primaryLabel}
                </span>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              {jobTitle || "Função por definir"} · {department || "Sem departamento"}
              {computedAge !== null ? ` · ${computedAge} anos` : ""}
            </p>
          </div>

          <div className="flex items-center gap-2">
            {employee && (
              <button
                type="button"
                onClick={handleGenerateEmploymentContract}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-primary/35 bg-primary-soft/30 px-3 text-xs font-bold text-primary hover:bg-primary hover:text-primary-foreground transition"
              >
                <FileSignature className="h-3.5 w-3.5" /> Contrato IA
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Sub-Tabs */}
        <div className="flex overflow-x-auto gap-1.5 border-b border-border px-5 py-2.5 bg-background/60">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === t.id
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground"
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>

        {/* Form Body */}
        <form onSubmit={handleSaveAll} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
            {tab === "profile" && (
              <div className="space-y-5">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary mb-3 flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5" /> Identificação & Documentos Pessoais
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">N.º Colaborador *</label>
                      <input
                        required
                        value={employeeCode}
                        onChange={(e) => setEmployeeCode(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-mono font-bold"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-semibold">Nome Completo *</label>
                      <input
                        required
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Nome Preferido</label>
                      <input
                        value={preferredName}
                        onChange={(e) => setPreferredName(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">
                        Nascimento {computedAge !== null ? `(${computedAge} anos)` : ""}
                      </label>
                      <input
                        type="date"
                        value={birthDate}
                        onChange={(e) => setBirthDate(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Sexo</label>
                      <select
                        value={gender}
                        onChange={(e) => setGender(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      >
                        <option value="Masculino">Masculino</option>
                        <option value="Feminino">Feminino</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Nacionalidade</label>
                      <input
                        value={nationality}
                        onChange={(e) => setNationality(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Estado Civil</label>
                      <select
                        value={maritalStatus}
                        onChange={(e) => setMaritalStatus(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      >
                        <option value="Solteiro(a)">Solteiro(a)</option>
                        <option value="Casado(a)">Casado(a)</option>
                        <option value="União de facto">União de facto</option>
                        <option value="Divorciado(a)">Divorciado(a)</option>
                        <option value="Viúvo(a)">Viúvo(a)</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">N.º BI / Passaporte</label>
                      <input
                        value={docNumber}
                        onChange={(e) => setDocNumber(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Validade do BI</label>
                      <input
                        type="date"
                        value={docExpiry}
                        onChange={(e) => setDocExpiry(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">NUIT</label>
                      <input
                        value={nuit}
                        onChange={(e) => setNuit(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">N.º INSS</label>
                      <input
                        value={inssNumber}
                        onChange={(e) => setInssNumber(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary mb-3">
                    Contactos & Endereço
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Telefone</label>
                      <input
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">WhatsApp</label>
                      <input
                        value={whatsapp}
                        onChange={(e) => setWhatsapp(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">E-mail</label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Província</label>
                      <select
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      >
                        {MZ_PROVINCES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Cidade / Distrito</label>
                      <input
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Bairro / Endereço</label>
                      <input
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-border pt-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary mb-3 flex items-center gap-1.5">
                    <Briefcase className="h-3.5 w-3.5" /> Contrato & Situação Laboral
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Cargo / Função</label>
                      <input
                        value={jobTitle}
                        onChange={(e) => setJobTitle(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Departamento</label>
                      <input
                        list="hr-departments-list"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                      <datalist id="hr-departments-list">
                        {DEPARTMENTS.map((d) => (
                          <option key={d} value={d} />
                        ))}
                      </datalist>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Chefia Direta</label>
                      <input
                        value={directManager}
                        onChange={(e) => setDirectManager(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Estado</label>
                      <select
                        value={status}
                        onChange={(e) => setStatus(e.target.value as HrEmployeeStatus)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-semibold"
                      >
                        <option value="Ativo">Ativo</option>
                        <option value="Suspenso">Suspenso</option>
                        <option value="Desligado">Desligado</option>
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Data de Admissão</label>
                      <input
                        type="date"
                        value={hireDate}
                        onChange={(e) => setHireDate(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Tipo de Contrato</label>
                      <select
                        value={contractType}
                        onChange={(e) => setContractType(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      >
                        {CONTRACT_TYPES.map((ct) => (
                          <option key={ct} value={ct}>
                            {ct}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Local de Trabalho</label>
                      <input
                        value={workLocation}
                        onChange={(e) => setWorkLocation(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Horário</label>
                      <input
                        value={workSchedule}
                        onChange={(e) => setWorkSchedule(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Fim do Contrato</label>
                      <input
                        type="date"
                        value={contractEndDate}
                        onChange={(e) => setContractEndDate(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Fim Período Experimental</label>
                      <input
                        type="date"
                        value={probationEndDate}
                        onChange={(e) => setProbationEndDate(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Data de Saída</label>
                      <input
                        type="date"
                        value={terminationDate}
                        onChange={(e) => setTerminationDate(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div className="sm:col-span-2 lg:col-span-4">
                      <label className="mb-1 block text-xs font-semibold">Observações</label>
                      <textarea
                        rows={2}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {tab === "emergency" && (
              <div className="space-y-6">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-primary mb-3 flex items-center gap-1.5">
                    <PhoneCall className="h-3.5 w-3.5" /> Contacto de Emergência
                  </h3>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Nome do Contacto</label>
                      <input
                        value={emgName}
                        onChange={(e) => setEmgName(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Parentesco</label>
                      <input
                        value={emgRelation}
                        onChange={(e) => setEmgRelation(e.target.value)}
                        placeholder="Ex: Cônjuge, Irmão(ã), Mãe"
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold">Telefone de Emergência</label>
                      <input
                        value={emgPhone}
                        onChange={(e) => setEmgPhone(e.target.value)}
                        className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                      />
                    </div>
                  </div>
                </div>

                <div className="border-t border-border pt-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-primary flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" /> Dependentes ({depRows.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() =>
                        setDepRows((prev) => [
                          ...prev,
                          { dependent_name: "", relationship: "Filho(a)", birth_date: "" },
                        ])
                      }
                      className="inline-flex h-8 items-center gap-1 rounded-full bg-primary-soft px-3 text-xs font-bold text-primary"
                    >
                      <Plus className="h-3.5 w-3.5" /> Adicionar Dependente
                    </button>
                  </div>

                  {depRows.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhum dependente registado.</p>
                  ) : (
                    <div className="space-y-2">
                      {depRows.map((d, idx) => (
                        <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-4 items-center rounded-xl border border-border p-3">
                          <input
                            placeholder="Nome completo do dependente"
                            value={d.dependent_name}
                            onChange={(e) => {
                              const next = [...depRows];
                              next[idx].dependent_name = e.target.value;
                              setDepRows(next);
                            }}
                            className="h-9 sm:col-span-2 rounded-lg border border-border bg-background px-3 text-xs"
                          />
                          <input
                            placeholder="Parentesco"
                            value={d.relationship}
                            onChange={(e) => {
                              const next = [...depRows];
                              next[idx].relationship = e.target.value;
                              setDepRows(next);
                            }}
                            className="h-9 rounded-lg border border-border bg-background px-3 text-xs"
                          />
                          <div className="flex items-center gap-2">
                            <input
                              type="date"
                              value={d.birth_date}
                              onChange={(e) => {
                                const next = [...depRows];
                                next[idx].birth_date = e.target.value;
                                setDepRows(next);
                              }}
                              className="h-9 flex-1 rounded-lg border border-border bg-background px-2 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() => setDepRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-2 text-destructive hover:bg-destructive/10 rounded-lg"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === "education" && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold">Nível Académico</label>
                  <select
                    value={academicLevel}
                    onChange={(e) => setAcademicLevel(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  >
                    <option value="">Selecionar...</option>
                    <option value="Ensino Primário">Ensino Primário</option>
                    <option value="Ensino Secundário (1.º ciclo)">Ensino Secundário (1.º ciclo)</option>
                    <option value="Ensino Secundário (2.º ciclo)">Ensino Secundário (2.º ciclo)</option>
                    <option value="Técnico Médio">Técnico Médio</option>
                    <option value="Licenciatura">Licenciatura</option>
                    <option value="Mestrado">Mestrado</option>
                    <option value="Doutoramento">Doutoramento</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Instituição de Ensino</label>
                  <input
                    value={institution}
                    onChange={(e) => setInstitution(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Curso / Área</label>
                  <input
                    value={courseArea}
                    onChange={(e) => setCourseArea(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold">Línguas</label>
                  <input
                    value={languages}
                    onChange={(e) => setLanguages(e.target.value)}
                    placeholder="Ex: Português, Inglês, Changana"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold">Outras Formações e Certificados</label>
                  <textarea
                    rows={2}
                    value={certificates}
                    onChange={(e) => setCertificates(e.target.value)}
                    className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-semibold">Experiência Anterior</label>
                  <textarea
                    rows={3}
                    value={prevExp}
                    onChange={(e) => setPrevExp(e.target.value)}
                    placeholder="Ex: Empresa X, Técnico, 2020–2024"
                    className="w-full rounded-xl border border-border bg-background p-3 text-sm"
                  />
                </div>
              </div>
            )}

            {tab === "documents" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    { label: "Cópia do BI", val: hasBi, set: setHasBi },
                    { label: "Cópia do NUIT", val: hasNuit, set: setHasNuit },
                    { label: "Currículo (CV)", val: hasCv, set: setHasCv },
                    { label: "Certificados", val: hasCerts, set: setHasCerts },
                    { label: "Fotografia tipo passe", val: hasPhoto, set: setHasPhoto },
                    { label: "Contrato assinado", val: hasContract, set: setHasContract },
                    { label: "Termo confidencialidade", val: hasNda, set: setHasNda },
                    { label: "Declaração consentimento", val: hasConsent, set: setHasConsent },
                  ].map((docItem) => (
                    <label
                      key={docItem.label}
                      className={`flex items-center justify-between rounded-xl border p-3 text-xs font-semibold cursor-pointer transition ${
                        docItem.val
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                          : "border-border bg-background text-muted-foreground"
                      }`}
                    >
                      <span>{docItem.label}</span>
                      <input
                        type="checkbox"
                        checked={docItem.val}
                        onChange={(e) => docItem.set(e.target.checked)}
                        className="h-4 w-4 accent-primary"
                      />
                    </label>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">
                      Link da Pasta Digitalizada (Drive / Storage)
                    </label>
                    <input
                      type="url"
                      value={folderUrl}
                      onChange={(e) => setFolderUrl(e.target.value)}
                      placeholder="https://drive.google.com/..."
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Data da Última Verificação</label>
                    <input
                      type="date"
                      value={lastVerifiedAt}
                      onChange={(e) => setLastVerifiedAt(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                </div>
              </div>
            )}

            {tab === "payments" && canViewSalaries && (
              <div className="space-y-4">
                <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                  Aba Restrita do RH · Total Mensal Bruto (Base + Subsídios):{" "}
                  <strong className="text-sm">{MT(totalComp)}</strong>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Forma de Pagamento</label>
                    <select
                      value={payMethod}
                      onChange={(e) => setPayMethod(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    >
                      <option value="Banco">Banco</option>
                      <option value="M-Pesa">M-Pesa</option>
                      <option value="e-Mola">e-Mola</option>
                      <option value="Numerário">Numerário</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Banco / Operadora</label>
                    <input
                      value={bankOperator}
                      onChange={(e) => setBankOperator(e.target.value)}
                      placeholder="Ex: Millennium BIM / Vodacom M-Pesa"
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">N.º Conta / NIB / Telefone</label>
                    <input
                      value={accountNumber}
                      onChange={(e) => setAccountNumber(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Salário Base (MZN)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={baseSalary}
                      onChange={(e) => setBaseSalary(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">Subsídios (MZN)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={allowances}
                      onChange={(e) => setAllowances(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">IRPS Mensal Fixo (0 = auto MZ)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={irpsMonthly}
                      onChange={(e) => setIrpsMonthly(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">INSS Trabalhador (%)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={inssEmpPct}
                      onChange={(e) => setInssEmpPct(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold">INSS Patronal (%)</label>
                    <input
                      type="number"
                      min="0"
                      step="0.5"
                      value={inssErPct}
                      onChange={(e) => setInssErPct(e.target.value)}
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
                    />
                  </div>
                </div>
              </div>
            )}

            {tab === "history" && (
              <div className="space-y-2">
                {history.length === 0 ? (
                  <p className="text-xs text-muted-foreground py-4">
                    Nenhuma alteração registada para este colaborador. Alterações de cargo, departamento, estado ou salário ficam gravadas automaticamente aqui.
                  </p>
                ) : (
                  <div className="divide-y divide-border rounded-xl border border-border">
                    {history.map((h) => (
                      <div key={h.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                        <div>
                          <span className="font-bold text-foreground">{h.change_type}</span>
                          <span className="text-muted-foreground ml-2">
                            {h.previous_value || "-"} →{" "}
                            <strong className="text-primary">{h.new_value || "-"}</strong>
                          </span>
                        </div>
                        <div className="text-muted-foreground">
                          {h.change_date} · {h.recorded_by || "RH"}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-border px-5 py-4 sm:px-6 bg-muted/20">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-full border border-border px-5 text-xs font-semibold hover:bg-muted"
            >
              Fechar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-6 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Guardar Ficha Completa
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
