import { createFileRoute, Link } from "@tanstack/react-router";
import {
  AlertTriangle,
  ArrowDownUp,
  ArrowRight,
  Cake,
  CalendarDays,
  CheckCircle2,
  FileSpreadsheet,
  FileWarning,
  Loader2,
  Plus,
  ShieldCheck,
  UserCheck,
  Users,
  Wallet,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Topbar } from "@/components/topbar";
import { MT } from "@/lib/format";
import { useHrWorkspace } from "@/hooks/use-hr-workspace";

export const Route = createFileRoute("/painel/rh/")({
  component: HrOverviewPage,
});

const PIE_COLORS = ["#02664D", "#0EA5E9", "#F59E0B", "#8B5CF6", "#EC4899", "#64748B"];

function HrOverviewPage() {
  const {
    hrProfile,
    isOwner,
    canViewSalaries,
    loadingHr,
    employees,
    analytics,
    openNewEmployeeDrawer,
    openEmployeeDrawer,
  } = useHrWorkspace();

  return (
    <>
      <Topbar
        title="Painel Visual & Alertas (RH)"
        subtitle="Indicadores de equipa, vencimentos e acessos rápidos do departamento"
        hideSearch
        actions={
          <button
            type="button"
            onClick={openNewEmployeeDrawer}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-3.5 sm:px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 whitespace-nowrap"
          >
            <Plus className="h-4 w-4 shrink-0" />
            <span>Novo Colaborador</span>
          </button>
        }
      />

      <div className="mx-auto w-full max-w-7xl space-y-6 p-4 sm:p-6 pb-24">
        {!hrProfile && isOwner && (
          <div className="rounded-2xl border border-primary/25 bg-primary-soft/20 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h4 className="text-sm font-bold text-foreground">
                Deseja restringir o RH para uma conta exclusiva de Recursos Humanos?
              </h4>
              <p className="text-xs text-muted-foreground">
                Crie um perfil dedicado com e-mail, senha e PIN para que apenas o responsável de RH tenha acesso à gestão de pessoas e salários.
              </p>
            </div>
            <Link
              to="/painel/rh/seguranca"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95"
            >
              <UserCheck className="h-3.5 w-3.5" /> Configurar Perfil & Segurança
            </Link>
          </div>
        )}

        {/* Quick Navigation Grid to Separated Pages */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { to: "/painel/rh/colaboradores", label: `Colaboradores (${employees.length})`, icon: Users },
            ...(canViewSalaries
              ? [{ to: "/painel/rh/folha-salarial", label: "Folha Salarial", icon: Wallet }]
              : []),
            { to: "/painel/rh/ferias", label: "Férias & Faltas", icon: CalendarDays },
            { to: "/painel/rh/documentos", label: "Docs & Conformidade", icon: ShieldCheck },
            { to: "/painel/rh/planilhas", label: "Excel & Sheets", icon: ArrowDownUp },
            { to: "/painel/rh/seguranca", label: "Segurança & Senhas", icon: UserCheck },
          ].map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="flex items-center justify-between gap-2 rounded-2xl border border-border bg-card p-3.5 text-xs font-bold text-foreground shadow-xs hover:border-primary/40 hover:bg-primary-soft/15 transition"
            >
              <span className="flex items-center gap-2 min-w-0">
                <item.icon className="h-4 w-4 shrink-0 text-primary" />
                <span className="truncate">{item.label}</span>
              </span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>

        {loadingHr ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-7 w-7 animate-spin text-primary" />
          </div>
        ) : (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
              <div className="rounded-2xl border-2 border-primary/25 bg-primary-soft/20 p-4 shadow-soft">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-primary">Colaboradores Ativos</span>
                  <Users className="h-4 w-4 text-primary" />
                </div>
                <div className="mt-2 text-2xl font-black text-foreground">{analytics.active}</div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {analytics.suspended} suspenso(s) · {analytics.dismissed} desligado(s)
                </p>
              </div>

              {canViewSalaries ? (
                <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-muted-foreground">
                      Massa Salarial Bruta
                    </span>
                    <Wallet className="h-4 w-4 text-primary" />
                  </div>
                  <div className="mt-2 text-2xl font-extrabold text-foreground tabular">
                    {MT(analytics.monthlyPayroll)}
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">Base + subsídios mensais</p>
                </div>
              ) : (
                <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase text-muted-foreground">Salários</span>
                    <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="mt-2 text-base font-bold text-muted-foreground">Restrito ao RH</div>
                </div>
              )}

              <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-muted-foreground">
                    Conformidade Docs
                  </span>
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-foreground">
                  {analytics.docReadinessPct}%
                </div>
                <p className="mt-1 text-xs text-muted-foreground">Pastas 100% completas</p>
              </div>

              <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-muted-foreground">Alertas Ativos</span>
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                </div>
                <div className="mt-2 text-2xl font-extrabold text-foreground">
                  {analytics.allAlerts.length}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">BI, contratos e docs em falta</p>
              </div>
            </div>

            {/* Interactive Charts */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft lg:col-span-2">
                <h3 className="text-sm font-bold text-foreground mb-4">
                  Equipa Ativa por Departamento
                </h3>
                {analytics.deptChartData.length === 0 ? (
                  <div className="flex h-56 flex-col items-center justify-center gap-2 text-center text-xs text-muted-foreground">
                    <FileSpreadsheet className="h-8 w-8 text-muted-foreground/40" />
                    Importe a sua folha Excel ou cadastre colaboradores para visualizar gráficos interativos.
                  </div>
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={analytics.deptChartData}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} />
                        <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="Colaboradores" fill="#02664D" radius={[8, 8, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
                <h3 className="text-sm font-bold text-foreground mb-4">Tipos de Contrato</h3>
                {analytics.contractChartData.length === 0 ? (
                  <p className="py-12 text-center text-xs text-muted-foreground">Sem dados</p>
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={analytics.contractChartData}
                          dataKey="value"
                          nameKey="name"
                          outerRadius={78}
                          innerRadius={42}
                          paddingAngle={3}
                        >
                          {analytics.contractChartData.map((_, idx) => (
                            <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </div>
            </div>

            {/* Smart Alerts Radar */}
            <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <FileWarning className="h-4 w-4 text-amber-600" />
                Radar Automático de Vencimentos & Pendências ({analytics.allAlerts.length})
              </h3>
              {analytics.allAlerts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Tudo em conformidade! Nenhum documento expirado ou contrato próximo do fim.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                  {analytics.allAlerts.slice(0, 12).map((al, i) => (
                    <button
                      key={`${al.employeeId}-${al.kind}-${i}`}
                      type="button"
                      onClick={() => {
                        const target = employees.find((e) => e.id === al.employeeId);
                        if (target) openEmployeeDrawer(target);
                      }}
                      className="flex items-start gap-2.5 rounded-xl border border-border bg-background p-3 text-left hover:border-primary/40 transition"
                    >
                      {al.kind === "birthday" ? (
                        <Cake className="h-4 w-4 shrink-0 text-pink-500 mt-0.5" />
                      ) : (
                        <AlertTriangle
                          className={`h-4 w-4 shrink-0 mt-0.5 ${
                            al.severity === "critical"
                              ? "text-destructive"
                              : al.severity === "warning"
                                ? "text-amber-600"
                                : "text-primary"
                          }`}
                        />
                      )}
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-foreground">
                          {al.fullName} ({al.employeeCode})
                        </div>
                        <div className="text-[11px] text-muted-foreground">{al.label}</div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
