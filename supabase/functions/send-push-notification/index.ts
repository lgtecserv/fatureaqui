import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.6";
import { corsHeaders } from "../_shared/cors.ts";

interface PushSubscriptionRow {
  id: string;
  user_id: string;
  is_admin: boolean;
  platform: string;
  provider: "webpush" | "fcm";
  endpoint: string;
  p256dh: string | null;
  auth: string | null;
  fcm_token: string | null;
}

interface ServiceAccountJson {
  project_id: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const textEncoder = new TextEncoder();

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(input: string): Uint8Array {
  const cleaned = input.trim().replace(/-/g, "+").replace(/_/g, "/");
  const padded = cleaned + "===".slice((cleaned.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...chunks: Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

async function hmacSha256(keyBytes: Uint8Array, data: Uint8Array): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, data);
  return new Uint8Array(sig);
}

async function createVapidJwt(
  audience: string,
  subject: string,
  privateJwkJson: string,
): Promise<string> {
  const jwk = JSON.parse(privateJwkJson) as JsonWebKey;
  const signingKey = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );

  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const exp = Math.floor(Date.now() / 1000) + 12 * 60 * 60;
  const payload = base64UrlEncode(
    textEncoder.encode(JSON.stringify({ aud: audience, exp, sub: subject })),
  );
  const signingInput = `${header}.${payload}`;
  const rawSig = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      signingKey,
      textEncoder.encode(signingInput),
    ),
  );

  return `${signingInput}.${base64UrlEncode(rawSig)}`;
}

/**
 * Encrypts a UTF-8 Web Push payload according to RFC 8291 (aes128gcm) + RFC 8188.
 */
async function encryptWebPushPayload(
  p256dhB64Url: string,
  authB64Url: string,
  payloadText: string,
): Promise<Uint8Array> {
  const uaPublicBytes = base64UrlDecode(p256dhB64Url);
  const authSecretBytes = base64UrlDecode(authB64Url);

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );

  const asPublicBytes = new Uint8Array(
    await crypto.subtle.exportKey("raw", asKeyPair.publicKey),
  );

  const ecdhBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaPublicKey },
    asKeyPair.privateKey,
    256,
  );
  const ecdhSecret = new Uint8Array(ecdhBits);

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // Step 1: PRK_key = HMAC-SHA256(auth_secret, ecdh_secret)
  const prkKey = await hmacSha256(authSecretBytes, ecdhSecret);
  // Step 2: IKM = HMAC-SHA256(PRK_key, "WebPush: info\0" || ua_public || as_public || 0x01)
  const keyInfo = concatBytes(
    textEncoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
    new Uint8Array([0x01]),
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  // Step 3: PRK = HMAC-SHA256(salt, IKM)
  const prk = await hmacSha256(salt, ikm);
  // Step 4: CEK (16 bytes) and NONCE (12 bytes)
  const cekHash = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([0x01])),
  );
  const cekBytes = cekHash.slice(0, 16);

  const nonceHash = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode("Content-Encoding: nonce\0"), new Uint8Array([0x01])),
  );
  const nonceBytes = nonceHash.slice(0, 12);

  // Step 5: AES-128-GCM encrypt (plaintext || 0x02 final record delimiter)
  const aesKey = await crypto.subtle.importKey(
    "raw",
    cekBytes,
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const paddedPlaintext = concatBytes(textEncoder.encode(payloadText), new Uint8Array([0x02]));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonceBytes, tagLength: 128 },
      aesKey,
      paddedPlaintext,
    ),
  );

  // Step 6: Record header (salt 16B + rs uint32BE 4096 + idlen uint8 65 + as_public 65B)
  const headerRest = new Uint8Array(5);
  const view = new DataView(headerRest.buffer);
  view.setUint32(0, 4096, false);
  headerRest[4] = asPublicBytes.length;

  return concatBytes(salt, headerRest, asPublicBytes, ciphertext);
}

