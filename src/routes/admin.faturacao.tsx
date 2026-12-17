import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { Loader2, Check, X, Eye, Clock, ArrowUpRight, Crown, CreditCard, Building2 } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useSystemSettings } from "@/hooks/use-system-settings";
import { DEFAULT_ENTERPRISE_PRICE, formatMzn, normalizePlanTier, type PlanTier } from "@/lib/plans";

export const Route = createFileRoute("/admin/faturacao")({
  component: AdminFaturacaoPage,
});

function AdminFaturacaoPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { data: settings } = useSystemSettings();

  const proPrice = Number(settings?.pro_price) || 599;
  const businessPrice = Number(settings?.business_price) || 1500;
  const enterprisePrice = Number(settings?.enterprise_price) || DEFAULT_ENTERPRISE_PRICE;

  const { data: pendingRequests, isLoading } = useQuery({
    queryKey: ["pending-subscriptions"],
    queryFn: async () => {
      const { data: subs, error: subsError } = await supabase
        .from("subscriptions")
        .select("*")
        .or("status.eq.pendente,status.eq.pending,requested_plan_type.not.is.null")
        .order("updated_at", { ascending: false });

      if (subsError) throw subsError;
      if (!subs || subs.length === 0) return [];

      const userIds = subs.map((s) => s.user_id);

      const { data: companies, error: compError } = await supabase
        .from("companies")
        .select("*")
        .in("user_id", userIds);

      if (compError) throw compError;

      return subs.map((sub) => {
        const company = companies?.find((c) => c.user_id === sub.user_id);
        const currentTier = normalizePlanTier(sub.plan_type);
        const requestedTier = sub.requested_plan_type
          ? normalizePlanTier(sub.requested_plan_type)
          : currentTier === "enterprise"
            ? "enterprise"
            : currentTier === "business"
              ? "business"
              : "pro";
        const isActiveNow =
          (sub.status === "ativo" || sub.status === "active") &&
          sub.valid_until &&
          new Date(sub.valid_until) > new Date();
        const isUpgrade =
          isActiveNow &&
          ((currentTier === "pro" && (requestedTier === "business" || requestedTier === "enterprise")) ||
            (currentTier === "business" && requestedTier === "enterprise"));
        const isRenewal = isActiveNow && currentTier === requestedTier;

        return {
          ...sub,
          company,
          currentTier,
          requestedTier,
          isUpgrade,
          isRenewal,
          effectiveReceiptUrl: sub.pending_receipt_url || sub.receipt_url,
          effectiveNotes: sub.pending_notes || sub.notes,
        };
      });
    },
  });

  const approveMutation = useMutation({
    mutationFn: async (req: {
      id: string;
      requestedTier: PlanTier;
      isRenewal: boolean;
      valid_until?: string | null;
    }) => {
      const targetPlan =
        req.requestedTier === "enterprise"
          ? "enterprise"
          : req.requestedTier === "business"
            ? "business"
            : "pro";
      const { error } = await supabase.rpc("admin_process_subscription_request", {
        p_subscription_id: req.id,
        p_decision: "approve",
        p_target_plan: targetPlan,
        p_days: 30,
      });

      if (error) {
        if (error.code === "PGRST202") {
          const baseDate =
            req.isRenewal && req.valid_until && new Date(req.valid_until) > new Date()
              ? new Date(req.valid_until)
              : new Date();
          baseDate.setDate(baseDate.getDate() + 30);

          const { error: fallbackErr } = await supabase
            .from("subscriptions")
            .update({
              status: "ativo",
              plan_type: targetPlan,
              valid_until: baseDate.toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", req.id);
          if (fallbackErr) throw fallbackErr;
          return targetPlan;
        }
        throw error;
      }
      return targetPlan;
    },
    onSuccess: (targetPlan) => {
      const label =
        targetPlan === "enterprise"
          ? "Enterprise"
          : targetPlan === "business"
            ? "Business"
            : "Pro";
      toast.success(
        `Pagamento aprovado! Plano ${label} ativado por 30 dias.`,
      );
      queryClient.invalidateQueries({ queryKey: ["pending-subscriptions"] });
      queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
      queryClient.invalidateQueries({ queryKey: ["admin-companies"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Erro ao aprovar pagamento.");
    },
  });

  const rejectMutation = useMutation({
    mutationFn: async (req: { id: string }) => {
      const { error } = await supabase.rpc("admin_process_subscription_request", {
        p_subscription_id: req.id,
        p_decision: "reject",
        p_target_plan: null,
        p_days: 30,
      });

      if (error) {
        if (error.code === "PGRST202") {
          const { error: fallbackErr } = await supabase
            .from("subscriptions")
            .update({
              status: "rejected",
              updated_at: new Date().toISOString(),
            })
            .eq("id", req.id);
          if (fallbackErr) throw fallbackErr;
          return;
        }
        throw error;
      }
    },
    onSuccess: () => {
      toast.info("Pedido recusado e empresa notificada.");
      queryClient.invalidateQueries({ queryKey: ["pending-subscriptions"] });
      queryClient.invalidateQueries({ queryKey: ["admin-companies"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Erro ao recusar pagamento.");
    },
  });

  if (isLoading) {
    return (
      <div className="flex h-[calc(100vh-100px)] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex-1 p-4 sm:p-8">
      <div className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{t("admin.billing_approval")}</h1>
          <p className="text-slate-500 mt-1">
            Verifique os comprovativos enviados e aprove os planos Pro ({formatMzn(proPrice)}), Business ({formatMzn(businessPrice)}) ou Enterprise ({formatMzn(enterprisePrice)}) por 30 dias.
          </p>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>{t("admin.pending_payments", { count: pendingRequests?.length || 0 })}</CardTitle>
          <CardDescription>{t("admin.pending_payments_desc")}</CardDescription>
        </CardHeader>
        <CardContent>
          {pendingRequests?.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center text-slate-500">
              <Clock className="mb-4 h-12 w-12 text-slate-300" />
              <p className="text-lg font-medium text-slate-900">{t("admin.no_pending_payments")}</p>
              <p className="text-sm">{t("admin.all_processed")}</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-3 font-medium">{t("admin.company")}</th>
                    <th className="px-4 py-3 font-medium">Plano Solicitado</th>
                    <th className="px-4 py-3 font-medium">{t("admin.contact")}</th>
                    <th className="px-4 py-3 font-medium">{t("admin.req_date")}</th>
                    <th className="px-4 py-3 font-medium">{t("admin.receipt_notes")}</th>
                    <th className="px-4 py-3 text-right font-medium">{t("admin.actions")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 bg-white">
                  {pendingRequests?.map((req) => {
                    const isEnterpriseReq = req.requestedTier === "enterprise";
                    const isBusinessReq = req.requestedTier === "business";
                    const expectedValue = isEnterpriseReq
                      ? enterprisePrice
                      : isBusinessReq
                        ? businessPrice
                        : proPrice;
                    const planNameLabel = isEnterpriseReq
                      ? "Enterprise"
                      : isBusinessReq
                        ? "Business"
                        : "Pro";
                    return (
                      <tr key={req.id} className="hover:bg-slate-50">
                        <td className="px-4 py-4 font-medium text-slate-900">
                          {req.company?.name || t("admin.unknown_company")}
                          <div className="text-xs text-slate-500 font-normal">
                            NUIT: {req.company?.nuit || "N/A"}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-col items-start gap-1">
                            {isEnterpriseReq ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-bold text-indigo-900 border border-indigo-300">
                                <Building2 className="h-3.5 w-3.5 text-indigo-600" />
                                Enterprise · {formatMzn(expectedValue)}
                              </span>
                            ) : isBusinessReq ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-900 border border-amber-300">
                                <Crown className="h-3.5 w-3.5 text-amber-600" />
                                Business · {formatMzn(expectedValue)}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700 border border-slate-200">
                                <CreditCard className="h-3.5 w-3.5" />
                                Pro · {formatMzn(expectedValue)}
                              </span>
                            )}
                            {req.isUpgrade && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                <ArrowUpRight className="h-3 w-3" /> Upgrade → {planNameLabel}
                              </span>
                            )}
                            {req.isRenewal && (
                              <span className="text-[11px] font-semibold text-slate-500">
                                Renovação Antecipada
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 text-slate-600">
                          {req.company?.email}
                          <div className="text-xs text-slate-500">{req.company?.phone}</div>
                        </td>
                        <td className="px-4 py-4 text-slate-600">
                          {new Date(req.pending_requested_at || req.updated_at).toLocaleDateString(
                            "pt-PT",
                            {
                              day: "2-digit",
                              month: "long",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            },
                          )}
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-col gap-2">
                            {req.effectiveReceiptUrl ? (
                              <a
                                href={req.effectiveReceiptUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 text-primary hover:underline font-medium"
                              >
                                <Eye className="h-4 w-4" />
                                {t("admin.view_file")}
                              </a>
                            ) : (
                              <span className="text-slate-400">{t("admin.no_file")}</span>
                            )}
                            {req.effectiveNotes && (
                              <div className="mt-1 rounded-md bg-amber-50 p-2 text-xs text-amber-800 border border-amber-100">
                                <span className="font-semibold">{t("admin.note")}</span>{" "}
                                {req.effectiveNotes}
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4 text-right">
                          <div className="flex justify-end gap-2">
                            <Button
                              variant="outline"
                              size="sm"
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              onClick={() => rejectMutation.mutate({ id: req.id })}
                              disabled={rejectMutation.isPending || approveMutation.isPending}
                            >
                              {rejectMutation.isPending &&
                              rejectMutation.variables?.id === req.id ? (
                                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                              ) : (
                                <X className="mr-1.5 h-4 w-4" />
                              )}
                              {t("admin.reject")}
                            </Button>
                            <Button
                              size="sm"
                              className="bg-emerald-600 hover:bg-emerald-700 text-white"
                              onClick={() =>
                                approveMutation.mutate({
                                  id: req.id,
                                  requestedTier: req.requestedTier,
                                  isRenewal: req.isRenewal,
                                  valid_until: req.valid_until,
                                })
                              }
                              disabled={approveMutation.isPending || rejectMutation.isPending}
                            >
                              {approveMutation.isPending &&
                              approveMutation.variables?.id === req.id ? (
                                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                              ) : (
                                <Check className="mr-1.5 h-4 w-4" />
                              )}
                              Aprovar {planNameLabel}
                            </Button>
                          </div>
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
    </div>
  );
}
