import { supabase } from "@/lib/supabase";

const FALLBACK_VAPID_PUBLIC_KEY =
  import.meta.env.VITE_VAPID_PUBLIC_KEY ||
  "BNOKnZccQR9FDh9h95DTDa63kF6bHhnK0a7aPkPpBr4CnN0ETwmVCWwDIVLE4UJaTSalew3WWDRGv_jQmoOPtu8";

interface CapacitorPushPlugin {
  checkPermissions: () => Promise<{
    receive: "prompt" | "prompt-with-rationale" | "granted" | "denied";
  }>;
  requestPermissions: () => Promise<{
    receive: "prompt" | "prompt-with-rationale" | "granted" | "denied";
  }>;
  register: () => Promise<void>;
  createChannel?: (channel: {
    id: string;
    name: string;
    description?: string;
    importance: number;
    visibility?: number;
    sound?: string;
    lights?: boolean;
    lightColor?: string;
    vibration?: boolean;
  }) => Promise<void>;
  addListener: (
    eventName: string,
    handler: (data: unknown) => void,
  ) => Promise<{ remove: () => void }>;
}

interface CapacitorGlobal {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: {
    PushNotifications?: CapacitorPushPlugin;
  };
}

export type PushSupportState =
  "unsupported" | "granted" | "denied" | "default" | "ios-install-required";

export interface ForegroundPushEvent {
  title: string;
  body: string;
  link?: string;
  type?: string;
}

interface FatureAquiAndroidBridge {
  getNotificationPermissionState?: () => PushSupportState;
  getFcmToken?: () => string;
  requestNotificationPermission?: () => void;
  saveDownloadedFile?: (dataUrl: string, filename: string, mimeType: string) => void;
  printPage?: () => void;
  playSystemSound?: () => void;
}

interface NativeBridgeWindow extends Window {
  Capacitor?: CapacitorGlobal;
  FatureAquiAndroid?: FatureAquiAndroidBridge;
  __onFatureAquiNativePushToken?: (token: string) => void;
  __onFatureAquiNativePermResult?: (state: PushSupportState, token: string) => void;
  __onFatureAquiPushReceived?: (evt: ForegroundPushEvent) => void;
}

function getCapacitorGlobal(): CapacitorGlobal | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as NativeBridgeWindow).Capacitor || null;
}

function getAndroidNativeBridge(): FatureAquiAndroidBridge | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as NativeBridgeWindow).FatureAquiAndroid || null;
}

export function isCapacitorNativeAndroid(): boolean {
  const cap = getCapacitorGlobal();
  return Boolean(
    cap?.isNativePlatform?.() &&
    cap?.Plugins?.PushNotifications &&
    (cap.getPlatform?.() === "android" || cap.getPlatform?.() === "ios"),
  );
}

function detectClientPlatform(): "web" | "android" | "ios" | "desktop" {
  if (typeof navigator === "undefined") return "web";
  if (getAndroidNativeBridge()) return "android";
  const cap = getCapacitorGlobal();
  if (cap?.isNativePlatform?.()) {
    const p = cap.getPlatform?.();
    if (p === "android" || p === "ios") return p;
  }
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return "android";
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/windows|macintosh|linux/.test(ua)) return "desktop";
  return "web";
}

