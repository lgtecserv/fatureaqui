// ============================================================
// FatureAqui — Centralized Dual-Plan Logic, Modules & Guards
// ============================================================

export type PlanTier = "free" | "pro" | "business" | "enterprise";
export type PaidPlanTier = "pro" | "business" | "enterprise";
export type BusinessModuleKey = "hr" | "contracts_ai" | "finance" | "stock_warehouses" | (string & {});

export interface BusinessModuleMeta {
  key: BusinessModuleKey;
  label: string;
  description: string;
}

export const BUSINESS_MODULE_CATALOG: BusinessModuleMeta[] = [
  {
    key: "hr",
    label: "Recursos Humanos (RH)",
    description:
      "Gestão de colaboradores, folha salarial, INSS, férias/faltas, perfil exclusivo com PIN e sincronização bidirecional Excel / Google Sheets.",
  },
  {
    key: "contracts_ai",
    label: "Contratos & Acordos (IA)",
    description:
      "Assistente jurídico moçambicano (Lei n.º 13/2023) com entrevista interativa, PDF 4K e exportação Word (.docx).",
  },
  {
    key: "finance",
    label: "Departamento de Finanças & Estado",
    description:
      "Fluxo de caixa, despesas com IVA dedutível/retenções e geração automática de mapas fiscais para AT/INSS (IVA, ISPC, IRPS, INSS) com perfil opcional.",
  },
];

export const DEFAULT_PRO_PRICE = 599;
export const DEFAULT_BUSINESS_PRICE = 1500;
export const DEFAULT_ENTERPRISE_PRICE = 5000;
export const DEFAULT_TRIAL_DAYS = 7;

export const DEFAULT_PRO_FEATURES: string[] = [
  "Documentos e faturas ilimitadas",
  "Todos os 7 tipos de documentos fiscais (AT)",
  "Gestão de clientes, fornecedores e compras",
  "Armazéns, stock e lotes com alertas",
  "Agenda de cobranças, pagamentos e lembretes",
  "Modelos de fatura premium e PDF 4K",
  "Chaves de API, Webhooks e suporte prioritário",
];

export const DEFAULT_BUSINESS_FEATURES: string[] = [
  "Tudo incluído no Plano Pro",
  "Módulo completo de Recursos Humanos (RH)",
  "Folha salarial, férias, faltas, INSS e alertas",
  "Perfil exclusivo de RH com e-mail, senha e PIN",
  "Importação Excel & Google Sheets bidirecional",
  "Contratos & Acordos jurídicos com IA (PDF/Word)",
  "Suporte VIP e futuras funções empresariais",
];

export const DEFAULT_ENTERPRISE_FEATURES: string[] = [
  "Tudo incluído nos Planos Pro e Business",
  "Gestão completa de múltiplos armazéns",
  "Controlo profissional de stock de produtos em tempo real",
  "Abate automático de stock ao emitir Faturas (FT) e Vendas (VD)",
  "Reposição automática ao anular faturas ou emitir Notas de Crédito",
  "Transferências atómicas entre armazéns e alertas de stock mínimo",
  "Histórico auditável (Kardex) de entradas, saídas e ajustes",
];

export interface SystemSettings {
  id: string;
  pro_price: number;
  business_price: number;
  enterprise_price?: number | null;
  free_plan_name?: string | null;
  free_plan_description?: string | null;
  pro_plan_name?: string | null;
  pro_plan_description?: string | null;
  business_plan_name?: string | null;
  business_plan_description?: string | null;
  enterprise_plan_name?: string | null;
  enterprise_plan_description?: string | null;
  pro_plan_features?: string[] | null;
  business_plan_features?: string[] | null;
  enterprise_plan_features?: string[] | null;
  business_modules?: string[] | null;
  mpesa_number?: string | null;
  mpesa_name?: string | null;
  emola_number?: string | null;
  emola_name?: string | null;
  bank_nib?: string | null;
  bank_name?: string | null;
  bank_account?: string | null;
  app_name?: string | null;
  support_email?: string | null;
  support_phone?: string | null;
  free_plan_docs_limit?: number | null;
  trial_days?: number | null;
  default_tax_rate?: number | null;
  currency?: string | null;
  maintenance_mode?: boolean | null;
  terms_url?: string | null;
  privacy_url?: string | null;
  updated_at?: string | null;
}

