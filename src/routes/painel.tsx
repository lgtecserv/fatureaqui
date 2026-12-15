import { createFileRoute, Outlet, useNavigate, useLocation } from "@tanstack/react-router";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/app-sidebar";
import { useAuth } from "@/hooks/use-auth";
import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Loader2, LayoutDashboard, FileText, Package, Users, Settings, LogOut, ChevronLeft, ChevronRight, Menu, Factory, Warehouse, ShoppingCart, Boxes, ArrowRightLeft } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { differenceInDays } from "date-fns";
import { PageTransition } from "@/components/ui/page-transition";
import { useTranslation } from "react-i18next";
import { AiAssistantWidget } from "@/components/ai-assistant-widget";
import { RealtimeNotificationHost } from "@/components/notification-banner";
import { PushPermissionManager } from "@/components/push-permission-prompt";
import { useNotifications, useRealtimeNotificationEffects } from "@/hooks/use-notifications";
import type { Company } from "@/types";

export const Route = createFileRoute("/painel")({
  component: PainelLayout,
});

function PainelLayout() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { user, loading, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { markAsRead } = useNotifications();
  const [initializing, setInitializing] = useState(true);
  const [isBlocked, setIsBlocked] = useState(false);
  const [blockReason, setBlockReason] = useState("");
  const [company, setCompany] = useState<Company | null>(null);
  const [isHrOnlyAccount, setIsHrOnlyAccount] = useState(false);
  const [isHrPausedAccount, setIsHrPausedAccount] = useState(false);
  const [isFinanceOnlyAccount, setIsFinanceOnlyAccount] = useState(false);
  const [isFinancePausedAccount, setIsFinancePausedAccount] = useState(false);
  const initializedUserIdRef = useRef<string | null>(null);

  useRealtimeNotificationEffects(company?.id, false);

  useEffect(() => {
    if (!loading && !user) {
      navigate({ to: "/login" });
      return;
    }
    
    if (user?.email === "lgtecserv@gmail.com") {
      navigate({ to: "/admin" });
      return;
    }

    async function initAndCheckBilling() {
      if (!user) return;
      if (initializedUserIdRef.current === user.id) {
        setInitializing(false);
        return;
      }
      initializedUserIdRef.current = user.id;

      // 1. Resolve Company via unified HR/Owner RPC first (never create duplicate companies for HR logins)
      let painelCtx: {
        role?: string;
        is_paused?: boolean;
        company?: Company | null;
        hr_profile?: unknown;
        finance_profile?: unknown;
      } | null = null;
      try {
        const { data: rpcCtx, error: rpcErr } = await supabase.rpc("get_my_painel_context");
        if (!rpcErr && rpcCtx) {
          painelCtx = rpcCtx as {
            role?: string;
            is_paused?: boolean;
            company?: Company | null;
            hr_profile?: unknown;
            finance_profile?: unknown;
          };
        }
      } catch {
        // Fallback when migration 0041/0045 is not yet applied
      }

      const metadataHrRole =
        user.user_metadata?.account_role === "hr_manager" ||
        Boolean(user.user_metadata?.hr_company_id);
      const metadataFinanceRole =
        user.user_metadata?.account_role === "finance_manager" ||
        Boolean(user.user_metadata?.finance_company_id);

      const [companyRes, settingsRes] = await Promise.all([
        painelCtx?.company
          ? Promise.resolve({ data: painelCtx.company, error: null })
          : supabase
              .from("companies")
              .select("*")
              .eq("user_id", user.id)
              .maybeSingle(),
        supabase
          .from("system_settings")
          .select("*")
          .eq("id", "00000000-0000-0000-0000-000000000001")
          .maybeSingle(),
      ]);

      const hrAccountMode =
        painelCtx?.role === "hr_manager" || (!companyRes.data && metadataHrRole);
      const financeAccountMode =
        painelCtx?.role === "finance_manager" || (!companyRes.data && metadataFinanceRole);
      const hrPausedMode =
        hrAccountMode &&
        (Boolean(painelCtx?.is_paused) || (metadataHrRole && !painelCtx?.company));
      const financePausedMode =
        financeAccountMode &&
        (Boolean(painelCtx?.is_paused) || (metadataFinanceRole && !painelCtx?.company));
      setIsHrOnlyAccount(hrAccountMode);
      setIsHrPausedAccount(hrPausedMode);
      setIsFinanceOnlyAccount(financeAccountMode);
      setIsFinancePausedAccount(financePausedMode);

      let company = companyRes.data;
      const settings = settingsRes.data;

      // Subscription is checked against the company owner account
      const targetSubUserId = company?.user_id || user.id;
      const subscriptionRes = await supabase
        .from("subscriptions")
        .select("*")
        .eq("user_id", targetSubUserId)
        .maybeSingle();
      const subscription = subscriptionRes.data;

      if (
        !company &&
        !companyRes.error &&
        !hrAccountMode &&
        !metadataHrRole &&
        !financeAccountMode &&
        !metadataFinanceRole
      ) {
        const { data: newCompany } = await supabase.from("companies").insert({
          user_id: user.id,
          name: user.user_metadata?.full_name ? `Empresa de ${user.user_metadata.full_name.split(' ')[0]}` : "A Minha Empresa",
          email: user.email || "",
          phone: "",
          nuit: "",
          address: "",
          city: "",
          province: "",
          country: "Moçambique",
          currency: "MZN",
          primary_color: "#02664D",
          secondary_color: "#1E2A38"
        }).select().single();
        company = newCompany;
        
        if (company) {
          // Enviar email de boas-vindas diretamente pelo cliente
          supabase.functions.invoke('send-marketing-email', {
            body: {
              emails: [company.email],
              subject: 'Bem-vindo ao FatureAqui!',
              htmlContent: `<p>Olá <strong>${company.name}</strong>,</p><p>Bem-vindo ao FatureAqui! A sua conta foi criada com sucesso e o seu período de teste grátis já começou.</p><p>Estamos muito felizes por ter a sua empresa connosco. Explore a plataforma e qualquer dúvida, basta responder a este email.</p>`,
              ctaText: 'Aceder à Plataforma',
              ctaLink: 'https://www.fatureaqui.com/painel'
            }
          }).catch(console.error);
        }
      }

      // Warm shared React Query caches so child pages & AppSidebar mount instantly without re-fetching
      if (company) {
        queryClient.setQueryData(["company", user.id], company);
        if (painelCtx) {
          queryClient.setQueryData(["painel-context", user.id], painelCtx);
        }
      }
      if (settings) {
        queryClient.setQueryData(["system-settings"], settings);
      }
      queryClient.setQueryData(["subscription", user.id], subscription ?? null);

      // Set colors
      setCompany(company);
      if (company?.primary_color) {
        const root = document.documentElement;
        const p = company.primary_color;
        root.style.setProperty('--primary', p);
        root.style.setProperty('--color-primary', p);
        const soft = `color-mix(in srgb, ${p} 15%, transparent)`;
        root.style.setProperty('--primary-soft', soft);
        root.style.setProperty('--color-primary-soft', soft);
        root.style.setProperty('--primary-foreground', '#ffffff');
        root.style.setProperty('--color-primary-foreground', '#ffffff');
        root.style.setProperty('--primary-soft-foreground', p);
        root.style.setProperty('--color-primary-soft-foreground', p);
        root.style.setProperty('--sidebar-primary', p);
        root.style.setProperty('--color-sidebar-primary', p);
        root.style.setProperty('--sidebar-ring', p);
        root.style.setProperty('--color-sidebar-ring', p);
        root.style.setProperty('--ring', p);
        root.style.setProperty('--color-ring', p);
        root.style.setProperty('--chart-1', p);
        root.style.setProperty('--color-chart-1', p);
      }
      if (company?.secondary_color) {
        const s = company.secondary_color;
        document.documentElement.style.setProperty('--secondary', s);
        document.documentElement.style.setProperty('--color-secondary', s);
      }

      // 2. CHECK BILLING LIMITS & SUBSCRIPTION (THE GUARD)
      try {
        if (settings?.maintenance_mode) {
          setIsBlocked(true);
          setBlockReason(t("layout.maintenance"));
          setInitializing(false);
          return;
        }

        const subPlan = String(subscription?.plan_type || "").toLowerCase();
        const hasActivePaidSub =
          subscription &&
          (subPlan === "pro" || subPlan === "business") &&
          (subscription.status === "ativo" || subscription.status === "active") &&
          subscription.valid_until &&
          new Date(subscription.valid_until) > new Date();

        // Se tem Pro ou Business ativo, não há limites.
        if (!hasActivePaidSub && company?.id) {
          // A. Verificar Tempo (Trial Days - padrão 7 dias)
          const daysSinceRegistration = company?.created_at
            ? differenceInDays(new Date(), new Date(company.created_at))
            : 0;
          const trialLimit =
            typeof settings?.trial_days === "number" ? settings.trial_days : 7;

          if (trialLimit <= 0 || daysSinceRegistration > trialLimit) {
            setIsBlocked(true);
            setBlockReason(t("layout.trial_expired", { days: trialLimit }));
          } else {
            // B. Verificar Limite de Documentos deste mês
            const date = new Date();
            const startOfMonth = new Date(date.getFullYear(), date.getMonth(), 1).toISOString().split('T')[0];
            const endOfMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).toISOString().split('T')[0];

            const { count } = await supabase
              .from("documents")
              .select("*", { count: 'exact', head: true })
              .eq("company_id", company.id)
              .gte("date", startOfMonth)
              .lte("date", endOfMonth);

            const currentDocs = count || 0;
            const docLimit =
              typeof settings?.free_plan_docs_limit === "number"
                ? settings.free_plan_docs_limit
                : 5;

            // Se for 0, é ilimitado (nas configs do admin).
            if (docLimit > 0 && currentDocs >= docLimit) {
              setIsBlocked(true);
              setBlockReason(t("layout.limit_reached", { limit: docLimit }));
            }
          }
        } else {
          // Se tiver Pro ativo, certificamo-nos de que está desbloqueado.
          setIsBlocked(false);
        }

      } catch (err) {
        console.error("Erro a validar limites:", err);
      }

      setInitializing(false);
    }

    if (user && !loading) {
      initAndCheckBilling();
    } else if (!loading) {
      setInitializing(false);
    }
  }, [user, loading, navigate, queryClient, t]);

  // Enforcement (Redirecionamento)
  useEffect(() => {
    if (initializing) return;
    if (isHrOnlyAccount) {
      const hrAllowed = ["/painel/rh", "/painel/suporte", "/painel/contratos"];
      if (!hrAllowed.some((p) => location.pathname.startsWith(p))) {
        navigate({ to: "/painel/rh" });
      }
      return;
    }

    if (isFinanceOnlyAccount) {
      const financeAllowed = ["/painel/financas", "/painel/suporte"];
      if (!financeAllowed.some((p) => location.pathname.startsWith(p))) {
        navigate({ to: "/painel/financas" });
      }
      return;
    }
    if (isBlocked) {
      const allowedPaths = ["/painel/assinatura", "/painel/suporte", "/painel/definicoes"];
      if (!allowedPaths.includes(location.pathname)) {
        navigate({ to: "/painel/assinatura" });
      }
    }
  }, [isBlocked, isHrOnlyAccount, isFinanceOnlyAccount, initializing, location.pathname, navigate]);

  if (loading || initializing) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-3 text-sm font-medium text-muted-foreground">{t("layout.preparing")}</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
        <span className="ml-3 text-sm font-medium text-muted-foreground">A redirecionar para o login...</span>
      </div>
    );
  }

  if (isHrPausedAccount || isFinancePausedAccount) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-soft space-y-4">
          <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-500/15 text-amber-700">
            <ShieldAlertIcon />
          </div>
          <h2 className="text-xl font-bold text-foreground">
            {isFinancePausedAccount ? "Perfil de Finanças Pausado" : "Perfil de RH Pausado"}
          </h2>
          <p className="text-sm text-muted-foreground">
            {isFinancePausedAccount
              ? "O acesso desta conta do Departamento de Finanças encontra-se temporariamente desativado pelo administrador da empresa."
              : "O acesso desta conta de Recursos Humanos encontra-se temporariamente desativado pelo administrador da empresa."}
          </p>
          <button
            type="button"
            onClick={() => signOut()}
            className="inline-flex h-10 w-full items-center justify-center rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground hover:opacity-95"
          >
            Terminar Sessão
          </button>
        </div>
      </div>
    );
  }

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-background">
        <AppSidebar />
        <SidebarInset className="min-w-0 flex-1 bg-background relative">
          
          {isBlocked && location.pathname !== "/painel/assinatura" && location.pathname !== "/painel/suporte" && location.pathname !== "/painel/definicoes" && (
            <div className="absolute inset-0 z-50 bg-white/80 backdrop-blur-sm flex items-center justify-center">
              <div className="bg-white p-8 rounded-2xl shadow-xl max-w-md text-center border border-red-100">
                <div className="mx-auto w-16 h-16 bg-red-100 text-red-600 rounded-full flex items-center justify-center mb-4">
                  <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                </div>
                <h2 className="text-xl font-bold text-slate-900 mb-2">{t("layout.blocked_title")}</h2>
                <p className="text-slate-500 mb-6">{blockReason}</p>
                <button 
                  onClick={() => navigate({ to: "/painel/assinatura" })}
                  className="bg-primary text-primary-foreground px-6 py-2.5 rounded-lg font-semibold w-full hover:bg-primary/90 transition-colors"
                >
                  {t("layout.fix_status")}
                </button>
              </div>
            </div>
          )}

          <PageTransition>
            <Outlet />
          </PageTransition>

          <AiAssistantWidget company={company ?? undefined} />
          <RealtimeNotificationHost onMarkRead={(id) => markAsRead.mutate(id)} />
          <PushPermissionManager companyId={company?.id} isAdmin={false} />
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}

function ShieldAlertIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10" />
      <path d="M12 8v4" />
      <path d="M12 16h.01" />
    </svg>
  );
}
