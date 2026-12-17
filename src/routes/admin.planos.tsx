import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import {
  Loader2,
  Save,
  CreditCard,
  Building2,
  Banknote,
  Crown,
  Clock,
  Plus,
  Trash2,
  Sparkles,
  Radio,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { SYSTEM_SETTINGS_ID, useSystemSettings } from "@/hooks/use-system-settings";
import {
  BUSINESS_MODULE_CATALOG,
  DEFAULT_BUSINESS_FEATURES,
  DEFAULT_BUSINESS_PRICE,
  DEFAULT_ENTERPRISE_FEATURES,
  DEFAULT_ENTERPRISE_PRICE,
  DEFAULT_PRO_FEATURES,
  DEFAULT_PRO_PRICE,
  DEFAULT_TRIAL_DAYS,
  normalizeFeatureList,
} from "@/lib/plans";

export const Route = createFileRoute("/admin/planos")({
  component: AdminPlanosPage,
});

interface AdminPlansFormState {
  pro_price: number;
  business_price: number;
  enterprise_price: number;
  trial_days: number;
  free_plan_docs_limit: number;
  free_plan_name: string;
  free_plan_description: string;
  pro_plan_name: string;
  pro_plan_description: string;
  pro_plan_features: string[];
  business_plan_name: string;
  business_plan_description: string;
  business_plan_features: string[];
  enterprise_plan_name: string;
  enterprise_plan_description: string;
  enterprise_plan_features: string[];
  business_modules: string[];
  mpesa_number: string;
  mpesa_name: string;
  emola_number: string;
  emola_name: string;
  bank_nib: string;
  bank_name: string;
  bank_account: string;
}

function AdminPlanosPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  const { data: settings, isLoading } = useSystemSettings();

  const [formData, setFormData] = useState<AdminPlansFormState>({
    pro_price: DEFAULT_PRO_PRICE,
    business_price: DEFAULT_BUSINESS_PRICE,
    enterprise_price: DEFAULT_ENTERPRISE_PRICE,
    trial_days: DEFAULT_TRIAL_DAYS,
    free_plan_docs_limit: 5,
    free_plan_name: "Teste Grátis",
    free_plan_description:
      "Experimente a faturação certificada pela AT e a gestão essencial do seu negócio.",
    pro_plan_name: "Plano Pro",
    pro_plan_description:
      "Faturação ilimitada, agenda de cobranças e API para empresas em crescimento.",
    pro_plan_features: DEFAULT_PRO_FEATURES,
    business_plan_name: "Plano Business",
    business_plan_description:
      "Gestão empresarial completa com Recursos Humanos, Finanças e Contratos Jurídicos (IA).",
    business_plan_features: DEFAULT_BUSINESS_FEATURES,
    enterprise_plan_name: "Plano Enterprise",
    enterprise_plan_description:
      "Gestão total: tudo do Business + Controlo Profissional de Stock, Multi-Armazém e Abate Automático na Faturação.",
    enterprise_plan_features: DEFAULT_ENTERPRISE_FEATURES,
    business_modules: ["hr", "contracts_ai", "finance"],
    mpesa_number: "",
    mpesa_name: "",
    emola_number: "",
    emola_name: "",
    bank_nib: "",
    bank_name: "",
    bank_account: "",
  });

  useEffect(() => {
    if (!settings) return;
    setFormData({
      pro_price: Number(settings.pro_price) || DEFAULT_PRO_PRICE,
      business_price: Number(settings.business_price) || DEFAULT_BUSINESS_PRICE,
      enterprise_price: Number(settings.enterprise_price) || DEFAULT_ENTERPRISE_PRICE,
      trial_days:
        typeof settings.trial_days === "number" ? settings.trial_days : DEFAULT_TRIAL_DAYS,
      free_plan_docs_limit:
        typeof settings.free_plan_docs_limit === "number" ? settings.free_plan_docs_limit : 5,
      free_plan_name: settings.free_plan_name || "Teste Grátis",
      free_plan_description:
        settings.free_plan_description ||
        "Experimente a faturação certificada pela AT e a gestão essencial do seu negócio.",
      pro_plan_name: settings.pro_plan_name || "Plano Pro",
      pro_plan_description:
        settings.pro_plan_description ||
        "Faturação ilimitada, agenda de cobranças e API para empresas em crescimento.",
      pro_plan_features: normalizeFeatureList(settings.pro_plan_features, DEFAULT_PRO_FEATURES),
      business_plan_name: settings.business_plan_name || "Plano Business",
      business_plan_description:
        settings.business_plan_description ||
        "Gestão empresarial completa com Recursos Humanos, Finanças e Contratos Jurídicos (IA).",
      business_plan_features: normalizeFeatureList(
        settings.business_plan_features,
        DEFAULT_BUSINESS_FEATURES,
      ),
      enterprise_plan_name: settings.enterprise_plan_name || "Plano Enterprise",
      enterprise_plan_description:
        settings.enterprise_plan_description ||
        "Gestão total: tudo do Business + Controlo Profissional de Stock, Multi-Armazém e Abate Automático na Faturação.",
      enterprise_plan_features: normalizeFeatureList(
        settings.enterprise_plan_features,
        DEFAULT_ENTERPRISE_FEATURES,
      ),
      business_modules: normalizeFeatureList(settings.business_modules, [
        "hr",
        "contracts_ai",
        "finance",
      ]),
      mpesa_number: settings.mpesa_number || "",
      mpesa_name: settings.mpesa_name || "",
      emola_number: settings.emola_number || "",
      emola_name: settings.emola_name || "",
      bank_nib: settings.bank_nib || "",
      bank_name: settings.bank_name || "",
      bank_account: settings.bank_account || "",
    });
  }, [settings]);

  const updateMutation = useMutation({
    mutationFn: async (data: AdminPlansFormState) => {
      const payload = {
        pro_price: data.pro_price,
        business_price: data.business_price,
        enterprise_price: data.enterprise_price,
        trial_days: Math.max(0, Math.floor(data.trial_days)),
        free_plan_docs_limit: Math.max(0, Math.floor(data.free_plan_docs_limit)),
        free_plan_name: data.free_plan_name.trim() || "Teste Grátis",
        free_plan_description: data.free_plan_description.trim(),
        pro_plan_name: data.pro_plan_name.trim() || "Plano Pro",
        pro_plan_description: data.pro_plan_description.trim(),
        pro_plan_features: data.pro_plan_features.map((s) => s.trim()).filter(Boolean),
        business_plan_name: data.business_plan_name.trim() || "Plano Business",
        business_plan_description: data.business_plan_description.trim(),
        business_plan_features: data.business_plan_features.map((s) => s.trim()).filter(Boolean),
        enterprise_plan_name: data.enterprise_plan_name.trim() || "Plano Enterprise",
        enterprise_plan_description: data.enterprise_plan_description.trim(),
        enterprise_plan_features: data.enterprise_plan_features.map((s) => s.trim()).filter(Boolean),
        business_modules: data.business_modules,
        mpesa_number: data.mpesa_number,
        mpesa_name: data.mpesa_name,
        emola_number: data.emola_number,
        emola_name: data.emola_name,
        bank_nib: data.bank_nib,
        bank_name: data.bank_name,
        bank_account: data.bank_account,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("system_settings")
        .update(payload)
        .eq("id", SYSTEM_SETTINGS_ID);

      if (error) {
        // Fallback if migration 0043 columns haven't been added on Supabase yet
        if (
          error.code === "PGRST204" ||
          /business_price|pro_plan_name|business_modules/i.test(error.message || "")
        ) {
          const { error: legacyErr } = await supabase
            .from("system_settings")
            .update({
              pro_price: payload.pro_price,
              trial_days: payload.trial_days,
              free_plan_docs_limit: payload.free_plan_docs_limit,
              mpesa_number: payload.mpesa_number,
              mpesa_name: payload.mpesa_name,
              emola_number: payload.emola_number,
              emola_name: payload.emola_name,
              bank_nib: payload.bank_nib,
              bank_name: payload.bank_name,
              bank_account: payload.bank_account,
              updated_at: payload.updated_at,
            })
            .eq("id", SYSTEM_SETTINGS_ID);

          if (!legacyErr) {
            throw new Error(
              "Preço Pro e dias de teste guardados, mas execute a migração SQL 0043 no Supabase para gravar os campos completos do Plano Business em tempo real.",
            );
          }
        }
        throw error;
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["system-settings"] });
      queryClient.invalidateQueries({ queryKey: ["system-settings-public"] });
      queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
      toast.success("Planos e preços guardados! A página inicial já foi sincronizada em tempo real.");
    },
    onError: (err: unknown) => {
      toast.error(err instanceof Error ? err.message : t("admin.update_error"));
    },
  });

  const handleNumberChange = (field: "pro_price" | "business_price" | "enterprise_price" | "trial_days" | "free_plan_docs_limit", val: string) => {
    const parsed = parseFloat(val);
    setFormData((prev) => ({
      ...prev,
      [field]: Number.isFinite(parsed) ? parsed : 0,
    }));
  };

  const handleFeatureChange = (
    listKey: "pro_plan_features" | "business_plan_features" | "enterprise_plan_features",
    idx: number,
    value: string,
  ) => {
    setFormData((prev) => {
      const copy = [...prev[listKey]];
      copy[idx] = value;
      return { ...prev, [listKey]: copy };
    });
  };

  const handleAddFeature = (listKey: "pro_plan_features" | "business_plan_features" | "enterprise_plan_features") => {
    setFormData((prev) => ({
      ...prev,
      [listKey]: [...prev[listKey], "Nova funcionalidade incluída"],
    }));
  };

  const handleRemoveFeature = (
    listKey: "pro_plan_features" | "business_plan_features",
    idx: number,
  ) => {
    setFormData((prev) => ({
      ...prev,
      [listKey]: prev[listKey].filter((_, i) => i !== idx),
    }));
  };

  const toggleBusinessModule = (moduleKey: string) => {
    setFormData((prev) => {
      const exists = prev.business_modules.includes(moduleKey);
      return {
        ...prev,
        business_modules: exists
          ? prev.business_modules.filter((m) => m !== moduleKey)
          : [...prev.business_modules, moduleKey],
      };
    });
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateMutation.mutate(formData);
  };

  if (isLoading) {
    return (
      <div className="flex h-[calc(100vh-100px)] items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  return (
    <div className="flex-1 p-4 sm:p-8 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-slate-900">{t("admin.plans_title")}</h1>
          <p className="text-slate-500 mt-1">
            Configure os planos Pro, Business e Teste Grátis. Tudo o que alterar reflete-se em tempo real na página inicial e no painel das empresas.
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 self-start rounded-full bg-emerald-50 border border-emerald-200 px-3 py-1.5 text-xs font-semibold text-emerald-700">
          <Radio className="h-3.5 w-3.5 animate-pulse" />
          Sincronização Realtime Ativa
        </span>
      </div>

      <form onSubmit={handleSubmit} className="space-y-6">
        {/* Dual Plans + Trial Configuration Grid */}
        <div className="grid gap-6 lg:grid-cols-3">
          {/* Teste Gratuito */}
          <Card className="border-slate-200">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Clock className="h-5 w-5 text-slate-600" />
                Teste Gratuito (Trial)
              </CardTitle>
              <CardDescription>
                Duração padrão de 7 dias e limite mensal para novas contas experimentarem o sistema.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="free_plan_name">Nome do Plano Gratuito</Label>
                <Input
                  id="free_plan_name"
                  value={formData.free_plan_name}
                  onChange={(e) => setFormData((p) => ({ ...p, free_plan_name: e.target.value }))}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="trial_days">Dias de Teste</Label>
                  <Input
                    id="trial_days"
                    type="number"
                    min="0"
                    max="365"
                    value={formData.trial_days}
                    onChange={(e) => handleNumberChange("trial_days", e.target.value)}
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="free_plan_docs_limit">Docs / mês</Label>
                  <Input
                    id="free_plan_docs_limit"
                    type="number"
                    min="0"
                    value={formData.free_plan_docs_limit}
                    onChange={(e) => handleNumberChange("free_plan_docs_limit", e.target.value)}
                  />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                Coloque 0 em Docs/mês para ilimitado. RH e Contratos (IA) permanecem bloqueados durante os {formData.trial_days} dias de teste.
              </p>

              <div className="grid gap-2">
                <Label htmlFor="free_plan_description">Descrição na Página Inicial</Label>
                <textarea
                  id="free_plan_description"
                  rows={3}
                  value={formData.free_plan_description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, free_plan_description: e.target.value }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>
            </CardContent>
          </Card>

          {/* Plano Pro */}
          <Card className="border-primary/30 shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <CreditCard className="h-5 w-5 text-primary" />
                Plano Pro (Faturação & Gestão)
              </CardTitle>
              <CardDescription>
                Plano mensal base (599 MT). Clientes antigos mantêm acesso total apenas até ao fim do ciclo atual.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="pro_plan_name">Nome do Plano</Label>
                  <Input
                    id="pro_plan_name"
                    value={formData.pro_plan_name}
                    onChange={(e) => setFormData((p) => ({ ...p, pro_plan_name: e.target.value }))}
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="pro_price">Preço Mensal (MT)</Label>
                  <Input
                    id="pro_price"
                    type="number"
                    step="0.01"
                    min="1"
                    value={formData.pro_price}
                    onChange={(e) => handleNumberChange("pro_price", e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="pro_plan_description">Descrição</Label>
                <textarea
                  id="pro_plan_description"
                  rows={2}
                  value={formData.pro_plan_description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, pro_plan_description: e.target.value }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
                />
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Funcionalidades Visíveis (Homepage & Assinatura)</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAddFeature("pro_plan_features")}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="h-3 w-3" /> Adicionar
                  </Button>
                </div>
                <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                  {formData.pro_plan_features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <Input
                        value={feat}
                        onChange={(e) =>
                          handleFeatureChange("pro_plan_features", idx, e.target.value)
                        }
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600 shrink-0"
                        onClick={() => handleRemoveFeature("pro_plan_features", idx)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Plano Business */}
          <Card className="border-amber-400/60 bg-amber-50/20 shadow-sm">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-amber-900">
                <Crown className="h-5 w-5 text-amber-600" />
                Plano Business (Máximo)
              </CardTitle>
              <CardDescription>
                Inclui RH, Contratos (IA) e novas funções exclusivas. Bloqueia descida para Pro após ativação.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="business_plan_name">Nome do Plano</Label>
                  <Input
                    id="business_plan_name"
                    value={formData.business_plan_name}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, business_plan_name: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="business_price">Preço Mensal (MT)</Label>
                  <Input
                    id="business_price"
                    type="number"
                    step="0.01"
                    min="1"
                    value={formData.business_price}
                    onChange={(e) => handleNumberChange("business_price", e.target.value)}
                    required
                  />
                </div>
              </div>

              <div className="grid gap-2">
                <Label htmlFor="business_plan_description">Descrição</Label>
                <textarea
                  id="business_plan_description"
                  rows={2}
                  value={formData.business_plan_description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, business_plan_description: e.target.value }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-500/30"
                />
              </div>

              <div className="space-y-2 rounded-lg border border-amber-200 bg-white/80 p-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <Sparkles className="h-3.5 w-3.5 text-amber-600" />
                  Módulos Exclusivos do Plano Business
                </div>
                <div className="space-y-2">
                  {BUSINESS_MODULE_CATALOG.map((mod) => (
                    <label
                      key={mod.key}
                      className="flex items-start gap-2 text-xs text-slate-700 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={formData.business_modules.includes(mod.key)}
                        onChange={() => toggleBusinessModule(mod.key)}
                        className="mt-0.5 h-3.5 w-3.5 accent-amber-600"
                      />
                      <span>
                        <strong className="text-slate-900">{mod.label}</strong>
                        <span className="block text-[11px] text-slate-500">{mod.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Funcionalidades Visíveis (Homepage & Assinatura)</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAddFeature("business_plan_features")}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="h-3 w-3" /> Adicionar
                  </Button>
                </div>
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {formData.business_plan_features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <Input
                        value={feat}
                        onChange={(e) =>
                          handleFeatureChange("business_plan_features", idx, e.target.value)
                        }
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600 shrink-0"
                        onClick={() => handleRemoveFeature("business_plan_features", idx)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Plano Enterprise (5.000 MT/mês — Stock & Multi-Armazém) */}
          <Card className="border-indigo-400/60 bg-indigo-50/20 shadow-sm lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-indigo-900">
                <Building2 className="h-5 w-5 text-indigo-600" />
                Plano Enterprise (5.000 MT — Stock & Multi-Armazém)
              </CardTitle>
              <CardDescription>
                Inclui tudo do Business + Gestão Profissional de Stock, Múltiplos Armazéns, Transferências e Abate Automático na Faturação.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="enterprise_plan_name">Nome do Plano</Label>
                  <Input
                    id="enterprise_plan_name"
                    value={formData.enterprise_plan_name}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, enterprise_plan_name: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="enterprise_price">Preço Mensal (MT)</Label>
                  <Input
                    id="enterprise_price"
                    type="number"
                    step="0.01"
                    min="1"
                    value={formData.enterprise_price}
                    onChange={(e) => handleNumberChange("enterprise_price", e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="enterprise_plan_description">Descrição</Label>
                <textarea
                  id="enterprise_plan_description"
                  rows={2}
                  value={formData.enterprise_plan_description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, enterprise_plan_description: e.target.value }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Funcionalidades Visíveis do Plano Enterprise</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAddFeature("enterprise_plan_features")}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="h-3 w-3" /> Adicionar
                  </Button>
                </div>
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {formData.enterprise_plan_features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <Input
                        value={feat}
                        onChange={(e) =>
                          handleFeatureChange("enterprise_plan_features", idx, e.target.value)
                        }
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600 shrink-0"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            enterprise_plan_features: prev.enterprise_plan_features.filter(
                              (_, i) => i !== idx,
                            ),
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Payment Receiving Accounts */}
        <div className="grid gap-6 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Banknote className="h-5 w-5 text-primary" />
                {t("admin.mpesa_data")}
              </CardTitle>
              <CardDescription>{t("admin.payment_info_desc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="mpesa_number">{t("admin.mpesa_number")}</Label>
                <Input
                  id="mpesa_number"
                  placeholder="Ex: 840000000"
                  value={formData.mpesa_number}
                  onChange={(e) => setFormData((p) => ({ ...p, mpesa_number: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="mpesa_name">{t("admin.mpesa_name")}</Label>
                <Input
                  id="mpesa_name"
                  placeholder="Nome registado no M-Pesa"
                  value={formData.mpesa_name}
                  onChange={(e) => setFormData((p) => ({ ...p, mpesa_name: e.target.value }))}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Banknote className="h-5 w-5 text-red-600" />
                {t("admin.emola_data")}
              </CardTitle>
              <CardDescription>{t("admin.payment_info_desc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="emola_number">{t("admin.emola_number")}</Label>
                <Input
                  id="emola_number"
                  placeholder="Ex: 860000000"
                  value={formData.emola_number}
                  onChange={(e) => setFormData((p) => ({ ...p, emola_number: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="emola_name">{t("admin.emola_name")}</Label>
                <Input
                  id="emola_name"
                  placeholder="Nome registado no e-Mola"
                  value={formData.emola_name}
                  onChange={(e) => setFormData((p) => ({ ...p, emola_name: e.target.value }))}
                />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Building2 className="h-5 w-5 text-primary" />
                {t("admin.bank_transfer")}
              </CardTitle>
              <CardDescription>{t("admin.bank_data_desc")}</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="bank_name">{t("admin.bank_name")}</Label>
                <Input
                  id="bank_name"
                  placeholder="Ex: Millennium BIM, BCI"
                  value={formData.bank_name}
                  onChange={(e) => setFormData((p) => ({ ...p, bank_name: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="bank_account">{t("admin.bank_account")}</Label>
                <Input
                  id="bank_account"
                  placeholder="Ex: 12345678"
                  value={formData.bank_account}
                  onChange={(e) => setFormData((p) => ({ ...p, bank_account: e.target.value }))}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="bank_nib">{t("admin.bank_nib")}</Label>
                <Input
                  id="bank_nib"
                  placeholder="Opcional"
                  value={formData.bank_nib}
                  onChange={(e) => setFormData((p) => ({ ...p, bank_nib: e.target.value }))}
                />
              </div>
            </CardContent>
          </Card>

          {/* Plano Enterprise (5.000 MT/mês — Stock & Multi-Armazém) */}
          <Card className="border-indigo-400/60 bg-indigo-50/20 shadow-sm lg:col-span-2">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg text-indigo-900">
                <Building2 className="h-5 w-5 text-indigo-600" />
                Plano Enterprise (5.000 MT — Stock & Multi-Armazém)
              </CardTitle>
              <CardDescription>
                Inclui tudo do Business + Gestão Profissional de Stock, Múltiplos Armazéns, Transferências e Abate Automático na Faturação.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="enterprise_plan_name">Nome do Plano</Label>
                  <Input
                    id="enterprise_plan_name"
                    value={formData.enterprise_plan_name}
                    onChange={(e) =>
                      setFormData((p) => ({ ...p, enterprise_plan_name: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="enterprise_price">Preço Mensal (MT)</Label>
                  <Input
                    id="enterprise_price"
                    type="number"
                    step="0.01"
                    min="1"
                    value={formData.enterprise_price}
                    onChange={(e) => handleNumberChange("enterprise_price", e.target.value)}
                    required
                  />
                </div>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="enterprise_plan_description">Descrição</Label>
                <textarea
                  id="enterprise_plan_description"
                  rows={2}
                  value={formData.enterprise_plan_description}
                  onChange={(e) =>
                    setFormData((p) => ({ ...p, enterprise_plan_description: e.target.value }))
                  }
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30"
                />
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <Label>Funcionalidades Visíveis do Plano Enterprise</Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleAddFeature("enterprise_plan_features")}
                    className="h-7 gap-1 text-xs"
                  >
                    <Plus className="h-3 w-3" /> Adicionar
                  </Button>
                </div>
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {formData.enterprise_plan_features.map((feat, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <Input
                        value={feat}
                        onChange={(e) =>
                          handleFeatureChange("enterprise_plan_features", idx, e.target.value)
                        }
                        className="h-8 text-xs"
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 text-slate-400 hover:text-red-600 shrink-0"
                        onClick={() =>
                          setFormData((prev) => ({
                            ...prev,
                            enterprise_plan_features: prev.enterprise_plan_features.filter(
                              (_, i) => i !== idx,
                            ),
                          }))
                        }
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        <div className="flex justify-end pt-2">
          <Button
            type="submit"
            size="lg"
            className="gap-2 bg-emerald-600 hover:bg-emerald-700 w-full sm:w-auto"
            disabled={updateMutation.isPending}
          >
            {updateMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            {updateMutation.isPending ? t("admin.saving") : t("admin.save_settings")}
          </Button>
        </div>
      </form>
    </div>
  );
}