export interface CompanySubscription {
  id?: string;
  user_id?: string;
  plan_type?: string | null;
  status?: string | null;
  valid_until?: string | null;
  receipt_url?: string | null;
  notes?: string | null;
  legacy_full_access_until?: string | null;
  has_ever_activated_business?: boolean | null;
  has_ever_activated_enterprise?: boolean | null;
  requested_plan_type?: string | null;
  pending_receipt_url?: string | null;
  pending_notes?: string | null;
  pending_requested_at?: string | null;
  last_rejection_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface CompanyLike {
  id?: string;
  user_id?: string;
  created_at?: string | null;
  trial_days_override?: number | null;
}

export interface PlanAccessSummary {
  effectivePlan: "enterprise" | "business" | "pro" | "trial" | "free_expired";
  activePaidPlan: PaidPlanTier | null;
  rawPlanType: PlanTier;
  isSubActive: boolean;
  isTrialActive: boolean;
  isExpired: boolean;
  /** True for active Pro, active Business, active Enterprise, or active Trial */
  isProOrHigher: boolean;
  /** True for active Business, active Enterprise, OR active legacy Pro within its initial paid cycle */
  hasBusinessAccess: boolean;
  /** True ONLY for active Enterprise (5.000 MT/mês) — unlocks Multi-Warehouse & Stock Management */
  hasEnterpriseAccess: boolean;
  /** True when active Pro still enjoys grandfathered full access until legacy_full_access_until */
  isLegacyProCycle: boolean;
  legacyAccessUntil: Date | null;
  /** True when account is currently/previously activated on Business or Enterprise */
  isOnBusinessPlan: boolean;
  /** True when account is currently/previously activated on Enterprise */
  isOnEnterprisePlan: boolean;
  canSelectProPlan: boolean;
  canSelectBusinessPlan: boolean;
  canUpgradeToBusiness: boolean;
  canUpgradeToEnterprise: boolean;
  canRenewCurrentPlan: boolean;
  hasPendingRequest: boolean;
  pendingTargetPlan: PaidPlanTier | null;
  trialDays: number;
  proPrice: number;
  businessPrice: number;
  enterprisePrice: number;
  freeDocsLimit: number;
  daysLeft: number;
  expirationDate: Date | null;
  businessModules: string[];
  hasBusinessModule: (moduleKey: BusinessModuleKey) => boolean;
}

export function normalizePlanTier(planType?: string | null): PlanTier {
  const clean = String(planType || "free").trim().toLowerCase();
  if (clean === "enterprise") return "enterprise";
  if (clean === "business") return "business";
  if (clean === "pro") return "pro";
  return "free";
}

export function normalizeFeatureList(raw: unknown, fallback: string[]): string[] {
  if (Array.isArray(raw)) {
    const cleaned = raw
      .map((item) => String(item ?? "").trim())
      .filter(Boolean);
    return cleaned.length > 0 ? cleaned : fallback;
  }
  if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        const cleaned = parsed
          .map((item) => String(item ?? "").trim())
          .filter(Boolean);
        if (cleaned.length > 0) return cleaned;
      }
    } catch {
      const lines = raw
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (lines.length > 0) return lines;
    }
  }
  return fallback;
}

export function formatMzn(value: number | null | undefined, suffix = " MT"): string {
  const num = Number(value ?? 0);
  if (!Number.isFinite(num)) return `0${suffix}`;
  return `${new Intl.NumberFormat("pt-MZ").format(num)}${suffix}`;
}

export function isActiveSubscriptionRecord(
  subscription?: CompanySubscription | null,
  now: Date = new Date(),
): boolean {
  if (!subscription) return false;
  const status = String(subscription.status || "").trim().toLowerCase();
  if (status !== "ativo" && status !== "active") return false;
  const tier = normalizePlanTier(subscription.plan_type);
  if (tier !== "pro" && tier !== "business" && tier !== "enterprise") return false;
  if (!subscription.valid_until) return false;
  const validUntil = new Date(subscription.valid_until);
  return !Number.isNaN(validUntil.getTime()) && now <= validUntil;
}

