import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import {
  Loader2,
  Search,
  Building2,
  CircleAlert,
  FileText,
  Users,
  Package,
  Crown,
  SlidersHorizontal,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useSystemSettings } from "@/hooks/use-system-settings";
import { computePlanAccess, type CompanySubscription, type PlanTier } from "@/lib/plans";

interface AdminCompanyRow {
  id: string;
  user_id: string;
  name: string;
  email: string;
  phone?: string | null;
  nuit?: string | null;
  logo_url?: string | null;
  created_at?: string | null;
  subscription: CompanySubscription | null;
  metrics?: {
    company_id: string;
    docsCount: number;
    prodsCount: number;
    clientsCount: number;
  };
}

export const Route = createFileRoute("/admin/empresas")({
  component: AdminEmpresasPage,
});

function AdminEmpresasPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useSystemSettings();
  const [searchTerm, setSearchTerm] = useState("");
  const [editingCompany, setEditingCompany] = useState<AdminCompanyRow | null>(null);
  const [targetPlan, setTargetPlan] = useState<PlanTier>("pro");
  const [grantDays, setGrantDays] = useState<number>(30);
  const [trialOverrideDays, setTrialOverrideDays] = useState<number>(30);

  const { data: companies, isLoading } = useQuery({
    queryKey: ["admin-companies"],
    queryFn: async () => {
      const { data: comps, error: compError } = await supabase
        .from("companies")
        .select("*")
        .order("created_at", { ascending: false });

      if (compError) throw compError;
      if (!comps || comps.length === 0) return [];

      const adminEmails = ["lgtecserv@gmail.com", "lgtecserv.com@gmail.com"];
      const filteredComps = comps.filter((c) => !adminEmails.includes(c.email));

      if (filteredComps.length === 0) return [];

      const userIds = filteredComps.map((c) => c.user_id);

      const { data: subs, error: subsError } = await supabase
        .from("subscriptions")
        .select("*")
        .in("user_id", userIds);

      if (subsError) throw subsError;

      const metricsPromises = filteredComps.map(async (comp) => {
        const [docsRes, prodsRes, clientsRes] = await Promise.all([
          supabase.from("documents").select("id", { count: "exact", head: true }).eq("company_id", comp.id),
          supabase.from("products").select("id", { count: "exact", head: true }).eq("company_id", comp.id),
          supabase.from("clients").select("id", { count: "exact", head: true }).eq("company_id", comp.id),
        ]);

        return {
          company_id: comp.id,
          docsCount: docsRes.count || 0,
          prodsCount: prodsRes.count || 0,
          clientsCount: clientsRes.count || 0,
        };
      });

      const metrics = await Promise.all(metricsPromises);

      return filteredComps.map((comp) => {
        const subscription = subs?.find((s) => s.user_id === comp.user_id) || null;
        const metric = metrics.find((m) => m.company_id === comp.id);
        return {
          ...comp,
          subscription,
          metrics: metric,
        };
      });
    },
  });

  const assignPlanMutation = useMutation({
    mutationFn: async () => {
      if (!editingCompany) return;
      if (targetPlan === "free") {
        const { error: trialErr } = await supabase.rpc("admin_set_company_trial_days", {
          p_company_id: editingCompany.id,
          p_trial_days: Math.max(0, trialOverrideDays),
        });
        if (trialErr) throw trialErr;
      }
      const { error } = await supabase.rpc("admin_assign_company_plan", {
        p_company_user_id: editingCompany.user_id,
        p_plan_type: targetPlan,
        p_days: Math.max(1, grantDays),
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Plano da empresa atualizado pelo Super Admin.");
      setEditingCompany(null);
      queryClient.invalidateQueries({ queryKey: ["admin-companies"] });
      queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
      queryClient.invalidateQueries({ queryKey: ["pending-subscriptions"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Erro ao ajustar plano da empresa.");
    },
  });

  const filteredCompanies = companies?.filter(
    (c) =>
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (c.nuit || "").includes(searchTerm) ||
      (c.email || "").toLowerCase().includes(searchTerm.toLowerCase()),
  );

  if (isLoading) {
    return (
      <div className="flex h-[calc(100vh-100px)] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex-1 p-4 sm:p-8">
      <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{t("admin.mgmt_companies")}</h1>
          <p className="text-slate-500 mt-1">{t("admin.mgmt_companies_sub")}</p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <Input
            placeholder={t("admin.search_companies")}
            className="pl-9 bg-white"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("admin.registered_companies", { count: companies?.length || 0 })}</CardTitle>
          <CardDescription>{t("admin.registered_companies_desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {filteredCompanies?.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-slate-500">
              <Building2 className="mb-4 h-12 w-12 text-slate-300" />
              <p className="text-lg font-medium text-slate-900">{t("admin.no_companies_found")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("admin.company")}</th>
                    <th className="px-4 py-3 font-medium">{t("admin.contact")}</th>
                    <th className="px-4 py-3 font-medium">{t("admin.activity")}</th>
                    <th className="px-4 py-3 font-medium">{t("admin.current_plan")}</th>
                    <th className="px-4 py-3 font-medium">Validade</th>
                    <th className="px-4 py-3 font-medium">{t("admin.status")}</th>
                    <th className="px-4 py-3 text-right font-medium">Ajuste Admin</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {filteredCompanies?.map((comp) => {
                    const access = computePlanAccess(comp, comp.subscription, settings);
                    const expirationDate = access.expirationDate;

                    return (
                      <tr key={comp.id} className="hover:bg-slate-50">
                        <td className="px-4 py-4 font-medium text-slate-900">
                          <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white overflow-hidden">
                              {comp.logo_url ? (
                                <img src={comp.logo_url} alt={comp.name} className="h-full w-full object-contain" />
                              ) : (
                                <Building2 className="h-5 w-5 text-slate-300" />
                              )}
                            </div>
                            <div>
                              <div>{comp.name}</div>
                              <div className="text-xs text-slate-500 font-normal">
                                NUIT: {comp.nuit || "N/A"}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4 text-slate-600">
                          <div>{comp.email}</div>
                          <div className="text-xs text-slate-500">{comp.phone}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex gap-3 text-xs text-slate-600">
                            <div className="flex items-center gap-1" title={t("admin.docs_issued")}>
                              <FileText className="h-3.5 w-3.5 text-slate-400" />
                              <strong className="text-slate-900">{comp.metrics?.docsCount || 0}</strong>
                            </div>
                            <div className="flex items-center gap-1" title={t("admin.clients_reg")}>
                              <Users className="h-3.5 w-3.5 text-slate-400" />
                              <strong className="text-slate-900">{comp.metrics?.clientsCount || 0}</strong>
                            </div>
                            <div className="flex items-center gap-1" title={t("admin.prods_created")}>
                              <Package className="h-3.5 w-3.5 text-slate-400" />
                              <strong className="text-slate-900">{comp.metrics?.prodsCount || 0}</strong>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          {access.activePaidPlan === "enterprise" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-900 ring-1 ring-inset ring-indigo-400/50">
                              <Crown className="h-3 w-3 text-indigo-600" />
                              Enterprise
                            </span>
                          ) : access.activePaidPlan === "business" ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 ring-1 ring-inset ring-amber-400/50">
                              <Crown className="h-3 w-3 text-amber-600" />
                              Business
                            </span>
                          ) : access.activePaidPlan === "pro" ? (
                            <div className="flex flex-col items-start gap-1">
                              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-medium text-indigo-700 ring-1 ring-inset ring-indigo-700/10">
                                Pro
                              </span>
                              {access.isLegacyProCycle && (
                                <span className="text-[10px] font-semibold text-emerald-700">
                                  Ciclo herdado c/ RH
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600 ring-1 ring-inset ring-slate-500/10">
                              Teste Grátis ({access.trialDays}d)
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4 text-slate-600">
                          <span
                            className={
                              access.isExpired
                                ? "text-red-600 font-medium flex items-center gap-1.5"
                                : "text-emerald-600 font-medium"
                            }
                          >
                            {access.isExpired && <CircleAlert className="h-3.5 w-3.5" />}
                            {expirationDate ? expirationDate.toLocaleDateString("pt-PT") : "—"}
                            {!access.isExpired && (
                              <span className="text-xs text-slate-400 ml-1">({access.daysLeft}d)</span>
                            )}
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          {access.hasPendingRequest ? (
                            <span className="inline-flex items-center rounded-full bg-yellow-50 px-2 py-1 text-xs font-medium text-yellow-800 ring-1 ring-inset ring-yellow-600/20">
                              {access.pendingTargetPlan === "enterprise"
                                ? "Aguardando Enterprise"
                                : access.pendingTargetPlan === "business"
                                  ? "Aguardando Business"
                                  : t("admin.awaiting_payment")}
                            </span>
                          ) : access.isExpired ? (
                            <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-1 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/10">
                              {access.rawPlanType !== "free"
                                ? t("admin.expired_cut")
                                : t("admin.trial_expired")}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
                              {t("admin.active")}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-4 text-right">
                          <Button
                            variant="outline"
                            size="sm"
                            className="gap-1.5 text-xs"
                            onClick={() => {
                              setEditingCompany(comp);
                              setTargetPlan(access.activePaidPlan || access.rawPlanType || "pro");
                              setGrantDays(30);
                              setTrialOverrideDays(access.trialDays);
                            }}
                          >
                            <SlidersHorizontal className="h-3.5 w-3.5" />
                            Ajustar
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {editingCompany && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl space-y-4 border border-slate-200">
            <div>
              <h3 className="text-lg font-bold text-slate-900">
                Ajuste Manual de Plano — {editingCompany.name}
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Apenas o Super Admin pode alterar manualmente o plano ou conceder exceção a uma empresa.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Plano de Destino
                </label>
                <select
                  value={targetPlan}
                  onChange={(e) => setTargetPlan(e.target.value as PlanTier)}
                  className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="enterprise">Plano Enterprise (5.000 MT · Stock & Multi-Armazém)</option>
                  <option value="business">Plano Business (1.500 MT · RH + Contratos IA)</option>
                  <option value="pro">Plano Pro (599 MT · Faturação Base)</option>
                  <option value="free">Gratuito / Expirado</option>
                </select>
              </div>

              {targetPlan === "free" ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dias do Período Gratuito desta Empresa (ex.: 30 ou 7)
                  </label>
                  <Input
                    type="number"
                    min="0"
                    max="3650"
                    value={trialOverrideDays}
                    onChange={(e) => setTrialOverrideDays(parseInt(e.target.value, 10) || 0)}
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Dias de Validade a Conceder
                  </label>
                  <Input
                    type="number"
                    min="1"
                    max="3650"
                    value={grantDays}
                    onChange={(e) => setGrantDays(parseInt(e.target.value, 10) || 30)}
                  />
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditingCompany(null)}>
                Cancelar
              </Button>
              <Button
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
                disabled={assignPlanMutation.isPending}
                onClick={() => assignPlanMutation.mutate()}
              >
                {assignPlanMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin mr-1.5" />
                ) : null}
                Confirmar Ajuste
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
