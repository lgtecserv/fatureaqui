import { useState, useMemo } from "react";
import { toast } from "sonner";
import {
  CalendarClock,
  CheckCircle2,
  Download,
  Loader2,
  Play,
  Receipt,
  Wallet,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { MT } from "@/lib/format";
import { computeMozPayrollBreakdown } from "@/lib/hr-analytics";
import { exportEmployeePayslipPdf } from "@/lib/hr-payslip-pdf";
import type {
  Company,
  HrEmployee,
  HrEmployeePayment,
  HrPayrollItem,
  HrPayrollRun,
} from "@/types";

const PT_MONTHS = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export function HrPayrollPanel({
  company,
  userId,
  employees,
  paymentsByEmp,
  payrollRuns,
  payrollItems,
  onChanged,
}: {
  company: Company;
  userId: string;
  employees: HrEmployee[];
  paymentsByEmp: Record<string, HrEmployeePayment>;
  payrollRuns: HrPayrollRun[];
  payrollItems: HrPayrollItem[];
  onChanged: () => void;
}) {
  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [processing, setProcessing] = useState(false);
  const [scheduling, setScheduling] = useState(false);

  const selectedRun = useMemo(
    () => payrollRuns.find((r) => r.period_month === month && r.period_year === year) || null,
    [payrollRuns, month, year],
  );

  const selectedItems = useMemo(
    () => (selectedRun ? payrollItems.filter((i) => i.payroll_run_id === selectedRun.id) : []),
    [payrollItems, selectedRun],
  );

  const activeEmployees = useMemo(
    () => employees.filter((e) => e.status === "Ativo"),
    [employees],
  );

  const empMap = useMemo(() => new Map(employees.map((e) => [e.id, e])), [employees]);

  const handleGenerateRun = async () => {
    if (activeEmployees.length === 0) {
      toast.error("Não existem colaboradores ativos para processar a folha.");
      return;
    }
    setProcessing(true);
    try {
      const itemsToInsert = activeEmployees.map((emp) => {
        const pay = paymentsByEmp[emp.id] || {
          base_salary: 0,
          allowances: 0,
          inss_employee_pct: 3,
          inss_employer_pct: 4,
          irps_monthly: 0,
          payment_method: "Banco",
          account_number: "",
        };
        const breakdown = computeMozPayrollBreakdown(pay, 0, 0);
        return {
          company_id: company.id,
          employee_id: emp.id,
          employee_code: emp.employee_code,
          employee_name: emp.full_name,
          base_salary: breakdown.base,
          allowances: breakdown.allowances,
          overtime_bonus: 0,
          deductions: 0,
          gross_salary: breakdown.gross,
          inss_employee: breakdown.inssEmployee,
          inss_employer: breakdown.inssEmployer,
          irps_amount: breakdown.irps,
          net_salary: breakdown.net,
          payment_method: pay.payment_method || "Banco",
          account_number: pay.account_number || null,
          is_paid: false,
        };
      });

      const totalGross = itemsToInsert.reduce((s, x) => s + x.gross_salary, 0);
      const totalInssEmp = itemsToInsert.reduce((s, x) => s + x.inss_employee, 0);
      const totalInssEr = itemsToInsert.reduce((s, x) => s + x.inss_employer, 0);
      const totalIrps = itemsToInsert.reduce((s, x) => s + x.irps_amount, 0);
      const totalNet = itemsToInsert.reduce((s, x) => s + x.net_salary, 0);

      const { data: run, error: runErr } = await supabase
        .from("hr_payroll_runs")
        .upsert(
          {
            company_id: company.id,
            period_month: month,
            period_year: year,
            title: `Folha Salarial · ${PT_MONTHS[month - 1]} ${year}`,
            status: "processado",
            total_gross: totalGross,
            total_inss_employee: totalInssEmp,
            total_inss_employer: totalInssEr,
            total_irps: totalIrps,
            total_net: totalNet,
            created_by: userId,
          },
          { onConflict: "company_id,period_year,period_month" },
        )
        .select("*")
        .single();
      if (runErr || !run) throw runErr || new Error("Erro ao criar processamento salarial.");

      await supabase.from("hr_payroll_items").delete().eq("payroll_run_id", run.id);
      const { error: itemsErr } = await supabase
        .from("hr_payroll_items")
        .insert(itemsToInsert.map((i) => ({ ...i, payroll_run_id: run.id })));
      if (itemsErr) throw itemsErr;

      toast.success(
        `Folha de ${PT_MONTHS[month - 1]} ${year} processada (${itemsToInsert.length} colaboradores)!`,
      );
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao processar folha.");
    } finally {
      setProcessing(false);
    }
  };

  const handleSchedulePayrollPayment = async () => {
    if (!selectedRun) return;
    setScheduling(true);
    try {
      const dueIso = `${selectedRun.period_year}-${String(selectedRun.period_month).padStart(2, "0")}-28`;
      const { data: sched, error: sErr } = await supabase
        .from("payment_schedules")
        .insert({
          company_id: company.id,
          user_id: userId,
          direction: "payable",
          counterparty_name: `Equipa ${company.name} (${selectedItems.length} colab.)`,
          title: `Salários · ${PT_MONTHS[selectedRun.period_month - 1]} ${selectedRun.period_year}`,
          category: "salarios",
          amount: Math.max(1, selectedRun.total_net),
          due_date: dueIso,
          payment_method: "transferencia",
          notes: `Bruto: ${MT(selectedRun.total_gross)} · INSS (3%+4%): ${MT(
            selectedRun.total_inss_employee + selectedRun.total_inss_employer,
          )} · IRPS: ${MT(selectedRun.total_irps)}`,
          remind_days_before: [2, 1, 0],
          remind_on_overdue: true,
        })
        .select("id")
        .single();
      if (sErr) throw sErr;

      await supabase
        .from("hr_payroll_runs")
        .update({ payment_schedule_id: sched.id })
        .eq("id", selectedRun.id);

      toast.success("Folha salarial agendada em Pagamentos & Agenda com lembretes automáticos!");
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao agendar pagamento.");
    } finally {
      setScheduling(false);
    }
  };

  const handleMarkPaid = async () => {
    if (!selectedRun) return;
    await supabase
      .from("hr_payroll_runs")
      .update({ status: "pago", paid_at: new Date().toISOString() })
      .eq("id", selectedRun.id);
    await supabase
      .from("hr_payroll_items")
      .update({ is_paid: true })
      .eq("payroll_run_id", selectedRun.id);
    toast.success("Folha marcada como paga!");
    onChanged();
  };

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-soft flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="text-base font-bold text-foreground flex items-center gap-2">
            <Wallet className="h-5 w-5 text-primary" /> Processamento Salarial Mensal (INSS + IRPS)
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cálculo automático de salário líquido, INSS (3% colaborador / 4% patronal), estimativa IRPS, recibos individuais em PDF e agendamento financeiro.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={month}
            onChange={(e) => setMonth(Number(e.target.value))}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm font-semibold"
          >
            {PT_MONTHS.map((m, idx) => (
              <option key={m} value={idx + 1}>
                {m}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={2020}
            max={2040}
            value={year}
            onChange={(e) => setYear(Number(e.target.value) || now.getFullYear())}
            className="h-10 w-24 rounded-xl border border-border bg-background px-3 text-sm font-semibold"
          />
          <button
            type="button"
            disabled={processing}
            onClick={handleGenerateRun}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
          >
            {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
            {selectedRun ? "Recalcular Folha" : "Processar Mês"}
          </button>
        </div>
      </div>

      {!selectedRun ? (
        <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center space-y-2">
          <Receipt className="mx-auto h-10 w-10 text-muted-foreground/50" />
          <p className="text-sm font-semibold text-foreground">
            Folha de {PT_MONTHS[month - 1]} {year} ainda não processada
          </p>
          <p className="text-xs text-muted-foreground">
            Clique em <strong>Processar Mês</strong> para gerar automaticamente todos os vencimentos dos {activeEmployees.length} colaboradores ativos.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
              <div className="text-[11px] font-bold uppercase text-muted-foreground">Total Bruto</div>
              <div className="mt-1 text-lg font-extrabold text-foreground">{MT(selectedRun.total_gross)}</div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
              <div className="text-[11px] font-bold uppercase text-muted-foreground">INSS (3% Colab.)</div>
              <div className="mt-1 text-lg font-extrabold text-foreground">{MT(selectedRun.total_inss_employee)}</div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
              <div className="text-[11px] font-bold uppercase text-muted-foreground">INSS (4% Empresa)</div>
              <div className="mt-1 text-lg font-extrabold text-foreground">{MT(selectedRun.total_inss_employer)}</div>
            </div>
            <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
              <div className="text-[11px] font-bold uppercase text-muted-foreground">IRPS Retido</div>
              <div className="mt-1 text-lg font-extrabold text-foreground">{MT(selectedRun.total_irps)}</div>
            </div>
            <div className="rounded-2xl border-2 border-primary/35 bg-primary-soft/25 p-4 shadow-soft col-span-2 lg:col-span-1">
              <div className="text-[11px] font-bold uppercase text-primary">Total Líquido a Pagar</div>
              <div className="mt-1 text-lg font-black text-primary">{MT(selectedRun.total_net)}</div>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5 bg-muted/20">
              <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Recibos Individuais ({selectedItems.length}) · Estado:{" "}
                <strong className="text-primary">{selectedRun.status.toUpperCase()}</strong>
              </span>
              <div className="flex flex-wrap gap-2">
                {!selectedRun.payment_schedule_id && (
                  <button
                    type="button"
                    disabled={scheduling}
                    onClick={handleSchedulePayrollPayment}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full border border-primary/35 bg-primary-soft/30 px-3.5 text-xs font-bold text-primary hover:bg-primary hover:text-primary-foreground transition"
                  >
                    {scheduling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />}
                    Agendar em Pagamentos
                  </button>
                )}
                {selectedRun.status !== "pago" && (
                  <button
                    type="button"
                    onClick={handleMarkPaid}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700 transition"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> Marcar Como Paga
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-left uppercase text-[10px] text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3">Colaborador</th>
                    <th className="px-4 py-3 text-right">Base + Sub.</th>
                    <th className="px-4 py-3 text-right">INSS (3%)</th>
                    <th className="px-4 py-3 text-right">IRPS</th>
                    <th className="px-4 py-3 text-right">Líquido</th>
                    <th className="px-4 py-3">Via</th>
                    <th className="px-4 py-3 text-right">Recibo PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {selectedItems.map((it) => (
                    <tr key={it.id} className="hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="font-bold text-foreground">{it.employee_name}</div>
                        <div className="font-mono text-[11px] text-muted-foreground">{it.employee_code}</div>
                      </td>
                      <td className="px-4 py-3 text-right tabular">{MT(it.gross_salary)}</td>
                      <td className="px-4 py-3 text-right tabular text-muted-foreground">{MT(it.inss_employee)}</td>
                      <td className="px-4 py-3 text-right tabular text-muted-foreground">{MT(it.irps_amount)}</td>
                      <td className="px-4 py-3 text-right tabular font-bold text-primary">{MT(it.net_salary)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{it.payment_method || "Banco"}</td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await exportEmployeePayslipPdf({
                              company,
                              employee: empMap.get(it.employee_id) || null,
                              run: selectedRun,
                              item: it,
                            });
                            toast.success(`Recibo de ${it.employee_name} preparado!`);
                          }}
                          className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-3 font-semibold hover:border-primary/40"
                        >
                          <Download className="h-3.5 w-3.5 text-primary" /> PDF
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