function detectDeviceLabel(): string {
  if (getAndroidNativeBridge()) return "App Android FatureAqui";
  if (typeof navigator === "undefined") return "Navegador";
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "Android (FatureAqui App / Chrome)";
  if (/iPhone|iPad/i.test(ua)) return "iPhone / iPad";
  if (/Windows/i.test(ua)) return "Windows PC";
  if (/Macintosh/i.test(ua)) return "Mac";
  return "Dispositivo Web";
}

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buf: ArrayBuffer | null): string | null {
  if (!buf) return null;
  const bytes = new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function getPushSupportState(): Promise<PushSupportState> {
  if (typeof window === "undefined") return "unsupported";

  const androidBridge = getAndroidNativeBridge();
  if (androidBridge?.getNotificationPermissionState) {
    try {
      return androidBridge.getNotificationPermissionState();
    } catch {
      return "default";
    }
  }

  const cap = getCapacitorGlobal();
  const nativePush = cap?.Plugins?.PushNotifications;
  if (cap?.isNativePlatform?.() && nativePush) {
    try {
      const status = await nativePush.checkPermissions();
      if (status.receive === "granted") return "granted";
      if (status.receive === "denied") return "denied";
      return "default";
    } catch {
      return "default";
    }
  }

  const ua = navigator.userAgent.toLowerCase();
  const isIos = /iphone|ipad|ipod/.test(ua);
  const isStandalone =
    window.matchMedia?.("(display-mode: standalone)").matches ||
    Boolean((navigator as unknown as { standalone?: boolean }).standalone);

  if (
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    if (isIos && !isStandalone) return "ios-install-required";
    return "unsupported";
  }

  if (Notification.permission === "granted") return "granted";
  if (Notification.permission === "denied") return "denied";
  return "default";
}

async function resolveVapidPublicKey(): Promise<string> {
  try {
    const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (supabaseUrl) {
      const res = await fetch(`${supabaseUrl}/functions/v1/send-push-notification`, {
        method: "GET",
      });
      if (res.ok) {
        const data = (await res.json()) as { vapidPublicKey?: string };
        if (data?.vapidPublicKey) return data.vapidPublicKey;
      }
    }
  } catch {
    // Fallback to baked public key
  }
  return FALLBACK_VAPID_PUBLIC_KEY;
}

async function saveSubscriptionToSupabase(params: {
  userId: string;
  companyId?: string | null;
  isAdmin: boolean;
  provider: "webpush" | "fcm";
  endpoint: string;
  p256dh?: string | null;
  auth?: string | null;
  fcmToken?: string | null;
}) {
  const { error } = await supabase.from("push_subscriptions").upsert(
    {
      user_id: params.userId,
      company_id: params.companyId ?? null,
      is_admin: params.isAdmin,
      platform: detectClientPlatform(),
      provider: params.provider,
      endpoint: params.endpoint,
      p256dh: params.p256dh ?? null,
      auth: params.auth ?? null,
      fcm_token: params.fcmToken ?? null,
      device_label: detectDeviceLabel(),
      user_agent: typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 300) : null,
      is_active: true,
      last_seen_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    { onConflict: "user_id,endpoint" },
  );
  if (error) throw error;
}

async function setupCapacitorNativePush(opts: {
  userId: string;
  companyId?: string | null;
  isAdmin: boolean;
  onForegroundPush?: (evt: ForegroundPushEvent) => void;
  onNavigate?: (url: string) => void;
  requestIfNeeded: boolean;
}): Promise<{ granted: boolean; reason?: string }> {
  const cap = getCapacitorGlobal();
  const push = cap?.Plugins?.PushNotifications;
  if (!push) return { granted: false, reason: "Capacitor Push plugin unavailable" };

  if (push.createChannel) {
    await push
      .createChannel({
        id: "fatureaqui_alerts",
        name: "Notificações FatureAqui",
        description: "Alertas de pagamentos, comunidade, faturas e suporte com som padrão.",
        importance: 5,
        visibility: 1,
        sound: "default",
        lights: true,
        lightColor: "#02664D",
        vibration: true,
      })
      .catch(() => {});
  }

  let perm = await push.checkPermissions();
  if (perm.receive !== "granted" && opts.requestIfNeeded) {
    perm = await push.requestPermissions();
  }
  if (perm.receive !== "granted") {
    return { granted: false, reason: perm.receive };
  }

  await push.addListener("registration", async (tokenData) => {
    const token = (tokenData as { value?: string })?.value;
    if (!token) return;
    await saveSubscriptionToSupabase({
      userId: opts.userId,
      companyId: opts.companyId,
      isAdmin: opts.isAdmin,
      provider: "fcm",
      endpoint: `fcm://${token}`,
      fcmToken: token,
    }).catch(console.error);
  });

  await push.addListener("pushNotificationReceived", (notifData) => {
    const notif = notifData as {
      title?: string;
      body?: string;
      data?: { url?: string; type?: string };
    };
    opts.onForegroundPush?.({
      title: notif.title || "FatureAqui",
      body: notif.body || "Nova notificação recebida.",
      link: notif.data?.url,
      type: notif.data?.type,
    });
  });

  await push.addListener("pushNotificationActionPerformed", (actionData) => {
    const action = actionData as { notification?: { data?: { url?: string } } };
    const url = action.notification?.data?.url;
    if (url) opts.onNavigate?.(url);
  });

  await push.register();
  return { granted: true };
}

async function setupAndroidWebViewPush(
  bridge: FatureAquiAndroidBridge,
  opts: {
    userId: string;
    companyId?: string | null;
    isAdmin: boolean;
    onForegroundPush?: (evt: ForegroundPushEvent) => void;
    requestIfNeeded: boolean;
  },
): Promise<{ granted: boolean; reason?: string }> {
  const win = window as unknown as NativeBridgeWindow;

  const persistFcmToken = (token: string | undefined | null) => {
    if (!token) return;
    saveSubscriptionToSupabase({
      userId: opts.userId,
      companyId: opts.companyId,
      isAdmin: opts.isAdmin,
      provider: "fcm",
      endpoint: `fcm://${token}`,
      fcmToken: token,
    }).catch(console.error);
  };

  win.__onFatureAquiNativePushToken = (token) => {
    persistFcmToken(token);
  };

  win.__onFatureAquiPushReceived = (evt) => {
    opts.onForegroundPush?.({
      title: evt.title || "FatureAqui",
      body: evt.body || "Nova notificação recebida.",
      link: evt.link,
      type: evt.type,
    });
  };

  let state: PushSupportState = bridge.getNotificationPermissionState?.() ?? "default";

  if (state !== "granted" && opts.requestIfNeeded && bridge.requestNotificationPermission) {
    state = await new Promise<PushSupportState>((resolve) => {
      const timeout = window.setTimeout(() => resolve("default"), 15000);
      win.__onFatureAquiNativePermResult = (nextState, token) => {
        window.clearTimeout(timeout);
        if (token) persistFcmToken(token);
        resolve(nextState);
      };
      bridge.requestNotificationPermission?.();
    });
  }

  if (state !== "granted") {
    return { granted: false, reason: state };
  }

  const currentToken = bridge.getFcmToken?.();
  if (currentToken) {
    persistFcmToken(currentToken);
  }

  return { granted: true };
}

export async function registerDeviceForPushNotifications(opts: {
  userId: string;
  companyId?: string | null;
  isAdmin: boolean;
  requestIfNeeded?: boolean;
  onForegroundPush?: (evt: ForegroundPushEvent) => void;
  onNavigate?: (url: string) => void;
}): Promise<{ granted: boolean; reason?: string }> {
  if (typeof window === "undefined") return { granted: false, reason: "ssr" };

  const androidBridge = getAndroidNativeBridge();
  if (androidBridge) {
    return setupAndroidWebViewPush(androidBridge, {
      userId: opts.userId,
      companyId: opts.companyId,
      isAdmin: opts.isAdmin,
      onForegroundPush: opts.onForegroundPush,
      requestIfNeeded: Boolean(opts.requestIfNeeded),
    });
  }

  if (isCapacitorNativeAndroid()) {
    return setupCapacitorNativePush({
      userId: opts.userId,
      companyId: opts.companyId,
      isAdmin: opts.isAdmin,
      onForegroundPush: opts.onForegroundPush,
      onNavigate: opts.onNavigate,
      requestIfNeeded: Boolean(opts.requestIfNeeded),
    });
  }

  if (
    !("Notification" in window) ||
    !("serviceWorker" in navigator) ||
    !("PushManager" in window)
  ) {
    return { granted: false, reason: "unsupported" };
  }

  let permission = Notification.permission;
  if (permission === "default" && opts.requestIfNeeded) {
    permission = await Notification.requestPermission();
  }

  if (permission !== "granted") {
    return { granted: false, reason: permission };
  }

  const registration =
    (await navigator.serviceWorker.getRegistration("/")) ||
    (await navigator.serviceWorker.register("/sw.js", { scope: "/" }));
  await navigator.serviceWorker.ready;

  const existingSub = await registration.pushManager.getSubscription();
  const vapidPublicKey = await resolveVapidPublicKey();

  const subscription =
    existingSub ||
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    }));

  await saveSubscriptionToSupabase({
    userId: opts.userId,
    companyId: opts.companyId,
    isAdmin: opts.isAdmin,
    provider: "webpush",
    endpoint: subscription.endpoint,
    p256dh: arrayBufferToBase64Url(subscription.getKey("p256dh")),
    auth: arrayBufferToBase64Url(subscription.getKey("auth")),
  });

  return { granted: true };
}

