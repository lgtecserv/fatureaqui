import { useEffect, useRef, useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Topbar } from "@/components/topbar";
import {
  CheckCircle,
  CreditCard,
  ArrowRight,
  Upload,
  Clock,
  CircleAlert,
  Loader2,
  Banknote,
  Building2,
  Crown,
  Lock,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { useProPlan } from "@/hooks/use-pro-plan";
import { toast } from "sonner";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_BUSINESS_FEATURES,
  DEFAULT_ENTERPRISE_FEATURES,
  DEFAULT_PRO_FEATURES,
  formatMzn,
  normalizeFeatureList,
  type PaidPlanTier,
} from "@/lib/plans";

export const Route = createFileRoute("/painel/assinatura")({
  component: AssinaturaPage,
});

function AssinaturaPage() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState("");
  const uploadSectionRef = useRef<HTMLDivElement>(null);

  const planAccess = useProPlan();
  const {
    company,
    subscription,
    settings,
    isSubActive,
    activePaidPlan,
    isLegacyProCycle,
    legacyAccessUntil,
    isOnBusinessPlan,
    isOnEnterprisePlan,
    canSelectProPlan,
    canSelectBusinessPlan,
    canUpgradeToBusiness,
    canUpgradeToEnterprise,
    canRenewCurrentPlan,
    hasPendingRequest,
    pendingTargetPlan,
    trialDays,
    proPrice,
    businessPrice,
    enterprisePrice,
    freeDocsLimit,
    daysLeft,
    expirationDate,
    isExpired,
    isLoading,
  } = planAccess;

  const [selectedPlan, setSelectedPlan] = useState<PaidPlanTier>("business");

  useEffect(() => {
    if (isOnEnterprisePlan || activePaidPlan === "enterprise") {
      setSelectedPlan("enterprise");
    } else if (!canSelectProPlan || activePaidPlan === "pro" || activePaidPlan === "business") {
      setSelectedPlan(activePaidPlan === "business" ? "enterprise" : "business");
    }
  }, [canSelectProPlan, activePaidPlan, isOnEnterprisePlan]);

  const submitReceipt = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error("Utilizador não autenticado.");
      if (!file) throw new Error("Selecione o ficheiro de comprovativo (PDF, JPG ou PNG).");

      // Double-check strict downgrade security margin
      const targetPlan: PaidPlanTier =
        selectedPlan === "pro" && !canSelectProPlan
          ? isOnEnterprisePlan
            ? "enterprise"
            : "business"
          : selectedPlan === "business" && !canSelectBusinessPlan
            ? "enterprise"
            : selectedPlan;

      if (selectedPlan === "pro" && !canSelectProPlan) {
        throw new Error(
          "Margem de segurança: empresas nos planos Business/Enterprise não podem descer para o Plano Pro.",
        );
      }
      if (selectedPlan === "business" && !canSelectBusinessPlan) {
        throw new Error(
          "Margem de segurança: empresas no Plano Enterprise não podem descer para o Plano Business.",
        );
      }

      const fileExt = file.name.split(".").pop();
      const fileName = `${user.id}/${Date.now()}_${targetPlan}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from("receipts")
        .upload(fileName, file, { upsert: true });

      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from("receipts").getPublicUrl(fileName);

      const nowIso = new Date().toISOString();
      const targetUserId = company?.user_id || user.id;

      // Preserve currently active Pro/Business subscription while waiting approval!
      if (isSubActive && subscription?.id) {
        const { error: updErr } = await supabase
          .from("subscriptions")
          .update({
            requested_plan_type: targetPlan,
            pending_receipt_url: publicUrl,
            pending_notes: notes.trim() || null,
            pending_requested_at: nowIso,
            receipt_url: publicUrl,
            notes: notes.trim() || null,
            updated_at: nowIso,
          })
          .eq("id", subscription.id);

        if (updErr) {
          if (updErr.code === "PGRST204") {
            throw new Error(
              "A migração SQL 0043 ainda não foi executada no Supabase para upgrades sem corte. Contacte o administrador.",
            );
          }
          throw updErr;
        }
      } else {
        const { error: dbError } = await supabase
          .from("subscriptions")
          .upsert(
            {
              user_id: targetUserId,
              plan_type: targetPlan,
              status: "pendente",
              requested_plan_type: targetPlan,
              pending_receipt_url: publicUrl,
              pending_notes: notes.trim() || null,
              pending_requested_at: nowIso,
              receipt_url: publicUrl,
              notes: notes.trim() || null,
              updated_at: nowIso,
            },
            { onConflict: "user_id" },
          );

        if (dbError) {
          if (dbError.code === "PGRST204") {
            const { error: legacyErr } = await supabase
              .from("subscriptions")
              .upsert(
                {
                  user_id: targetUserId,
                  plan_type: targetPlan,
                  status: "pendente",
                  receipt_url: publicUrl,
                  notes: notes.trim() || null,
                  updated_at: nowIso,
                },
                { onConflict: "user_id" },
              );
            if (legacyErr) throw legacyErr;
          } else {
            throw dbError;
          }
        }
      }
    },
    onSuccess: () => {
      const planLabel =
        selectedPlan === "enterprise"
          ? "Enterprise"
          : selectedPlan === "business"
            ? "Business"
            : "Pro";
      toast.success(
        `Comprovativo enviado para o Plano ${planLabel}! Aguarde a aprovação do administrador.`,
      );
      setFile(null);
      setNotes("");
      queryClient.invalidateQueries({ queryKey: ["subscription"] });
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : "Erro ao enviar comprovativo.");
    },
  });

  const proFeatures = normalizeFeatureList(
    settings?.pro_plan_features,
    DEFAULT_PRO_FEATURES,
  );
  const businessFeatures = normalizeFeatureList(
    settings?.business_plan_features,
    DEFAULT_BUSINESS_FEATURES,
  );
  const enterpriseFeatures = normalizeFeatureList(
    settings?.enterprise_plan_features,
    DEFAULT_ENTERPRISE_FEATURES,
  );

  const selectAndScroll = (plan: PaidPlanTier) => {
    if (plan === "pro" && !canSelectProPlan) {
      toast.error(
        "Esta empresa encontra-se num plano superior e não pode descer para o Plano Pro.",
      );
      return;
    }
    if (plan === "business" && !canSelectBusinessPlan) {
      toast.error(
        "Esta empresa encontra-se no Plano Enterprise e não pode descer para o Plano Business.",
      );
      return;
    }
    setSelectedPlan(plan);
    uploadSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const currentPlanLabel =
    activePaidPlan === "enterprise"
      ? settings?.enterprise_plan_name || "Plano Enterprise"
      : activePaidPlan === "business"
        ? settings?.business_plan_name || "Plano Business"
        : activePaidPlan === "pro"
          ? settings?.pro_plan_name || "Plano Pro"
          : `${settings?.free_plan_name || "Teste Grátis"} (${trialDays} dias)`;

  const showPaymentSection =
    !isOnEnterprisePlan || canRenewCurrentPlan || !isSubActive;

  return (
    <>
      <Topbar
        title={t("subscription.title")}
        subtitle="Gira o seu plano, suba para Business ou envie comprovativos em tempo real"
      />

      <div className="mx-auto w-full max-w-5xl space-y-6 p-4 sm:p-6 pb-24">
        {/* Current Subscription Status Card */}
        <div
          className={`flex flex-col sm:flex-row sm:items-center gap-4 rounded-2xl border p-5 shadow-soft ${
            isExpired && !isSubActive
              ? "border-red-200 bg-red-50"
              : hasPendingRequest && !isSubActive
                ? "border-amber-200 bg-amber-50"
                : activePaidPlan === "business"
                  ? "border-amber-300 bg-amber-50/40"
                  : "border-border bg-card"
          }`}
        >
          <div
            className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${
              isExpired && !isSubActive
                ? "bg-red-100 text-red-600"
                : hasPendingRequest && !isSubActive
                  ? "bg-amber-100 text-amber-600"
                  : activePaidPlan === "business"
                    ? "bg-amber-100 text-amber-700"
                    : "bg-primary-soft text-primary"
            }`}
          >
            {activePaidPlan === "business" ? (
              <Crown className="h-6 w-6" />
            ) : hasPendingRequest ? (
              <Clock className="h-6 w-6" />
            ) : isExpired && !isSubActive ? (
              <CircleAlert className="h-6 w-6" />
            ) : (
              <CreditCard className="h-6 w-6" />
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="text-base font-bold text-foreground flex flex-wrap items-center gap-2">
              <span>{t("subscription.current_plan")}</span>
              <span
                className={
                  isExpired && !isSubActive
                    ? "text-red-700"
                    : activePaidPlan === "business"
                      ? "text-amber-700"
                      : "text-primary"
                }
              >
                {currentPlanLabel}
              </span>
              {activePaidPlan === "business" && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                  <ShieldCheck className="h-3 w-3" /> Plano Máximo Ativo
                </span>
              )}
            </h3>

            <p className="text-sm text-muted-foreground">
              {hasPendingRequest && !isSubActive ? (
                <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                  <Clock className="h-3.5 w-3.5" /> Pagamento em análise (
                  {pendingTargetPlan === "business" ? "Plano Business" : "Plano Pro"})
                </span>
              ) : isExpired && !isSubActive ? (
                <span className="inline-flex items-center gap-1 font-semibold text-red-600">
                  <CircleAlert className="h-3.5 w-3.5" /> Período de teste ({trialDays} dias) ou assinatura expirada
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-semibold text-primary">
                  <CheckCircle className="h-3.5 w-3.5" /> Ativo até{" "}
                  {expirationDate?.toLocaleDateString("pt-PT")} ({daysLeft} dias restantes)
                </span>
              )}
            </p>

            {isLegacyProCycle && legacyAccessUntil && (
              <p className="text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 mt-2">
                Como cliente Pro atual, mantém acesso completo ao RH e Contratos (IA) até o fim deste ciclo ({legacyAccessUntil.toLocaleDateString("pt-PT")}). Na próxima renovação será necessário o Plano Business para estes módulos.
              </p>
            )}

            {hasPendingRequest && isSubActive && (
              <p className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2">
                Pedido para o{" "}
                <strong>
                  {pendingTargetPlan === "business" ? "Plano Business" : "Plano Pro"}
                </strong>{" "}
                em validação. O seu acesso atual mantém-se totalmente operacional entretanto!
              </p>
            )}
          </div>

          {/* Card 4: Plano Enterprise (5.000 MT/mês — Stock & Multi-Armazém) */}
          <div className="relative flex flex-col rounded-2xl border-2 border-indigo-500 bg-gradient-to-b from-indigo-50/50 to-card p-6 shadow-elevated md:col-span-3">
            <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-3 py-1 text-xs font-bold text-white shadow-sm">
              <Building2 className="h-3.5 w-3.5" /> Gestão Total · Stock & Multi-Armazém
            </span>

            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <h3 className="text-xl font-extrabold text-foreground">
                  {settings?.enterprise_plan_name || "Plano Enterprise"}
                </h3>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold tabular text-indigo-700">
                    {isLoading ? "..." : formatMzn(enterprisePrice)}
                  </span>
                  <span className="text-xs text-muted-foreground">/mês</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {settings?.enterprise_plan_description ||
                    "Tudo do Business + Gestão Profissional de Stock, Múltiplos Armazéns, Transferências e Abate Automático na Faturação."}
                </p>

                <ul className="mt-3 grid gap-2 sm:grid-cols-2 text-sm text-foreground/90">
                  {enterpriseFeatures.map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle className="h-4 w-4 shrink-0 text-indigo-600 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:w-64 shrink-0">
                {activePaidPlan === "enterprise" && !canRenewCurrentPlan ? (
                  <button
                    disabled
                    className="flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-indigo-400 bg-indigo-100 text-xs font-bold text-indigo-900"
                  >
                    <Building2 className="h-4 w-4" /> Plano Enterprise Ativo ({daysLeft}d)
                  </button>
                ) : activePaidPlan === "enterprise" && canRenewCurrentPlan ? (
                  <button
                    type="button"
                    onClick={() => selectAndScroll("enterprise")}
                    disabled={hasPendingRequest}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 transition disabled:opacity-50"
                  >
                    Renovar Enterprise ({daysLeft}d) <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => selectAndScroll("enterprise")}
                    disabled={hasPendingRequest && !isSubActive}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-indigo-600 text-white text-sm font-bold shadow-soft hover:bg-indigo-700 transition disabled:opacity-50"
                  >
                    {canUpgradeToEnterprise && isSubActive
                      ? "Subir para Enterprise"
                      : "Ativar Plano Enterprise"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Plans Comparison Grid (3 Tiers) */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {/* Card 1: Teste Grátis (7 dias) */}
          <div
            className={`relative flex flex-col rounded-2xl border p-6 shadow-soft bg-card ${
              !isSubActive ? "border-primary/40" : "border-border"
            }`}
          >
            <h3 className="text-xl font-extrabold text-foreground">
              {settings?.free_plan_name || "Teste Grátis"}
            </h3>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-2xl font-extrabold tabular text-foreground">0 MT</span>
              <span className="text-xs text-muted-foreground">/ {trialDays} dias</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {settings?.free_plan_description ||
                "Para experimentar a faturação certificada pela AT."}
            </p>

            <ul className="mt-4 flex-1 space-y-2 text-sm text-muted-foreground">
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                <span>
                  {freeDocsLimit === 0
                    ? "Documentos ilimitados"
                    : `${freeDocsLimit} documentos no mês`}
                </span>
              </li>
              <li className="flex items-start gap-2">
                <CheckCircle className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                <span>Período de teste de {trialDays} dias</span>
              </li>
              <li className="flex items-start gap-2 opacity-60">
                <Lock className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
                <span>Sem Recursos Humanos (RH)</span>
              </li>
              <li className="flex items-start gap-2 opacity-60">
                <Lock className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
                <span>Sem Contratos Jurídicos (IA)</span>
              </li>
            </ul>

            <button
              disabled
              className="mt-6 flex h-11 w-full items-center justify-center rounded-full border border-border bg-muted text-xs font-semibold text-muted-foreground"
            >
              {!isSubActive && !isExpired
                ? `Em teste (${daysLeft}d restantes)`
                : !isSubActive
                  ? "Teste Expirado"
                  : "Plano Inicial"}
            </button>
          </div>

          {/* Card 2: Plano Pro */}
          <div
            className={`relative flex flex-col rounded-2xl border p-6 shadow-soft bg-card ${
              activePaidPlan === "pro"
                ? "border-primary ring-2 ring-primary/15"
                : !canSelectProPlan
                  ? "border-slate-200 bg-slate-50/70 opacity-85"
                  : "border-border"
            }`}
          >
            {!canSelectProPlan && (
              <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-slate-800 px-3 py-1 text-[11px] font-bold text-white">
                <Lock className="h-3 w-3" /> Indisponível para Business
              </span>
            )}

            <h3 className="text-xl font-extrabold text-foreground">
              {settings?.pro_plan_name || "Plano Pro"}
            </h3>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold tabular text-foreground">
                {isLoading ? "..." : formatMzn(proPrice)}
              </span>
              <span className="text-xs text-muted-foreground">/mês</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {settings?.pro_plan_description ||
                "Faturação ilimitada, gestão de stock, cobranças e API."}
            </p>

            <ul className="mt-4 flex-1 space-y-2 text-sm text-muted-foreground">
              {proFeatures.map((f, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
              <li className="flex items-start gap-2 opacity-65">
                <Lock className="h-4 w-4 shrink-0 text-slate-400 mt-0.5" />
                <span>RH e Contratos (IA): apenas Business</span>
              </li>
            </ul>

            {!canSelectProPlan ? (
              <button
                disabled
                className="mt-6 flex h-11 w-full cursor-not-allowed items-center justify-center gap-1.5 rounded-full border border-slate-300 bg-slate-100 text-xs font-semibold text-slate-500"
              >
                <Lock className="h-3.5 w-3.5" /> Plano inferior bloqueado
              </button>
            ) : activePaidPlan === "pro" && !canRenewCurrentPlan ? (
              <button
                disabled
                className="mt-6 flex h-11 w-full items-center justify-center rounded-full border border-primary/30 bg-primary-soft text-xs font-bold text-primary"
              >
                Plano atual ({daysLeft} dias)
              </button>
            ) : activePaidPlan === "pro" && canRenewCurrentPlan ? (
              <button
                type="button"
                onClick={() => selectAndScroll("pro")}
                disabled={hasPendingRequest}
                className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-full border-2 border-primary bg-primary-soft text-primary text-xs font-bold hover:bg-primary hover:text-primary-foreground transition disabled:opacity-50"
              >
                Renovar Pro ({daysLeft}d) <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => selectAndScroll("pro")}
                disabled={hasPendingRequest && !isSubActive}
                className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-slate-900 text-white text-sm font-semibold shadow-soft hover:bg-slate-800 transition disabled:opacity-50"
              >
                Selecionar Pro <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Card 3: Plano Business */}
          <div className="relative flex flex-col rounded-2xl border-2 border-amber-400 bg-gradient-to-b from-amber-50/40 to-card p-6 shadow-elevated">
            <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-amber-500 px-3 py-1 text-xs font-bold text-white shadow-sm">
              <Crown className="h-3.5 w-3.5" /> Mais Completo · Recomendado
            </span>

            <h3 className="text-xl font-extrabold text-foreground">
              {settings?.business_plan_name || "Plano Business"}
            </h3>
            <div className="mt-2 flex items-baseline gap-1">
              <span className="text-2xl font-extrabold tabular text-amber-800">
                {isLoading ? "..." : formatMzn(businessPrice)}
              </span>
              <span className="text-xs text-muted-foreground">/mês</span>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {settings?.business_plan_description ||
                "Todos os recursos do sistema incluindo Recursos Humanos e Contratos (IA)."}
            </p>

            <ul className="mt-4 flex-1 space-y-2 text-sm text-foreground/90">
              {businessFeatures.map((f, i) => (
                <li key={i} className="flex items-start gap-2">
                  <Sparkles className="h-4 w-4 shrink-0 text-amber-600 mt-0.5" />
                  <span>{f}</span>
                </li>
              ))}
            </ul>

            {activePaidPlan === "business" && !canRenewCurrentPlan ? (
              <button
                disabled
                className="mt-6 flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-amber-400 bg-amber-100 text-xs font-bold text-amber-900"
              >
                <Crown className="h-4 w-4" /> Plano Business Ativo ({daysLeft}d)
              </button>
            ) : activePaidPlan === "business" && canRenewCurrentPlan ? (
              <button
                type="button"
                onClick={() => selectAndScroll("business")}
                disabled={hasPendingRequest}
                className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-amber-600 text-white text-sm font-bold hover:bg-amber-700 transition disabled:opacity-50"
              >
                Renovar Business ({daysLeft}d) <ArrowRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => selectAndScroll("business")}
                disabled={hasPendingRequest && !isSubActive}
                className="mt-6 flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary text-primary-foreground text-sm font-bold shadow-soft hover:opacity-95 transition disabled:opacity-50"
              >
                {activePaidPlan === "pro"
                  ? "Subir para Business (Upgrade)"
                  : "Ativar Plano Business"}
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Card 4: Plano Enterprise (5.000 MT/mês — Stock & Multi-Armazém) */}
          <div className="relative flex flex-col rounded-2xl border-2 border-indigo-500 bg-gradient-to-b from-indigo-50/50 to-card p-6 shadow-elevated md:col-span-3">
            <span className="absolute -top-3 left-4 inline-flex items-center gap-1 rounded-full bg-indigo-600 px-3 py-1 text-xs font-bold text-white shadow-sm">
              <Building2 className="h-3.5 w-3.5" /> Gestão Total · Stock & Multi-Armazém
            </span>

            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
              <div className="space-y-2 max-w-2xl">
                <h3 className="text-xl font-extrabold text-foreground">
                  {settings?.enterprise_plan_name || "Plano Enterprise"}
                </h3>
                <div className="flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold tabular text-indigo-700">
                    {isLoading ? "..." : formatMzn(enterprisePrice)}
                  </span>
                  <span className="text-xs text-muted-foreground">/mês</span>
                </div>
                <p className="text-xs text-muted-foreground">
                  {settings?.enterprise_plan_description ||
                    "Tudo do Business + Gestão Profissional de Stock, Múltiplos Armazéns, Transferências e Abate Automático na Faturação."}
                </p>

                <ul className="mt-3 grid gap-2 sm:grid-cols-2 text-sm text-foreground/90">
                  {enterpriseFeatures.map((f, i) => (
                    <li key={i} className="flex items-start gap-2">
                      <CheckCircle className="h-4 w-4 shrink-0 text-indigo-600 mt-0.5" />
                      <span>{f}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="lg:w-64 shrink-0">
                {activePaidPlan === "enterprise" && !canRenewCurrentPlan ? (
                  <button
                    disabled
                    className="flex h-11 w-full items-center justify-center gap-1.5 rounded-full border border-indigo-400 bg-indigo-100 text-xs font-bold text-indigo-900"
                  >
                    <Building2 className="h-4 w-4" /> Plano Enterprise Ativo ({daysLeft}d)
                  </button>
                ) : activePaidPlan === "enterprise" && canRenewCurrentPlan ? (
                  <button
                    type="button"
                    onClick={() => selectAndScroll("enterprise")}
                    disabled={hasPendingRequest}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-indigo-600 text-white text-sm font-bold hover:bg-indigo-700 transition disabled:opacity-50"
                  >
                    Renovar Enterprise ({daysLeft}d) <ArrowRight className="h-4 w-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => selectAndScroll("enterprise")}
                    disabled={hasPendingRequest && !isSubActive}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-indigo-600 text-white text-sm font-bold shadow-soft hover:bg-indigo-700 transition disabled:opacity-50"
                  >
                    {canUpgradeToEnterprise && isSubActive
                      ? "Subir para Enterprise"
                      : "Ativar Plano Enterprise"}
                    <ArrowRight className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Upload Payment Proof Section */}
        {showPaymentSection && (
          <div
            ref={uploadSectionRef}
            className="rounded-2xl border border-border bg-card shadow-soft overflow-hidden mt-8 scroll-mt-24"
          >
            <div className="bg-slate-50 p-6 border-b border-border space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-foreground">
                    {t("subscription.payment_instructions")}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Escolha o plano pretendido, efetue a transferência do valor correspondente e envie o comprovativo abaixo.
                  </p>
                </div>

                <div className="inline-flex rounded-xl border border-border bg-white p-1 gap-1 self-start">
                  {canSelectProPlan && (
                    <button
                      type="button"
                      onClick={() => setSelectedPlan("pro")}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition ${
                        selectedPlan === "pro"
                          ? "bg-slate-900 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      Pro · {formatMzn(proPrice)}
                    </button>
                  )}
                  {canSelectBusinessPlan && (
                    <button
                      type="button"
                      onClick={() => setSelectedPlan("business")}
                      className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition inline-flex items-center gap-1 ${
                        selectedPlan === "business"
                          ? "bg-amber-600 text-white shadow-xs"
                          : "text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      <Crown className="h-3.5 w-3.5" />
                      Business · {formatMzn(businessPrice)}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedPlan("enterprise")}
                    className={`rounded-lg px-3.5 py-1.5 text-xs font-bold transition inline-flex items-center gap-1 ${
                      selectedPlan === "enterprise"
                        ? "bg-indigo-600 text-white shadow-xs"
                        : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    Enterprise · {formatMzn(enterprisePrice)}
                  </button>
                </div>
              </div>

              <div className="grid gap-6 sm:grid-cols-2 md:grid-cols-3">
                {(settings?.mpesa_number || settings?.mpesa_name) && (
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-lg bg-red-100 p-2 text-red-600">
                      <Banknote className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-slate-900">M-Pesa</h4>
                      <div className="mt-1 space-y-1 text-sm text-slate-600">
                        {settings.mpesa_number && (
                          <p>
                            Número: <span className="font-medium text-slate-900">{settings.mpesa_number}</span>
                          </p>
                        )}
                        {settings.mpesa_name && (
                          <p>
                            Nome: <span className="font-medium text-slate-900">{settings.mpesa_name}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {(settings?.emola_number || settings?.emola_name) && (
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-lg bg-orange-100 p-2 text-orange-600">
                      <Banknote className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-slate-900">e-Mola</h4>
                      <div className="mt-1 space-y-1 text-sm text-slate-600">
                        {settings.emola_number && (
                          <p>
                            Número: <span className="font-medium text-slate-900">{settings.emola_number}</span>
                          </p>
                        )}
                        {settings.emola_name && (
                          <p>
                            Nome: <span className="font-medium text-slate-900">{settings.emola_name}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}

                {(settings?.bank_account || settings?.bank_nib) && (
                  <div className="flex items-start gap-3">
                    <div className="mt-0.5 rounded-lg bg-blue-100 p-2 text-blue-600">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div>
                      <h4 className="font-semibold text-slate-900">
                        {settings.bank_name || t("subscription.bank_transfer")}
                      </h4>
                      <div className="mt-1 space-y-1 text-sm text-slate-600">
                        {settings.bank_account && (
                          <p>
                            Conta: <span className="font-medium text-slate-900">{settings.bank_account}</span>
                          </p>
                        )}
                        {settings.bank_nib && (
                          <p>
                            NIB: <span className="font-medium text-slate-900">{settings.bank_nib}</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            <div className="p-6">
              {hasPendingRequest ? (
                <div className="flex flex-col items-center justify-center p-8 text-center bg-amber-50 rounded-xl border border-amber-100">
                  <div className="w-16 h-16 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mb-4">
                    <Clock className="h-8 w-8" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">
                    {t("subscription.receipt_in_analysis")}
                  </h3>
                  <p className="mt-2 max-w-md text-slate-600 text-sm">
                    Recebemos o seu comprovativo para o{" "}
                    <strong>
                      {pendingTargetPlan === "business" ? "Plano Business" : "Plano Pro"}
                    </strong>{" "}
                    e estamos a validar.{" "}
                    {isSubActive
                      ? "O seu plano atual mantém-se ativo enquanto o upgrade é aprovado."
                      : "A ativação será feita brevemente com notificação automática."}
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  <div>
                    <h3 className="text-base font-bold text-foreground">
                      Enviar comprovativo —{" "}
                      <span className="text-primary">
                        {selectedPlan === "business"
                          ? `Plano Business (${formatMzn(businessPrice)})`
                          : `Plano Pro (${formatMzn(proPrice)})`}
                      </span>
                    </h3>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {activePaidPlan === "pro" && selectedPlan === "business" && canUpgradeToBusiness
                        ? "Ao subir para Business terá acesso imediato após aprovação ao RH e Contratos (IA), sem interrupção no serviço."
                        : "Após efetuar o pagamento do valor exato, anexe o talão para ativação por 30 dias."}
                    </p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                    <div className="space-y-3">
                      <label className="text-sm font-semibold text-slate-700">
                        {t("subscription.receipt_label")}
                      </label>
                      <label className="relative flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-border bg-slate-50 px-6 py-4 text-sm font-semibold text-muted-foreground transition hover:border-primary hover:text-primary hover:bg-primary-soft/10 w-full">
                        <Upload className="h-5 w-5" />
                        {file ? file.name : t("subscription.click_to_attach")}
                        <input
                          type="file"
                          accept="image/png, image/jpeg, application/pdf"
                          className="sr-only"
                          onChange={(e) => setFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>

                    <div className="space-y-3">
                      <label className="text-sm font-semibold text-slate-700">
                        {t("subscription.additional_notes")}
                      </label>
                      <textarea
                        placeholder={t("subscription.notes_placeholder")}
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        className="w-full h-[60px] rounded-xl border border-border bg-background px-3 py-2 text-sm focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20 resize-none"
                      />
                    </div>
                  </div>

                  <div className="pt-4 border-t border-border flex justify-end">
                    <button
                      onClick={() => submitReceipt.mutate()}
                      disabled={submitReceipt.isPending || !file}
                      className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-primary px-8 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition"
                    >
                      {submitReceipt.isPending ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        `Enviar para Aprovação (${
                          selectedPlan === "enterprise"
                            ? "Enterprise"
                            : selectedPlan === "business"
                              ? "Business"
                              : "Pro"
                        })`
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
