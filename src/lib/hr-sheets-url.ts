export function validateAppsScriptWebAppUrl(rawUrl?: string | null): {
  valid: boolean;
  reason?: string;
} {
  const clean = String(rawUrl || "").trim();
  if (!clean) {
    return {
      valid: false,
      reason: "Configure primeiro o URL da App da Web do Google Apps Script (/exec).",
    };
  }
  if (/docs\.google\.com\/spreadsheets/i.test(clean)) {
    return {
      valid: false,
      reason:
        "Colou o URL da folha Google Sheets no campo da App da Web. No campo da direita deve colar o URL do Apps Script terminado em /exec.",
    };
  }
  if (/script\.google\.com\/home\/projects\//i.test(clean) || /\/edit(\?|$|#)/i.test(clean)) {
    return {
      valid: false,
      reason:
        "Colou o link do Editor do Apps Script (/home/projects/...). No editor clique em Implementar → Nova implementação → App da Web e copie o URL que termina em /exec.",
    };
  }
  try {
    const parsed = new URL(clean);
    if (
      parsed.protocol !== "https:" ||
      parsed.hostname !== "script.google.com" ||
      (!parsed.pathname.startsWith("/macros/") && !parsed.pathname.startsWith("/a/"))
    ) {
      return {
        valid: false,
        reason:
          "URL do Apps Script inválido. Deve começar por https://script.google.com/macros/s/.../exec",
      };
    }
    return { valid: true };
  } catch {
    return {
      valid: false,
      reason:
        "URL da App da Web inválido. Confirme o formato https://script.google.com/macros/s/.../exec",
    };
  }
}
