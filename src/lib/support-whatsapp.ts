export const FALLBACK_WHATSAPP_SUPPORT_GROUP_URL =
  "https://chat.whatsapp.com/HsqRdFKpM3TAp98i9HmkTn";

/**
 * Normalizes a Mozambican or international phone string into digits suitable for wa.me links.
 * Returns null if the string has too few digits to be a valid WhatsApp phone number.
 */
export function normalizeWhatsAppPhone(raw?: string | null): string | null {
  const digits = String(raw ?? "").replace(/[^\d]/g, "");
  if (!digits) return null;
  if (digits.length === 9 && digits.startsWith("8")) {
    return `258${digits}`;
  }
  if (digits.startsWith("00") && digits.length >= 11) {
    return digits.slice(2);
  }
  if (digits.length >= 10) {
    return digits;
  }
  return null;
}

export interface SupportWhatsAppContext {
  supportPhone?: string | null;
  companyName?: string | null;
  userEmail?: string | null;
  ticketSubject?: string | null;
  currentPath?: string | null;
}

/**
 * Builds the official WhatsApp support URL using `system_settings.support_phone` when configured,
 * falling back cleanly to the official FatureAqui WhatsApp channel if no direct number is set yet.
 */
export function buildSupportWhatsAppUrl(ctx: SupportWhatsAppContext = {}): {
  url: string;
  hasDirectNumber: boolean;
  normalizedPhone: string | null;
} {
  const normalizedPhone = normalizeWhatsAppPhone(ctx.supportPhone);
  if (!normalizedPhone) {
    return {
      url: FALLBACK_WHATSAPP_SUPPORT_GROUP_URL,
      hasDirectNumber: false,
      normalizedPhone: null,
    };
  }

  const lines: string[] = [
    "Olá equipa de Suporte FatureAqui! Preciso de ajuda no sistema.",
  ];
  if (ctx.companyName?.trim()) {
    lines.push(`• Empresa: ${ctx.companyName.trim()}`);
  }
  if (ctx.userEmail?.trim()) {
    lines.push(`• Conta: ${ctx.userEmail.trim()}`);
  }
  if (ctx.ticketSubject?.trim()) {
    lines.push(`• Assunto / Ticket: ${ctx.ticketSubject.trim()}`);
  }
  if (ctx.currentPath?.trim()) {
    lines.push(`• Página: ${ctx.currentPath.trim()}`);
  }

  const encoded = encodeURIComponent(lines.join("\n"));
  return {
    url: `https://wa.me/${normalizedPhone}?text=${encoded}`,
    hasDirectNumber: true,
    normalizedPhone,
  };
}