let cachedFcmToken: { token: string; expiresAt: number } | null = null;

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes.buffer;
}

async function getFirebaseAccessToken(sa: ServiceAccountJson): Promise<string> {
  if (cachedFcmToken && Date.now() < cachedFcmToken.expiresAt - 60_000) {
    return cachedFcmToken.token;
  }

  const key = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );

  const now = Math.floor(Date.now() / 1000);
  const tokenUri = sa.token_uri || "https://oauth2.googleapis.com/token";
  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: tokenUri,
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const unsigned = `${header}.${claim}`;
  const sig = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, textEncoder.encode(unsigned)),
  );
  const assertion = `${unsigned}.${base64UrlEncode(sig)}`;

  const res = await fetch(tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });

  if (!res.ok) {
    throw new Error(`Firebase OAuth error (${res.status}): ${await res.text()}`);
  }

  const data = await res.json();
  cachedFcmToken = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 3500) * 1000,
  };
  return cachedFcmToken.token;
}

async function sendWebPush(
  sub: PushSubscriptionRow,
  payloadJson: string,
  vapidPublicKey: string,
  vapidPrivateJwk: string,
  vapidSubject: string,
): Promise<{ ok: boolean; expired?: boolean; error?: string }> {
  if (!sub.p256dh || !sub.auth || !sub.endpoint) {
    return { ok: false, expired: true, error: "Invalid WebPush keys" };
  }

  const endpointUrl = new URL(sub.endpoint);
  const audience = `${endpointUrl.protocol}//${endpointUrl.host}`;
  const jwt = await createVapidJwt(audience, vapidSubject, vapidPrivateJwk);
  const encryptedBody = await encryptWebPushPayload(sub.p256dh, sub.auth, payloadJson);

  const response = await fetch(sub.endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: "86400",
      Urgency: "high",
      Authorization: `vapid t=${jwt}, k=${vapidPublicKey}`,
    },
    body: encryptedBody,
  });

  if (response.status === 404 || response.status === 410) {
    return { ok: false, expired: true, error: `Subscription expired (${response.status})` };
  }

  if (!response.ok) {
    return { ok: false, error: `WebPush error (${response.status}): ${await response.text()}` };
  }

  return { ok: true };
}