export interface PushServerHealth {
  vapidPublicKey?: string;
  vapidPrivateConfigured?: boolean;
  webpushConfigured?: boolean;
  firebaseProjectId?: string;
  fcmConfigured: boolean;
}

export async function getPushServerHealth(): Promise<PushServerHealth | null> {
  try {
    const fnUrl = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-push-notification`;
    const res = await fetch(fnUrl, { method: "GET" });
    if (!res.ok) return null;
    return (await res.json()) as PushServerHealth;
  } catch {
    return null;
  }
}

export async function sendTestPushNotification(isAdmin: boolean): Promise<{
  sent: number;
  failed: number;
  total: number;
  fcmConfigured?: boolean;
  webpushConfigured?: boolean;
  diagnostics?: string[];
}> {
  const { data, error } = await supabase.functions.invoke("send-push-notification", {
    body: {
      action: "test",
      title: "Notificações FatureAqui ativas!",
      message: "Vai receber alertas em tempo real com som mesmo quando estiver fora da app.",
      link: isAdmin ? "/admin" : "/painel",
      type: "success",
      event_key: "test_push",
      sound: true,
    },
  });
  if (error) throw error;
  return data as {
    sent: number;
    failed: number;
    total: number;
    fcmConfigured?: boolean;
    webpushConfigured?: boolean;
    diagnostics?: string[];
  };
}