export function computePlanAccess(
  company?: CompanyLike | null,
  subscription?: CompanySubscription | null,
  settings?: Partial<SystemSettings> | null,
  now: Date = new Date(),
): PlanAccessSummary {
  const settingsTrialDays =
    typeof settings?.trial_days === "number" && Number.isFinite(settings.trial_days)
      ? Math.max(0, settings.trial_days)
      : DEFAULT_TRIAL_DAYS;
  const trialDays =
    typeof company?.trial_days_override === "number" &&
    Number.isFinite(company.trial_days_override)
      ? Math.max(0, company.trial_days_override)
      : settingsTrialDays;
  const proPrice =
    Number(settings?.pro_price) > 0 ? Number(settings?.pro_price) : DEFAULT_PRO_PRICE;
  const businessPrice =
    Number(settings?.business_price) > 0
      ? Number(settings?.business_price)
      : DEFAULT_BUSINESS_PRICE;
  const enterprisePrice =
    Number(settings?.enterprise_price) > 0
      ? Number(settings?.enterprise_price)
      : DEFAULT_ENTERPRISE_PRICE;
  const freeDocsLimit =
    typeof settings?.free_plan_docs_limit === "number" &&
    Number.isFinite(settings.free_plan_docs_limit)
      ? Math.max(0, settings.free_plan_docs_limit)
      : 5;

  const businessModules = normalizeFeatureList(
    settings?.business_modules,
    ["hr", "contracts_ai", "finance"],
  );

  const rawPlanType = normalizePlanTier(subscription?.plan_type);
  const validUntil = subscription?.valid_until ? new Date(subscription.valid_until) : null;
  const isSubActive = isActiveSubscriptionRecord(subscription, now);
  const activePaidPlan: PaidPlanTier | null = isSubActive
    ? rawPlanType === "enterprise"
      ? "enterprise"
      : rawPlanType === "business"
        ? "business"
        : "pro"
    : null;

  const legacyDate = subscription?.legacy_full_access_until
    ? new Date(subscription.legacy_full_access_until)
    : null;
  const isLegacyProCycle = Boolean(
    activePaidPlan === "pro" &&
      legacyDate &&
      !Number.isNaN(legacyDate.getTime()) &&
      now <= legacyDate,
  );

  let trialExpiration: Date | null = null;
  if (company?.created_at) {
    const created = new Date(company.created_at);
    if (!Number.isNaN(created.getTime())) {
      trialExpiration = new Date(created.getTime());
      trialExpiration.setDate(trialExpiration.getDate() + trialDays);
    }
  }

  const isTrialActive = Boolean(
    !isSubActive &&
      trialDays > 0 &&
      trialExpiration &&
      now <= trialExpiration,
  );

  const isExpired = !isSubActive && !isTrialActive;
  const isProOrHigher = isSubActive || isTrialActive;

  // Enterprise inherits full Business + Pro access plus exclusive Multi-Warehouse & Stock Engine.
  const hasEnterpriseAccess = activePaidPlan === "enterprise";
  const hasBusinessAccess =
    activePaidPlan === "enterprise" || activePaidPlan === "business" || isLegacyProCycle;

  const isOnEnterprisePlan = Boolean(
    activePaidPlan === "enterprise" ||
      subscription?.has_ever_activated_enterprise === true ||
      (rawPlanType === "enterprise" &&
        (String(subscription?.status || "").toLowerCase() === "ativo" ||
          String(subscription?.status || "").toLowerCase() === "active")),
  );

  const isOnBusinessPlan = Boolean(
    isOnEnterprisePlan ||
      activePaidPlan === "business" ||
      subscription?.has_ever_activated_business === true ||
      (rawPlanType === "business" &&
        (String(subscription?.status || "").toLowerCase() === "ativo" ||
          String(subscription?.status || "").toLowerCase() === "active")),
  );

  const canSelectProPlan = !isOnBusinessPlan && !isOnEnterprisePlan;
  const canSelectBusinessPlan = !isOnEnterprisePlan;
  const canUpgradeToBusiness =
    activePaidPlan !== "business" && activePaidPlan !== "enterprise" && !isOnEnterprisePlan;
  const canUpgradeToEnterprise = activePaidPlan !== "enterprise";

  const statusLower = String(subscription?.status || "").trim().toLowerCase();
  const reqPlan = subscription?.requested_plan_type
    ? normalizePlanTier(subscription.requested_plan_type)
    : null;
  const hasPendingRequest = Boolean(
    statusLower === "pendente" ||
      statusLower === "pending" ||
      reqPlan === "pro" ||
      reqPlan === "business" ||
      reqPlan === "enterprise",
  );

  let pendingTargetPlan: PaidPlanTier | null = null;
  if (reqPlan === "enterprise" || reqPlan === "business" || reqPlan === "pro") {
    pendingTargetPlan = reqPlan;
  } else if (statusLower === "pendente" || statusLower === "pending") {
    pendingTargetPlan =
      rawPlanType === "enterprise"
        ? "enterprise"
        : rawPlanType === "business"
          ? "business"
          : "pro";
  }

  const expirationDate = isSubActive ? validUntil : trialExpiration;
  const daysLeft = expirationDate
    ? Math.max(0, Math.ceil((expirationDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)))
    : 0;
  const canRenewCurrentPlan = isSubActive && daysLeft <= 5;

  const effectivePlan: PlanAccessSummary["effectivePlan"] =
    activePaidPlan === "enterprise"
      ? "enterprise"
      : activePaidPlan === "business"
        ? "business"
        : activePaidPlan === "pro"
          ? "pro"
          : isTrialActive
            ? "trial"
            : "free_expired";

  return {
    effectivePlan,
    activePaidPlan,
    rawPlanType,
    isSubActive,
    isTrialActive,
    isExpired,
    isProOrHigher,
    hasBusinessAccess,
    hasEnterpriseAccess,
    isLegacyProCycle,
    legacyAccessUntil: isLegacyProCycle ? legacyDate : null,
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
    businessModules,
    hasBusinessModule: (moduleKey: BusinessModuleKey) => {
      if (moduleKey === "stock_warehouses") return hasEnterpriseAccess;
      if (hasBusinessAccess && businessModules.includes(moduleKey)) return true;
      if (hasBusinessAccess) return true;
      return false;
    },
  };
}
