import "./lib/error-capture";

import { consumeLastCapturedError } from "./lib/error-capture";
import { renderErrorPage } from "./lib/error-page";
import { validateAppsScriptWebAppUrl } from "./lib/hr-sheets-url";

type ServerEntry = {
  fetch: (request: Request, env: unknown, ctx: unknown) => Promise<Response> | Response;
};

let serverEntryPromise: Promise<ServerEntry> | undefined;

async function getServerEntry(): Promise<ServerEntry> {
  if (!serverEntryPromise) {
    serverEntryPromise = import("@tanstack/react-start/server-entry").then(
      (m) => (m.default ?? m) as ServerEntry,
    );
  }
  return serverEntryPromise;
}

// h3 swallows in-handler throws into a normal 500 Response with body
// {"unhandled":true,"message":"HTTPError"} — try/catch alone never fires for those.
async function normalizeCatastrophicSsrResponse(response: Response): Promise<Response> {
  if (response.status < 500) return response;
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return response;

  const body = await response.clone().text();
  if (!isH3SwallowedErrorBody(body)) return response;

  console.error(consumeLastCapturedError() ?? new Error(`h3 swallowed SSR error: ${body}`));
  return new Response(renderErrorPage(`h3 swallowed SSR error: ${body}`), {
    status: 500,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

function isH3SwallowedErrorBody(body: string): boolean {
  try {
    const payload = JSON.parse(body) as { unhandled?: unknown; message?: unknown };
    return payload.unhandled === true && payload.message === "HTTPError";
  } catch {
    return false;
  }
}

async function handleHrSheetsProxy(request: Request): Promise<Response> {
  if (request.method !== "POST") {
    return Response.json({ ok: false, error: "Method not allowed" }, { status: 405 });
  }
  try {
    const reqJson = (await request.json()) as {
      webhookUrl?: string;
      method?: "GET" | "POST";
      body?: Record<string, unknown>;
    };
    const rawUrl = String(reqJson.webhookUrl || "").trim();
    const urlCheck = validateAppsScriptWebAppUrl(rawUrl);
    if (!urlCheck.valid) {
      return Response.json(
        { ok: false, error: urlCheck.reason || "URL do Google Apps Script inválido." },
        { status: 400 },
      );
    }

    const useGet = reqJson.method === "GET";
    let targetUrl = rawUrl;
    if (useGet && reqJson.body && typeof reqJson.body === "object") {
      const u = new URL(rawUrl);
      for (const [k, v] of Object.entries(reqJson.body)) {
        if (v !== undefined && v !== null) u.searchParams.set(k, String(v));
      }
      targetUrl = u.toString();
    }

    const upstream = await fetch(targetUrl, {
      method: useGet ? "GET" : "POST",
      redirect: "follow",
      ...(useGet
        ? {}
        : {
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(reqJson.body || {}),
          }),
    });

    const rawText = await upstream.text();
    const trimmed = rawText.trim();

    if (!upstream.ok) {
      return Response.json(
        {
          ok: false,
          error: `Google Sheets devolveu HTTP ${upstream.status}. Verifique o URL /exec e a publicação do script.`,
        },
        { status: 502 },
      );
    }

    if (trimmed.startsWith("<") || /accounts\.google\.com/i.test(trimmed)) {
      return Response.json(
        {
          ok: false,
          error:
            "O Google Apps Script pediu login em vez de responder JSON. Na implementação da App da Web, confirme: Executar como 'Eu' e Quem tem acesso: 'Qualquer pessoa'.",
        },
        { status: 502 },
      );
    }

    try {
      const data = JSON.parse(trimmed) as Record<string, unknown>;
      return Response.json({ ok: true, data });
    } catch {
      return Response.json(
        {
          ok: false,
          error: `Resposta inesperada do Google Apps Script: ${trimmed.slice(0, 160)}`,
        },
        { status: 502 },
      );
    }
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : "Erro ao comunicar com o Google Apps Script.",
      },
      { status: 500 },
    );
  }
}

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    try {
      const url = new URL(request.url);
      if (url.pathname === "/api/hr-sheets-proxy") {
        return await handleHrSheetsProxy(request);
      }

      const handler = await getServerEntry();
      const response = await handler.fetch(request, env, ctx);
      return await normalizeCatastrophicSsrResponse(response);
    } catch (error) {
      console.error(error);
      const errStr = error instanceof Error ? (error.stack || error.message) : String(error);
      return new Response(renderErrorPage(errStr), {
        status: 500,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  },
};
