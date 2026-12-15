import { Check, Crown, Radio, X } from "lucide-react";
import { Link } from "@tanstack/react-router";
import FlameWrap from "@/components/ui/flame-wrap";
import { useSystemSettings } from "@/hooks/use-system-settings";
import {
  DEFAULT_BUSINESS_FEATURES,
  DEFAULT_BUSINESS_PRICE,
  DEFAULT_PRO_FEATURES,
  DEFAULT_PRO_PRICE,
  DEFAULT_TRIAL_DAYS,
  formatMzn,
  normalizeFeatureList,
} from "@/lib/plans";

export function PricingSection() {
  const { data: settings, isLoading: isSettingsLoading } = useSystemSettings();

  const trialDays =
    typeof settings?.trial_days === "number" ? settings.trial_days : DEFAULT_TRIAL_DAYS;
  const freeDocsLimit =
    typeof settings?.free_plan_docs_limit === "number" ? settings.free_plan_docs_limit : 5;
  const proPrice = Number(settings?.pro_price) || DEFAULT_PRO_PRICE;
  const businessPrice = Number(settings?.business_price) || DEFAULT_BUSINESS_PRICE;

  const proFeatures = normalizeFeatureList(
    settings?.pro_plan_features,
    DEFAULT_PRO_FEATURES,
  );
  const businessFeatures = normalizeFeatureList(
    settings?.business_plan_features,
    DEFAULT_BUSINESS_FEATURES,
  );

  const plans = [
    {
      key: "free",
      name: settings?.free_plan_name || "Teste Grátis",
      price: "0 MT",
      period: trialDays > 0 ? `/ ${trialDays} dias` : "/ teste limitado",
      description:
        settings?.free_plan_description ||
        "Ideal para testar a faturação certificada pela AT sem compromisso.",
      features: [
        {
          name:
            freeDocsLimit === 0
              ? "Documentos ilimitados durante o teste"
              : `Até ${freeDocsLimit} documentos no período`,
          included: true,
        },
        { name: `Validade de teste de ${trialDays} dias`, included: true },
        { name: "Documentos em PDF e Certificação AT", included: true },
        { name: "Gestão básica de clientes e artigos", included: true },
        { name: "Recursos Humanos & Folha Salarial", included: false },
        { name: "Contratos Jurídicos com IA", included: false },
      ],
      cta: `Testar Grátis (${trialDays} dias)`,
      highlighted: false,
      tierBadge: null as string | null,
    },
    {
      key: "pro",
      name: settings?.pro_plan_name || "Plano Pro",
      price: isSettingsLoading ? "..." : formatMzn(proPrice),
      period: "/mês",
      description:
        settings?.pro_plan_description ||
        "A solução completa de faturação, stock, pagamentos e API para empresas.",
      features: [
        ...proFeatures.map((name) => ({ name, included: true })),
        { name: "Recursos Humanos & Google Sheets", included: false },
        { name: "Contratos Jurídicos (IA)", included: false },
      ],
      cta: "Escolher Plano Pro",
      highlighted: false,
      tierBadge: "Faturação & API",
    },
    {
      key: "business",
      name: settings?.business_plan_name || "Plano Business",
      price: isSettingsLoading ? "..." : formatMzn(businessPrice),
      period: "/mês",
      description:
        settings?.business_plan_description ||
        "Gestão empresarial máxima com Recursos Humanos, Contratos IA e ferramentas exclusivas.",
      features: businessFeatures.map((name) => ({ name, included: true })),
      cta: "Ativar Plano Business",
      highlighted: true,
      tierBadge: "Mais Completo",
    },
  ];

  return (
    <section id="precos" className="py-24 bg-background">
      <div className="mx-auto max-w-6xl px-6">
        <div className="text-center max-w-3xl mx-auto mb-14">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary mb-3">
            <Radio className="h-3.5 w-3.5" /> Planos Transparentes · {trialDays} Dias Grátis
          </span>
          <h2 className="text-3xl font-extrabold text-foreground sm:text-4xl">
            Escolha o plano ideal para o crescimento da sua empresa
          </h2>
          <p className="mt-4 text-base sm:text-lg text-muted-foreground">
            Comece com {trialDays} dias de teste gratuito. Evolua do Plano Pro para o Plano Business a qualquer momento com total segurança.
          </p>
        </div>

        <div className="grid gap-7 lg:grid-cols-3 items-stretch">
          {plans.map((p) => {
            const cardContent = (
              <div
                className={`relative flex flex-col rounded-3xl p-7 sm:p-8 h-full shadow-xl ${
                  p.highlighted
                    ? "bg-primary text-primary-foreground ring-4 ring-primary/20"
                    : "bg-card border border-border"
                }`}
              >
                {p.tierBadge && (
                  <div
                    className={`absolute -top-3.5 left-0 right-0 mx-auto w-fit rounded-full px-3.5 py-1 text-xs font-bold uppercase tracking-wider shadow-sm inline-flex items-center gap-1 ${
                      p.highlighted
                        ? "bg-amber-500 text-white"
                        : "bg-slate-900 text-white"
                    }`}
                  >
                    {p.highlighted && <Crown className="h-3.5 w-3.5" />}
                    {p.tierBadge}
                  </div>
                )}

                <div className="mb-6">
                  <h3
                    className={`text-xl font-bold ${
                      p.highlighted ? "text-primary-foreground" : "text-foreground"
                    }`}
                  >
                    {p.name}
                  </h3>
                  <p
                    className={`mt-2 text-sm ${
                      p.highlighted ? "text-primary-foreground/85" : "text-muted-foreground"
                    }`}
                  >
                    {p.description}
                  </p>
                  <div className="mt-6 flex items-baseline gap-1.5">
                    <span className="text-3xl sm:text-4xl font-extrabold tabular-nums tracking-tight">
                      {p.price}
                    </span>
                    <span
                      className={`text-sm font-medium ${
                        p.highlighted ? "text-primary-foreground/75" : "text-muted-foreground"
                      }`}
                    >
                      {p.period}
                    </span>
                  </div>
                </div>

                <ul className="flex-1 space-y-3 mb-8">
                  {p.features.map((f, j) => (
                    <li key={j} className="flex items-start gap-2.5">
                      {f.included ? (
                        <Check
                          className={`h-4 w-4 mt-0.5 shrink-0 ${
                            p.highlighted ? "text-primary-foreground" : "text-primary"
                          }`}
                        />
                      ) : (
                        <X
                          className={`h-4 w-4 mt-0.5 shrink-0 ${
                            p.highlighted ? "text-primary-foreground/40" : "text-muted-foreground/45"
                          }`}
                        />
                      )}
                      <span
                        className={`text-sm leading-snug ${
                          f.included
                            ? p.highlighted
                              ? "text-primary-foreground"
                              : "text-foreground"
                            : p.highlighted
                              ? "text-primary-foreground/60"
                              : "text-muted-foreground line-through/60"
                        }`}
                      >
                        {f.name}
                      </span>
                    </li>
                  ))}
                </ul>

                <Link
                  to="/painel/assinatura"
                  className={`flex h-12 w-full items-center justify-center rounded-xl text-sm font-bold shadow-sm transition-all hover:opacity-95 z-10 ${
                    p.highlighted
                      ? "bg-white text-primary hover:bg-gray-50"
                      : "bg-primary text-primary-foreground hover:bg-primary/90"
                  }`}
                >
                  {p.cta}
                </Link>
              </div>
            );

            return p.highlighted ? (
              <FlameWrap
                key={p.key}
                color={[0.05, 0.7, 0.45]}
                radius={24}
                intensity={0.7}
                height={150}
                spread={20}
                className="h-full"
              >
                {cardContent}
              </FlameWrap>
            ) : (
              <div key={p.key} className="h-full">
                {cardContent}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
