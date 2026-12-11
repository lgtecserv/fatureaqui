import { useState } from "react";
import { toast } from "sonner";
import { CalendarDays, CheckCircle2, Loader2, Plus, Trash2, XCircle } from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { HrEmployee, HrLeave, HrLeaveStatus, HrLeaveType } from "@/types";

const LEAVE_LABELS: Record<HrLeaveType, string> = {
  ferias: "Férias Anuais",
  doenca: "Baixa Médica / Doença",
  maternidade: "Licença Maternidade",
  paternidade: "Licença Paternidade",
  justificada: "Falta Justificada",
  injustificada: "Falta Injustificada",
  dispensa: "Dispensa Autorizada",
};

export function HrLeavesPanel({
  companyId,
  employees,
  leaves,
  onChanged,
}: {
  companyId: string;
  employees: HrEmployee[];
  leaves: HrLeave[];
  onChanged: () => void;
}) {
  const [empId, setEmpId] = useState(employees[0]?.id || "");
  const [leaveType, setLeaveType] = useState<HrLeaveType>("ferias");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);

  const empMap = new Map(employees.map((e) => [e.id, e]));

  const calcDays = (s: string, e: string) => {
    const d1 = new Date(s);
    const d2 = new Date(e);
    if (Number.isNaN(d1.getTime()) || Number.isNaN(d2.getTime())) return 1;
    return Math.max(1, Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1);
  };

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetEmpId = empId || employees[0]?.id;
    if (!targetEmpId) {
      toast.error("Registe primeiro um colaborador.");
      return;
    }
    setSaving(true);
    try {
      const days = calcDays(startDate, endDate);
      const { error } = await supabase.from("hr_leaves").insert({
        company_id: companyId,
        employee_id: targetEmpId,
        leave_type: leaveType,
        start_date: startDate,
        end_date: endDate,
        days_count: days,
        status: "aprovado",
        reason: reason.trim() || null,
      });
      if (error) throw error;
      toast.success("Registo de férias/ausência guardado!");
      setReason("");
      onChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao registar ausência.");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateStatus = async (id: string, status: HrLeaveStatus) => {
    const { error } = await supabase.from("hr_leaves").update({ status }).eq("id", id);
    if (error) toast.error(error.message);
    else onChanged();
  };

  const handleDelete = async (id: string) => {
    const { error } = await supabase.from("hr_leaves").delete().eq("id", id);
    if (error) toast.error(error.message);
    else onChanged();
  };

  return (
    <div className="space-y-5">
      <form
        onSubmit={handleAdd}
        className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-4"
      >
        <div className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5 text-primary" />
          <h3 className="text-base font-bold text-foreground">Registar Férias, Faltas ou Dispensas</h3>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <select
            value={empId || employees[0]?.id || ""}
            onChange={(e) => setEmpId(e.target.value)}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
          >
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.employee_code} · {emp.full_name}
              </option>
            ))}
          </select>

          <select
            value={leaveType}
            onChange={(e) => setLeaveType(e.target.value as HrLeaveType)}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
          >
            {Object.entries(LEAVE_LABELS).map(([k, lbl]) => (
              <option key={k} value={k}>
                {lbl}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />

          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="h-10 rounded-xl border border-border bg-background px-3 text-sm"
          />

          <button
            type="submit"
            disabled={saving || employees.length === 0}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-primary px-5 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            Registar ({calcDays(startDate, endDate)}d)
          </button>
        </div>

        <input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Observação / motivo (opcional)"
          className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm"
        />
      </form>

      <div className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden">
        {leaves.length === 0 ? (
          <div className="p-8 text-center text-xs text-muted-foreground">
            Nenhuma ausência ou férias registada ainda.
          </div>
        ) : (
          <div className="divide-y divide-border">
            {leaves.map((lv) => {
              const emp = empMap.get(lv.employee_id);
              return (
                <div key={lv.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-xs">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-foreground">
                        {emp ? `${emp.full_name} (${emp.employee_code})` : "Colaborador"}
                      </span>
                      <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-[10px] font-bold text-primary">
                        {LEAVE_LABELS[lv.leave_type]} · {lv.days_count} dia(s)
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          lv.status === "aprovado"
                            ? "bg-emerald-500/12 text-emerald-700"
                            : lv.status === "rejeitado"
                              ? "bg-destructive/10 text-destructive"
                              : "bg-amber-500/15 text-amber-800"
                        }`}
                      >
                        {lv.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="text-muted-foreground">
                      De {lv.start_date} até {lv.end_date}
                      {lv.reason ? ` · ${lv.reason}` : ""}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {lv.status !== "aprovado" && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(lv.id, "aprovado")}
                        className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-500/10"
                        title="Aprovar"
                      >
                        <CheckCircle2 className="h-4 w-4" />
                      </button>
                    )}
                    {lv.status !== "rejeitado" && (
                      <button
                        type="button"
                        onClick={() => handleUpdateStatus(lv.id, "rejeitado")}
                        className="p-1.5 rounded-lg text-amber-600 hover:bg-amber-500/10"
                        title="Rejeitar"
                      >
                        <XCircle className="h-4 w-4" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleDelete(lv.id)}
                      className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10"
                      title="Remover"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
