import { Outlet, createFileRoute, useNavigate } from "@tanstack/react-router";
import { AdminSidebar } from "@/components/admin-sidebar";
import { SidebarProvider, SidebarInset, SidebarTrigger } from "@/components/ui/sidebar";
import { useAuth } from "@/hooks/use-auth";
import { useEffect } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { LanguageSwitcher } from "@/components/language-switcher";
import { NotificationsMenu } from "@/components/notifications-menu";
import { RealtimeNotificationHost } from "@/components/notification-banner";
import { PushPermissionManager } from "@/components/push-permission-prompt";
import { useNotifications, useRealtimeNotificationEffects } from "@/hooks/use-notifications";

export const Route = createFileRoute("/admin")({
  component: AdminLayout,
});

function AdminLayout() {
  const { t } = useTranslation();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { markAsRead } = useNotifications();

  const isAdmin = user?.email === "lgtecserv@gmail.com";

  useRealtimeNotificationEffects(null, isAdmin);

  useEffect(() => {
    if (!loading) {
      if (!user) {
        navigate({ to: "/login" });
      } else if (!isAdmin) {
        navigate({ to: "/painel" });
      }
    }
  }, [user, loading, isAdmin, navigate]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!isAdmin) {
    return null;
  }

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-slate-50">
        <AdminSidebar />
        <SidebarInset className="flex-1 overflow-x-hidden relative">
          <header className="flex h-16 shrink-0 items-center justify-between border-b bg-white px-4 md:hidden">
            <div className="flex items-center gap-2">
              <SidebarTrigger className="-ml-1" />
              <div className="w-4" />
              <h1 className="text-lg font-semibold text-slate-900">{t("admin.title")}</h1>
            </div>
            <div className="flex items-center gap-2">
              <NotificationsMenu isAdmin />
              <LanguageSwitcher />
            </div>
          </header>

          <div className="hidden md:flex items-center justify-end gap-2 border-b border-slate-200/80 bg-white/85 px-6 py-2.5 backdrop-blur-md sticky top-0 z-20">
            <NotificationsMenu isAdmin />
            <LanguageSwitcher />
          </div>

          <Outlet />

          <RealtimeNotificationHost onMarkRead={(id) => markAsRead.mutate(id)} />
          <PushPermissionManager isAdmin />
        </SidebarInset>
      </div>
    </SidebarProvider>
  );
}
