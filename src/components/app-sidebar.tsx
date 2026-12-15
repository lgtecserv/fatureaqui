import { Link, useRouterState } from "@tanstack/react-router";
import {
  LayoutDashboard,
  FileText,
  Users,
  Settings,
  CreditCard,
  Shield,
  LifeBuoy,
  LogOut,
  Code,
  Lock,
  Truck,
  Package,
  Warehouse,
  ShoppingCart,
  Boxes,
  ArrowRightLeft,
  CalendarClock,
  FileSignature,
  UserCheck,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";

interface SidebarNavItem {
  translationKey: string;
  title: string;
  url: string;
  icon: LucideIcon;
  isBeta?: boolean;
  requiresPlan?: "pro" | "business";
}

const mainItems: SidebarNavItem[] = [
  {
    translationKey: "sidebar.dashboard",
    title: "Dashboard",
    url: "/painel",
    icon: LayoutDashboard,
  },
  {
    translationKey: "sidebar.documents",
    title: "Documentos",
    url: "/painel/facturacao",
    icon: FileText,
  },
  {
    translationKey: "sidebar.payments",
    title: "Pagamentos & Agenda",
    url: "/painel/pagamentos",
    icon: CalendarClock,
  },
  { translationKey: "sidebar.clients", title: "Clientes", url: "/painel/clientes", icon: Users },
  {
    translationKey: "sidebar.hr",
    title: "Recursos Humanos",
    url: "/painel/rh",
    icon: UserCheck,
    requiresPlan: "business",
  },
  {
    translationKey: "sidebar.products",
    title: "Artigos & Serviços",
    url: "/painel/produtos",
    icon: Package,
  },
  {
    translationKey: "sidebar.contracts",
    title: "Contratos (IA)",
    url: "/painel/contratos",
    icon: FileSignature,
    requiresPlan: "business",
  },
  {
    translationKey: "sidebar.community",
    title: "Comunidade",
    url: "/painel/comunidade",
    icon: Users,
  },
];

const bottomItems: SidebarNavItem[] = [
  {
    translationKey: "sidebar.subscription",
    title: "Assinatura",
    url: "/painel/assinatura",
    icon: CreditCard,
  },
  {
    translationKey: "sidebar.api",
    title: "API e Integrações",
    url: "/painel/api",
    icon: Code,
    requiresPlan: "pro",
  },
  { translationKey: "sidebar.support", title: "Suporte", url: "/painel/suporte", icon: LifeBuoy },
  {
    translationKey: "sidebar.settings",
    title: "Definições",
    url: "/painel/definicoes",
    icon: Settings,
  },
];

import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "@/components/language-switcher";

import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { usePainelContext } from "@/hooks/use-painel-context";
import { useOnboarding } from "@/hooks/use-onboarding";
import { useProPlan } from "@/hooks/use-pro-plan";
import { Download } from "lucide-react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export function AppSidebar() {
  const { t } = useTranslation();
  const currentPath = useRouterState({
    select: (r) => r.location.pathname,
  });
  const { user, signOut } = useAuth();
  const { data: onboarding } = useOnboarding();
  const { data: painelCtx } = usePainelContext();

  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
    return () => window.removeEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  }, []);

  const handleInstallClick = () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      deferredPrompt.userChoice.then(() => {
        setDeferredPrompt(null);
      });
    }
  };

  const {
    company: resolvedCompany,
    activePaidPlan,
    isProOrHigher,
    hasBusinessAccess,
    isExpired,
    hasPendingRequest,
    daysLeft,
  } = useProPlan();
  const company = painelCtx?.company || resolvedCompany;
  const isHrOnlyAccount = painelCtx?.role === "hr_manager";

  const visibleMainItems = isHrOnlyAccount
    ? mainItems.filter((i) => i.url === "/painel/rh" || i.url === "/painel/contratos")
    : mainItems;
  const visibleBottomItems = isHrOnlyAccount
    ? bottomItems.filter((i) => i.url === "/painel/suporte")
    : bottomItems;

  const isActive = (path: string) =>
    path === "/painel" ? currentPath === path : currentPath.startsWith(path);

  const isLockedItem = (item: SidebarNavItem) => {
    if (item.requiresPlan === "business") return !hasBusinessAccess;
    if (item.requiresPlan === "pro") return !isProOrHigher;
    return false;
  };

  return (
    <Sidebar collapsible="icon" className="border-r border-sidebar-border">
      <SidebarHeader className="border-b border-sidebar-border">
        <div className="flex items-center justify-start px-2 py-4 group-data-[collapsible=icon]:justify-center">
          <img
            src={company?.logo_url || "/logo.png"}
            alt={company?.name || "Logo"}
            className="max-h-10 w-auto max-w-full object-contain group-data-[collapsible=icon]:w-8 group-data-[collapsible=icon]:object-cover"
          />
        </div>
      </SidebarHeader>

      <SidebarContent className="px-1">
        <SidebarGroup>
          <SidebarGroupLabel className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            {t("sidebar.management")}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleMainItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.url)}
                    tooltip={item.title}
                    className="h-10 rounded-lg data-[active=true]:bg-primary-soft data-[active=true]:text-primary-soft-foreground data-[active=true]:font-semibold"
                  >
                    <Link
                      to={item.isBeta ? currentPath : item.url}
                      onClick={(e) => {
                        if (item.isBeta) {
                          e.preventDefault();
                          toast.info("Funcionalidade em desenvolvimento. Disponível em breve!");
                        }
                      }}
                      className="flex items-center justify-between w-full"
                    >
                      <div className="flex items-center gap-2">
                        <item.icon className="h-4 w-4" />
                        <span>{t(item.translationKey, item.title)}</span>
                      </div>
                      {item.isBeta && (
                        <span className="text-[9px] font-bold uppercase tracking-wider bg-amber/20 text-amber-700 px-1.5 py-0.5 rounded-full shrink-0 group-data-[collapsible=icon]:hidden">
                          {t("sidebar.soon")}
                        </span>
                      )}
                      {isLockedItem(item) && (
                        <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup className="mt-2">
          <SidebarGroupLabel className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground">
            {t("sidebar.account")}
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {visibleBottomItems.map((item) => (
                <SidebarMenuItem key={item.url}>
                  <SidebarMenuButton
                    asChild
                    isActive={isActive(item.url)}
                    tooltip={item.title}
                    className={`h-10 rounded-lg data-[active=true]:bg-primary-soft data-[active=true]:text-primary-soft-foreground data-[active=true]:font-semibold ${
                      item.url === "/painel/definicoes" && onboarding && !onboarding.isComplete
                        ? "animate-pulse bg-primary/20 text-primary font-semibold ring-1 ring-primary/50 shadow-sm"
                        : ""
                    }`}
                  >
                    <Link to={item.url} className="flex items-center justify-between w-full">
                      <div className="flex items-center gap-2">
                        <item.icon className="h-4 w-4" />
                        <span>{t(item.translationKey, item.title)}</span>
                      </div>
                      {isLockedItem(item) && (
                        <Lock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                      )}
                    </Link>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {deferredPrompt && (
          <SidebarGroup className="mt-auto pb-4">
            <SidebarGroupContent className="px-2">
              <button
                onClick={handleInstallClick}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-3 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700 transition group-data-[collapsible=icon]:p-2 group-data-[collapsible=icon]:justify-center"
              >
                <Download className="h-4 w-4" />
                <span className="group-data-[collapsible=icon]:hidden">{t("sidebar.install")}</span>
              </button>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      <SidebarFooter className="border-t border-sidebar-border p-3">
        <div className="flex items-center gap-2.5 group-data-[collapsible=icon]:hidden">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-bold text-primary-soft-foreground">
            {user?.user_metadata?.full_name?.[0]?.toUpperCase() ||
              user?.email?.[0]?.toUpperCase() ||
              "U"}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-semibold text-foreground">
              {user?.user_metadata?.full_name || company?.name || "Utilizador"}
            </span>
            <span className="truncate text-xs text-muted-foreground">
              {isHrOnlyAccount ? (
                <span className="font-semibold text-primary">Perfil RH Exclusivo</span>
              ) : activePaidPlan === "business" ? (
                <span className="font-semibold text-amber-700">
                  {t("sidebar.business_plan", { days: daysLeft })}
                </span>
              ) : activePaidPlan === "pro" ? (
                t("sidebar.pro_plan", { days: daysLeft })
              ) : hasPendingRequest ? (
                t("sidebar.pending")
              ) : isExpired ? (
                <span className="text-red-500 font-medium">{t("sidebar.expired")}</span>
              ) : (
                t("sidebar.free_plan", { days: daysLeft })
              )}
            </span>
          </div>
          <LanguageSwitcher />
          <button
            onClick={() => signOut()}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-muted-foreground transition hover:bg-muted hover:text-foreground"
            aria-label="Sair"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
