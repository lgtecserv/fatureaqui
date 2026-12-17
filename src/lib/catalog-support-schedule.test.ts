import assert from "node:assert/strict";
import test from "node:test";
import {
  DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH,
  PRODUCT_DESCRIPTION_MAX_LENGTH,
  PRODUCT_NAME_MAX_LENGTH,
  buildDocumentItemDescription,
} from "./utils/catalogLimits.ts";
import {
  FALLBACK_WHATSAPP_SUPPORT_GROUP_URL,
  buildSupportWhatsAppUrl,
  normalizeWhatsAppPhone,
} from "./support-whatsapp.ts";
import {
  buildWhatsAppReminderUrl,
  getScheduleRemainingAmount,
  isSchedulePartiallyPaid,
} from "./utils/paymentScheduleMath.ts";

test("catalogLimits enforces safe document item description length even for legacy long descriptions", () => {
  assert.equal(PRODUCT_NAME_MAX_LENGTH, 80);
  assert.equal(PRODUCT_DESCRIPTION_MAX_LENGTH, 140);
  assert.equal(DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH, 180);

  const short = buildDocumentItemDescription("Email Corporativo", "Domínio personalizado e webmail");
  assert.equal(short, "Email Corporativo - Domínio personalizado e webmail");

  const hugeDescription = "A".repeat(400);
  const safe = buildDocumentItemDescription("Email Corporativo", hugeDescription);
  assert.equal(safe.length, DOCUMENT_ITEM_DESCRIPTION_MAX_LENGTH);
  assert.ok(safe.endsWith("…"));
  assert.ok(safe.startsWith("Email Corporativo - "));
});

test("support-whatsapp normalizes Mozambican/international numbers and falls back safely", () => {
  assert.equal(normalizeWhatsAppPhone("84 123 4567"), "258841234567");
  assert.equal(normalizeWhatsAppPhone("+258 86 100 0050"), "258861000050");
  assert.equal(normalizeWhatsAppPhone(""), null);
  assert.equal(normalizeWhatsAppPhone("12345"), null);

  const direct = buildSupportWhatsAppUrl({
    supportPhone: "+258 84 123 4567",
    companyName: "LG TecServ",
    userEmail: "cliente@empresa.co.mz",
    ticketSubject: "Erro na fatura",
  });
  assert.equal(direct.hasDirectNumber, true);
  assert.ok(direct.url.startsWith("https://wa.me/258841234567?text="));
  assert.match(decodeURIComponent(direct.url), /LG TecServ/);
  assert.match(decodeURIComponent(direct.url), /Erro na fatura/);

  const fallback = buildSupportWhatsAppUrl({ supportPhone: "" });
  assert.equal(fallback.hasDirectNumber, false);
  assert.equal(fallback.url, FALLBACK_WHATSAPP_SUPPORT_GROUP_URL);
});

test("payment schedule remaining balance & partial status math work accurately", () => {
  const unpaid = { amount: 6612, paid_amount: 0, status: "pending" as const };
  assert.equal(getScheduleRemainingAmount(unpaid), 6612);
  assert.equal(isSchedulePartiallyPaid(unpaid), false);

  const partial = { amount: 6612, paid_amount: 2000, status: "overdue" as const };
  assert.equal(getScheduleRemainingAmount(partial), 4612);
  assert.equal(isSchedulePartiallyPaid(partial), true);

  const paid = { amount: 6612, paid_amount: 6612, status: "paid" as const };
  assert.equal(getScheduleRemainingAmount(paid), 0);
  assert.equal(isSchedulePartiallyPaid(paid), false);

  const cancelled = { amount: 6612, paid_amount: 1000, status: "cancelled" as const };
  assert.equal(getScheduleRemainingAmount(cancelled), 0);
  assert.equal(isSchedulePartiallyPaid(cancelled), false);
});

test("WhatsApp payment reminder uses remaining balance for partial schedules", () => {
  const url = buildWhatsAppReminderUrl(
    {
      counterparty_name: "Dc service",
      counterparty_phone: "841234567",
      title: "Cobrança Fatura FT 2026/4",
      amount: 6612,
      paid_amount: 2000,
      status: "overdue",
      due_date: "2026-12-10",
      payment_method: "mpesa",
      payment_account_details: "M-Pesa 84 000 0000",
    },
    { name: "LG TecServ" },
  );
  assert.ok(url);
  const decoded = decodeURIComponent(url);
  assert.match(decoded, /Valor remanescente pendente/);
  assert.match(decoded, /4\s?612,00 MT/);
});
