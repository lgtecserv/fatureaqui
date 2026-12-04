import { useState, useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  BellRing,
  CheckCircle2,
  Info,
  AlertTriangle,
  XCircle,
  Check,
  Volume2,
  VolumeX,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { pt } from "date-fns/locale";
import { toast } from "sonner";

import { useNotifications } from "@/hooks/use-notifications";
import { useAuth } from "@/hooks/use-auth";
import {
  getPushSupportState,
  registerDeviceForPushNotifications,
  type PushSupportState,
} from "@/lib/push-notifications";
import {
  isNotificationSoundEnabled,
  playNotificationChime,
  setNotificationSoundEnabled,
} from "@/lib/notification-sound";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

const getIcon = (type: string) => {
  switch (type) {
    case "success":
      return <CheckCircle2 className="h-5 w-5 text-emerald-500" />;
    case "warning":
      return <AlertTriangle className="h-5 w-5 text-amber-500" />;
    case "error":
      return <XCircle className="h-5 w-5 text-rose-500" />;
    default:
      return <Info className="h-5 w-5 text-blue-500" />;
  }
};

export function NotificationsMenu({
  companyId,
  isAdmin = false,
}: {
  companyId?: string | null;
  isAdmin?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [pushState, setPushState] = useState<PushSupportState>("default");
  const [soundEnabled, setSoundEnabled] = useState(true);
  const navigate = useNavigate();
  const { user } = useAuth();
  const { data: notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();

  useEffect(() => {
    setSoundEnabled(isNotificationSoundEnabled());
    getPushSupportState().then(setPushState);
  }, [open]);

  const handleNotificationClick = (id: string, isRead: boolean, link?: string) => {
    if (!isRead) {
      markAsRead.mutate(id);
    }

    setOpen(false);

    if (link) {
      navigate({ to: link as never });
    }
  };

  const handleEnablePush = async () => {
    if (!user?.id) return;
    const res = await registerDeviceForPushNotifications({
      userId: user.id,
      companyId,
      isAdmin,
      requestIfNeeded: true,
    });
    if (res.granted) {
      setPushState("granted");
      playNotificationChime();
      toast.success("Notificações push ativadas neste dispositivo!");
    } else if (res.reason === "denied") {
      setPushState("denied");
      toast.error("Permissão bloqueada nas definições do dispositivo/navegador.");
    }
  };

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) playNotificationChime();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label="Abrir notificações"
          className="relative grid h-9 w-9 place-items-center rounded-full border border-border bg-card text-muted-foreground transition hover:border-primary/40 hover:text-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
        >
          <Bell className="h-4 w-4" />
          {unreadCount > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[10px] font-bold text-white ring-2 ring-card">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-80 p-0 sm:w-96" sideOffset={8}>
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <h4 className="font-semibold text-foreground">Notificações</h4>
            {unreadCount > 0 && (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                {unreadCount} nova(s)
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleToggleSound}
              title={soundEnabled ? "Silenciar som interno" : "Ativar som"}
              className="rounded-md p-1 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-primary" /> : <VolumeX className="h-3.5 w-3.5" />}
            </button>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => markAllAsRead.mutate()}
                className="flex items-center gap-1 text-xs font-medium text-muted-foreground transition hover:text-primary"
              >
                <Check className="h-3 w-3" />
                Lidas
              </button>
            )}
          </div>
        </div>

        {pushState === "default" && (
          <div className="flex items-center justify-between gap-2 border-b border-border bg-emerald-500/8 px-4 py-2.5">
            <span className="text-xs font-medium text-foreground">
              Receber alertas fora da app?
            </span>
            <button
              type="button"
              onClick={handleEnablePush}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#02664D] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#02664D]/90"
            >
              <BellRing className="h-3 w-3" />
              Ativar Push
            </button>
          </div>
        )}

        <div className="max-h-[60vh] overflow-y-auto">
          {!notifications?.length ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              Não tem nenhuma notificação de momento.
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-border">
              {notifications.map((n) => (
                <button
                  type="button"
                  key={n.id}
                  onClick={() => handleNotificationClick(n.id, n.is_read, n.link)}
                  className={`flex cursor-pointer items-start gap-3 p-4 text-left transition hover:bg-muted/50 ${
                    !n.is_read ? "bg-primary/5" : "bg-card"
                  }`}
                >
                  <div className="mt-0.5 shrink-0">{getIcon(n.type)}</div>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-sm ${
                        !n.is_read ? "font-semibold text-foreground" : "font-medium text-foreground/80"
                      }`}
                    >
                      {n.title}
                    </p>
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground">
                      {n.message}
                    </p>
                    <p className="mt-1 text-[10px] uppercase text-muted-foreground/70">
                      {formatDistanceToNow(new Date(n.created_at), { addSuffix: true, locale: pt })}
                    </p>
                  </div>
                  {!n.is_read && (
                    <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-primary" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}
