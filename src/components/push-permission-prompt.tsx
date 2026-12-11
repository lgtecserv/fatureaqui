import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  BellRing,
  CheckCircle2,
  Send,
  Smartphone,
  Volume2,
  VolumeX,
  X,
  AlertCircle,
  Loader2,
  Share,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import {
  getPushServerHealth,
  getPushSupportState,
  registerDeviceForPushNotifications,
  sendTestPushNotification,
  type PushServerHealth,
  type PushSupportState,
} from "@/lib/push-notifications";
import {
  initAudioUnlock,
  isNotificationSoundEnabled,
  playNotificationChime,
  setNotificationSoundEnabled,
} from "@/lib/notification-sound";
import { pushForegroundNotificationBanner } from "@/lib/foreground-notifications";

const SNOOZE_STORAGE_KEY = "fatureaqui_push_prompt_snooze_until";

export function PushPermissionManager({
  companyId,
  isAdmin = false,
}: {
  companyId?: string | null;
  isAdmin?: boolean;
}) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [supportState, setSupportState] = useState<PushSupportState>("unsupported");
  const [showPrompt, setShowPrompt] = useState(false);
  const [activating, setActivating] = useState(false);

  useEffect(() => {
    const cleanupAudio = initAudioUnlock();
    return cleanupAudio;
  }, []);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    let timerId: number | null = null;

    async function checkAndSync() {
      if (!user?.id) return;
      const state = await getPushSupportState();
      if (cancelled) return;
      setSupportState(state);

      if (state === "granted") {
        await registerDeviceForPushNotifications({
          userId: user.id,
          companyId,
          isAdmin,
          requestIfNeeded: false,
          onForegroundPush: (evt) => {
            pushForegroundNotificationBanner({
              id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              title: evt.title,
              message: evt.body,
              type: (evt.type as "info" | "success" | "warning" | "error") || "info",
              link: evt.link,
              sound: true,
            });
          },
          onNavigate: (url) => navigate({ to: url as never }),
        }).catch(() => {});
        return;
      }

      if (state === "default" || state === "ios-install-required") {
        const snoozeUntil = Number(window.localStorage.getItem(SNOOZE_STORAGE_KEY) || "0");
        if (Date.now() > snoozeUntil) {
          timerId = window.setTimeout(() => {
            if (!cancelled) setShowPrompt(true);
          }, 1600);
        }
      }
    }

    checkAndSync();

    return () => {
      cancelled = true;
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [user?.id, companyId, isAdmin, navigate]);

  const handleActivate = async () => {
    if (!user?.id) return;
    setActivating(true);
    try {
      const res = await registerDeviceForPushNotifications({
        userId: user.id,
        companyId,
        isAdmin,
        requestIfNeeded: true,
        onForegroundPush: (evt) => {
          pushForegroundNotificationBanner({
            id: `local-${Date.now()}`,
            title: evt.title,
            message: evt.body,
            type: "info",
            link: evt.link,
            sound: true,
          });
        },
        onNavigate: (url) => navigate({ to: url as never }),
      });

      if (res.granted) {
        setSupportState("granted");
        setShowPrompt(false);
        playNotificationChime();
        pushForegroundNotificationBanner({
          id: `local-activated-${Date.now()}`,
          title: "Notificações ativadas!",
          message: "Este dispositivo receberá alertas em tempo real mesmo quando estiver fora da app.",
          type: "success",
          link: isAdmin ? "/admin" : "/painel",
          sound: true,
        });
        sendTestPushNotification(isAdmin).catch(() => {});
      } else {
        setSupportState(res.reason === "denied" ? "denied" : "default");
        setShowPrompt(false);
        toast.info(
          res.reason === "denied"
            ? "As notificações foram bloqueadas nas definições do navegador/telemóvel."
            : "Pode ativar as notificações a qualquer momento em Definições ou no ícone de sino.",
        );
      }
    } catch (err) {
      console.error("Erro ao ativar notificações push:", err);
      toast.error("Não foi possível registar o dispositivo para notificações push.");
    } finally {
      setActivating(false);
    }
  };

  const handleSnooze = () => {
    // Ask again after 12 hours if dismissed now
    window.localStorage.setItem(SNOOZE_STORAGE_KEY, String(Date.now() + 12 * 60 * 60 * 1000));
    setShowPrompt(false);
  };

  if (!showPrompt) return null;

  return (
    <div className="fixed inset-x-3 bottom-20 z-[115] sm:left-6 sm:right-auto sm:bottom-6 sm:w-[420px] animate-in slide-in-from-bottom-5 fade-in duration-300">
      <div className="relative overflow-hidden rounded-2xl border border-[#02664D]/25 bg-card/95 p-4 shadow-[0_20px_50px_-12px_rgba(2,102,77,0.35)] backdrop-blur-xl">
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#02664D] via-emerald-500 to-teal-400" />

        <div className="flex items-start gap-3.5 pt-1">
          <div className="relative shrink-0">
            <div className="grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-[#02664D]/15 to-emerald-500/10 border border-[#02664D]/20 p-2">
              <img
                src="/icons/icon-192x192.png"
                alt="FatureAqui"
                className="h-full w-full object-contain"
              />
            </div>
            <span className="absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-[#02664D] text-white shadow">
              <BellRing className="h-3 w-3 animate-pulse" />
            </span>
          </div>

          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-bold text-foreground">
              {isAdmin
                ? "Ative alertas Push de Admin em tempo real"
                : "Ative as notificações no seu telemóvel"}
            </h3>

            {supportState === "ios-install-required" ? (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                No iPhone/iPad, toque em <Share className="inline h-3.5 w-3.5 text-primary" />{" "}
                <strong>Partilhar → Adicionar ao Ecrã Principal</strong> para receber alertas com som fora da app.
              </p>
            ) : (
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {isAdmin
                  ? "Receba notificações fora da app sempre que entrar uma nova empresa, pagamento de assinatura, ticket ou post na comunidade."
                  : "Receba avisos em tempo real com som padrão — mesmo fora da app — sobre comunidade, assinaturas, suporte e faturas pagas."}
              </p>
            )}

            <div className="mt-3 flex flex-wrap items-center gap-2">
              {supportState !== "ios-install-required" && (
                <button
                  type="button"
                  onClick={handleActivate}
                  disabled={activating}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#02664D] px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-[#02664D]/90 disabled:opacity-60"
                >
                  {activating ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <BellRing className="h-3.5 w-3.5" />
                  )}
                  Ativar Notificações
                </button>
              )}
              <button
                type="button"
                onClick={handleSnooze}
                className="rounded-xl px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                {supportState === "ios-install-required" ? "Entendido" : "Mais tarde"}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={handleSnooze}
            aria-label="Fechar"
            className="shrink-0 rounded-lg p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function PushSettingsCard({
  companyId,
  isAdmin = false,
}: {
  companyId?: string | null;
  isAdmin?: boolean;
}) {
  const { user } = useAuth();
  const [supportState, setSupportState] = useState<PushSupportState>("default");
  const [serverHealth, setServerHealth] = useState<PushServerHealth | null>(null);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    setSoundEnabled(isNotificationSoundEnabled());
    getPushSupportState().then(setSupportState);
    getPushServerHealth().then(setServerHealth);
  }, []);

  const handleToggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    setNotificationSoundEnabled(next);
    if (next) {
      playNotificationChime();
      toast.success("Som das notificações ativado.");
    } else {
      toast.info("Som interno das notificações silenciado.");
    }
  };

  const handleEnablePush = async () => {
    if (!user?.id) return;
    setLoading(true);
    try {
      const res = await registerDeviceForPushNotifications({
        userId: user.id,
        companyId,
        isAdmin,
        requestIfNeeded: true,
      });
      if (res.granted) {
        setSupportState("granted");
        playNotificationChime();
        toast.success("Dispositivo registado! Push fora da app ativo.");
      } else if (res.reason === "denied") {
        setSupportState("denied");
        toast.error("Permissão bloqueada no navegador/telemóvel. Ative nas definições do site.");
      }
    } catch (err) {
      console.error(err);
      toast.error("Erro ao configurar notificações push.");
    } finally {
      setLoading(false);
    }
  };

  const handleSendTest = async () => {
    if (!user?.id) return;
    setTesting(true);
    try {
      if (supportState !== "granted") {
        const reg = await registerDeviceForPushNotifications({
          userId: user.id,
          companyId,
          isAdmin,
          requestIfNeeded: true,
        });
        if (!reg.granted) {
          toast.error("Permita as notificações primeiro para testar o push.");
          return;
        }
        setSupportState("granted");
      }
      const res = await sendTestPushNotification(isAdmin);
      getPushServerHealth().then(setServerHealth);
      playNotificationChime();
      pushForegroundNotificationBanner({
        id: `local-test-${Date.now()}`,
        title: "Notificação Push de Teste",
        message: "O seu banner e som padrão do sistema estão a funcionar em tempo real!",
        type: "success",
        link: isAdmin ? "/admin" : "/painel",
        sound: true,
      });
      if (res.sent > 0) {
        toast.success(`Push fora da app enviado para ${res.sent} dispositivo(s)!`);
      } else if (res.diagnostics?.includes("missing_firebase_service_account")) {
        toast.warning(
          "Banner interno testado, mas falta configurar a chave privada FIREBASE_SERVICE_ACCOUNT_JSON no servidor Supabase para emitir alertas Android fora da app.",
          { duration: 7000 },
        );
      } else if (res.diagnostics?.includes("missing_vapid_keys")) {
        toast.warning(
          "Falta configurar VAPID_PRIVATE_JWK no servidor Supabase para Web Push em segundo plano.",
          { duration: 6000 },
        );
      } else if (res.failed > 0) {
        toast.error(
          `Push externo falhou (${res.failed}/${res.total}): ${res.diagnostics?.[0] || "verifique a subscrição"}`,
        );
      } else {
        toast.info(
          "Dispositivo registado localmente; ative ou reabra as permissões Push para registar o token no banco.",
        );
      }
    } catch (err) {
      console.error(err);
      toast.error("Falha ao enviar push de teste.");
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-soft space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">
              Notificações Push & Tempo Real (Fora da App)
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Receba alertas com o som padrão do dispositivo quando estiver dentro ou fora da aplicação.
            </p>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 self-start rounded-full px-3 py-1 text-xs font-semibold ${
            supportState === "granted"
              ? "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
              : supportState === "denied"
                ? "bg-rose-500/12 text-rose-700"
                : "bg-amber-500/12 text-amber-700"
          }`}
        >
          {supportState === "granted" ? (
            <>
              <CheckCircle2 className="h-3.5 w-3.5" /> Ativas neste dispositivo
            </>
          ) : supportState === "denied" ? (
            <>
              <AlertCircle className="h-3.5 w-3.5" /> Bloqueadas no navegador
            </>
          ) : (
            <>
              <BellRing className="h-3.5 w-3.5" /> Pendente de ativação
            </>
          )}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs">
        {serverHealth && (
          <>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
                serverHealth.fcmConfigured
                  ? "bg-emerald-500/10 text-emerald-700"
                  : "bg-rose-500/10 text-rose-700"
              }`}
            >
              {serverHealth.fcmConfigured
                ? "Firebase FCM (App Android): Configurado"
                : "Firebase FCM (App Android): Sem chave de servidor"}
            </span>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-medium ${
                serverHealth.webpushConfigured
                  ? "bg-emerald-500/10 text-emerald-700"
                  : "bg-amber-500/10 text-amber-700"
              }`}
            >
              {serverHealth.webpushConfigured
                ? "Web Push (Navegador): Configurado"
                : "Web Push (Navegador): Chave privada pendente"}
            </span>
          </>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {supportState !== "granted" && supportState !== "ios-install-required" && supportState !== "unsupported" && (
          <button
            type="button"
            onClick={handleEnablePush}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm transition hover:opacity-95 disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <BellRing className="h-4 w-4" />}
            Ativar Push Neste Dispositivo
          </button>
        )}

        <button
          type="button"
          onClick={handleToggleSound}
          className="inline-flex items-center gap-2 rounded-xl border border-border bg-background px-4 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted"
        >
          {soundEnabled ? <Volume2 className="h-4 w-4 text-primary" /> : <VolumeX className="h-4 w-4 text-muted-foreground" />}
          {soundEnabled ? "Som na App: Ativo" : "Som na App: Silenciado"}
        </button>

        <button
          type="button"
          onClick={handleSendTest}
          disabled={testing}
          className="inline-flex items-center gap-2 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-60"
        >
          {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          Testar Notificação & Som
        </button>
      </div>
    </div>
  );
}