async function sendFcmPush(
  sub: PushSubscriptionRow,
  sa: ServiceAccountJson,
  accessToken: string,
  input: {
    title: string;
    message: string;
    link: string;
    type: string;
    event_key: string;
    notification_id?: string;
    sound?: boolean;
  },
): Promise<{ ok: boolean; expired?: boolean; error?: string }> {
  const token = sub.fcm_token || sub.endpoint.replace(/^fcm:\/\//, "");
  if (!token) return { ok: false, expired: true, error: "Missing FCM token" };

  const fcmUrl = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;
  const response = await fetch(fcmUrl, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      message: {
        token,
        notification: {
          title: input.title,
          body: input.message,
        },
        data: {
          url: input.link,
          type: input.type,
          event_key: input.event_key,
          notification_id: input.notification_id || "",
          sound: input.sound === false ? "silent" : "default",
        },
        android: {
          priority: "high",
          notification: {
            channel_id: "fatureaqui_alerts",
            sound: "default",
            default_sound: input.sound !== false,
            default_vibrate_timings: true,
            icon: "ic_stat_fatureaqui",
            color: "#02664D",
            notification_priority: "PRIORITY_HIGH",
          },
        },
        apns: {
          payload: {
            aps: {
              sound: "default",
              badge: 1,
            },
          },
        },
        webpush: {
          headers: {
            Urgency: "high",
            TTL: "86400",
          },
          notification: {
            title: input.title,
            body: input.message,
            icon: "/icons/icon-192x192.png",
            badge: "/icons/badge-72x72.png",
            silent: input.sound === false,
          },
          fcm_options: {
            link: input.link,
          },
        },
      },
    }),
  });

  if (response.ok) return { ok: true };

  const errText = await response.text();
  if (response.status === 404 || errText.includes("UNREGISTERED")) {
    return { ok: false, expired: true, error: errText };
  }
  return { ok: false, error: `FCM v1 error (${response.status}): ${errText}` };
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const vapidPublicKey = Deno.env.get("VAPID_PUBLIC_KEY") || "";
  const vapidPrivateJwk = Deno.env.get("VAPID_PRIVATE_JWK") || "";
  const vapidSubject = Deno.env.get("VAPID_SUBJECT") || "mailto:contato@fatureaqui.com";
  const firebaseSaRaw = Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON") || "";

  if (req.method === "GET") {
    return new Response(
      JSON.stringify({
        vapidPublicKey,
        vapidPrivateConfigured: Boolean(vapidPrivateJwk.trim()),
        webpushConfigured: Boolean(vapidPublicKey.trim() && vapidPrivateJwk.trim()),
        firebaseProjectId: "fature-aqui-36be3",
        fcmConfigured: Boolean(firebaseSaRaw.trim()),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error("Missing Supabase environment variables");
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const body = await req.json();

    const internalSecret = req.headers.get("X-Internal-Secret") || "";
    const expectedSecret =
      Deno.env.get("WEBHOOK_INTERNAL_SECRET") || "fatureaqui_internal_secret_9f8b7c6d5e4f3a2b1";
    const isInternalTrigger = Boolean(internalSecret) && internalSecret === expectedSecret;

    let targetUserIds: string[] = [];
    if (isInternalTrigger) {
      if (body.action === "broadcast" && Array.isArray(body.user_ids)) {
        targetUserIds = body.user_ids.filter((id: unknown) => typeof id === "string" && id.length > 0);
      } else if (typeof body.user_id === "string" && body.user_id) {
        targetUserIds = [body.user_id];
      }
    } else {
      const authHeader = req.headers.get("Authorization") || "";
      if (!authHeader) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const userClient = createClient(supabaseUrl, anonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const {
        data: { user },
        error: userErr,
      } = await userClient.auth.getUser();
      if (userErr || !user) {
        return new Response(JSON.stringify({ error: "Invalid session" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (body.action !== "test") {
        return new Response(JSON.stringify({ error: "Forbidden action" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      targetUserIds = [user.id];
    }

    if (targetUserIds.length === 0) {
      return new Response(JSON.stringify({ sent: 0, message: "No target users" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const title = String(body.title || "FatureAqui");
    const message = String(body.message || "Tem uma nova notificação no sistema.");
    const notifType = String(body.type || "info");
    const defaultLink = String(body.link || "/painel");
    const adminLink = String(body.admin_link || defaultLink);
    const eventKey = String(body.event_key || "general");
    const sound = body.sound !== false;
    const notificationId = typeof body.notification_id === "string" ? body.notification_id : undefined;

    // Fetch active push subscriptions in chunks to handle large broadcasts cleanly
    const subscriptions: PushSubscriptionRow[] = [];
    const CHUNK = 200;
    for (let i = 0; i < targetUserIds.length; i += CHUNK) {
      const slice = targetUserIds.slice(i, i + CHUNK);
      const { data, error } = await adminClient
        .from("push_subscriptions")
        .select("id, user_id, is_admin, platform, provider, endpoint, p256dh, auth, fcm_token")
        .in("user_id", slice)
        .eq("is_active", true);
      if (error) throw error;
      if (data) subscriptions.push(...(data as PushSubscriptionRow[]));
    }

    if (subscriptions.length === 0) {
      return new Response(
        JSON.stringify({
          sent: 0,
          failed: 0,
          deactivated: 0,
          total: 0,
          subscriptions: 0,
          fcmConfigured: Boolean(firebaseSaRaw.trim()),
          webpushConfigured: Boolean(vapidPublicKey.trim() && vapidPrivateJwk.trim()),
          diagnostics: ["no_active_subscriptions"],
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    let firebaseSa: ServiceAccountJson | null = null;
    let fcmAccessToken = "";
    const diagnostics = new Set<string>();
    if (firebaseSaRaw.trim() && subscriptions.some((s) => s.provider === "fcm")) {
      try {
        firebaseSa = JSON.parse(firebaseSaRaw) as ServiceAccountJson;
        fcmAccessToken = await getFirebaseAccessToken(firebaseSa);
      } catch (e) {
        console.error("Failed to initialize Firebase FCM v1 auth:", e);
        diagnostics.add(
          `firebase_auth_error:${e instanceof Error ? e.message.slice(0, 120) : "unknown"}`,
        );
      }
    } else if (subscriptions.some((s) => s.provider === "fcm") && !firebaseSaRaw.trim()) {
      diagnostics.add("missing_firebase_service_account");
    }

    const expiredIds: string[] = [];
    let sentCount = 0;
    let failedCount = 0;

    // Dispatch in parallel batches of 25
    const BATCH = 25;
    for (let i = 0; i < subscriptions.length; i += BATCH) {
      const batch = subscriptions.slice(i, i + BATCH);
      await Promise.all(
        batch.map(async (sub) => {
          const targetLink = sub.is_admin ? adminLink : defaultLink;
          const webPayload = JSON.stringify({
            title,
            body: message,
            type: notifType,
            link: targetLink,
            event_key: eventKey,
            notification_id: notificationId,
            sound,
            icon: "/icons/icon-192x192.png",
            badge: "/icons/badge-72x72.png",
            tag: notificationId ? `fatureaqui-${notificationId}` : `fatureaqui-${eventKey}`,
            timestamp: Date.now(),
          });

          try {
            if (sub.provider === "webpush") {
              if (!vapidPublicKey || !vapidPrivateJwk) {
                failedCount++;
                diagnostics.add("missing_vapid_keys");
                return;
              }
              const res = await sendWebPush(sub, webPayload, vapidPublicKey, vapidPrivateJwk, vapidSubject);
              if (res.ok) sentCount++;
              else {
                failedCount++;
                if (res.error) diagnostics.add(res.error.slice(0, 140));
                if (res.expired) expiredIds.push(sub.id);
              }
            } else if (sub.provider === "fcm") {
              if (!firebaseSa || !fcmAccessToken) {
                failedCount++;
                diagnostics.add(
                  firebaseSaRaw.trim() ? "firebase_token_unavailable" : "missing_firebase_service_account",
                );
                return;
              }
              const res = await sendFcmPush(sub, firebaseSa, fcmAccessToken, {
                title,
                message,
                link: targetLink,
                type: notifType,
                event_key: eventKey,
                notification_id: notificationId,
                sound,
              });
              if (res.ok) sentCount++;
              else {
                failedCount++;
                if (res.error) diagnostics.add(res.error.slice(0, 140));
                if (res.expired) expiredIds.push(sub.id);
              }
            }
          } catch (err) {
            failedCount++;
            diagnostics.add(err instanceof Error ? err.message.slice(0, 140) : "dispatch_error");
            console.error("Push dispatch error for sub", sub.id, err);
          }
        }),
      );
    }

    if (expiredIds.length > 0) {
      await adminClient
        .from("push_subscriptions")
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .in("id", expiredIds);
    }

    return new Response(
      JSON.stringify({
        sent: sentCount,
        failed: failedCount,
        deactivated: expiredIds.length,
        total: subscriptions.length,
        fcmConfigured: Boolean(firebaseSaRaw.trim()),
        webpushConfigured: Boolean(vapidPublicKey.trim() && vapidPrivateJwk.trim()),
        diagnostics: Array.from(diagnostics),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Erro ao enviar push notifications";
    console.error("send-push-notification fatal error:", err);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
