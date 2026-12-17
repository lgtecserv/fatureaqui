import type { Document, DocumentStatus } from "@/types";

export interface InvoiceBalanceInfo {
  documentId: string;
  invoiceNumber: string;
  originalTotal: number;
  creditNotesTotal: number;
  debitNotesTotal: number;
  netTotal: number;
  paidAmount: number;
  remainingAmount: number;
  effectiveStatus: DocumentStatus;
}

export interface FinancialMetrics {
  earnedToday: number;
  earnedMonth: number;
  earnedPrevMonth: number;
  earnedDeltaPct: number;
  earnedTotal: number;
  receiptsMonth: number;
  cashSalesMonth: number;
  invoicedToday: number;
  invoicedMonth: number;
  invoicedPrevMonth: number;
  invoicedDeltaPct: number;
  ftCountMonth: number;
  ftCountPrevMonth: number;
  ftCountDeltaPct: number;
  pendingTotal: number;
  pendingCount: number;
  canceledMonth: number;
  draftsCount: number;
  activeClientsMonth: number;
  activeClientsPrevMonth: number;
  activeClientsDeltaPct: number;
  invoiceBalancesByNumber: Record<string, InvoiceBalanceInfo>;
  invoiceBalancesById: Record<string, InvoiceBalanceInfo>;
}

export type ChartPeriod = "week" | "month" | "year";

export interface FinancialChartPoint {
  label: string;
  earned: number;
  invoiced: number;
}

/** Format a local Date as YYYY-MM-DD without UTC timezone drift. */
export function toLocalIsoDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Parse YYYY-MM-DD into numeric components without timezone shifts. */
export function parseIsoDateParts(dateStr?: string | null): { year: number; month: number; day: number } | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  if (!match) return null;
  return {
    year: Number(match[1]),
    month: Number(match[2]) - 1, // 0-indexed like Date.getMonth()
    day: Number(match[3]),
  };
}

function calcDeltaPct(current: number, previous: number): number {
  if (previous <= 0) {
    return current > 0 ? 100 : 0;
  }
  return Math.round(((current - previous) / previous) * 100);
}

/** Check if a document is finalized (neither draft nor canceled). */
export function isActiveIssuedDoc(doc: Pick<Document, "status">): boolean {
  const s = (doc.status || "").toLowerCase();
  return s !== "cancelado" && s !== "rascunho";
}

/**
 * Compute consistent financial metrics across Dashboard and Documents pages.
 * - Real company earnings ("Ganho Real") come strictly from Receipts (RC) and Cash Sales (VD).
 * - Invoices (FT) represent billed credit ("Faturado") and remain "Por Receber" until RC/NC cover them.
 */
export function computeFinancialMetrics(documents: Document[], referenceDate: Date = new Date()): FinancialMetrics {
  const todayIso = toLocalIsoDate(referenceDate);
  const currentMonth = referenceDate.getMonth();
  const currentYear = referenceDate.getFullYear();
  const prevMonth = currentMonth === 0 ? 11 : currentMonth - 1;
  const prevYear = currentMonth === 0 ? currentYear - 1 : currentYear;

  const isInMonth = (dateStr: string | undefined | null, m: number, y: number): boolean => {
    const parts = parseIsoDateParts(dateStr);
    return !!parts && parts.month === m && parts.year === y;
  };

  // Aggregate linked RC, NC, ND by referenced invoice number
  const rcByInvoice: Record<string, number> = {};
  const ncByInvoice: Record<string, number> = {};
  const ndByInvoice: Record<string, number> = {};

  for (const doc of documents) {
    if (!isActiveIssuedDoc(doc) || !doc.reference_invoice) continue;
    const ref = doc.reference_invoice.trim();
    const total =
      doc.type === "RC"
        ? Number(doc.amount_paid ?? doc.total) || 0
        : Number(doc.total) || 0;
    if (doc.type === "RC") {
      rcByInvoice[ref] = (rcByInvoice[ref] || 0) + total;
    } else if (doc.type === "NC") {
      ncByInvoice[ref] = (ncByInvoice[ref] || 0) + total;
    } else if (doc.type === "ND") {
      ndByInvoice[ref] = (ndByInvoice[ref] || 0) + total;
    }
  }

  const invoiceBalancesByNumber: Record<string, InvoiceBalanceInfo> = {};
  const invoiceBalancesById: Record<string, InvoiceBalanceInfo> = {};

  let pendingTotal = 0;
  let pendingCount = 0;

  for (const doc of documents) {
    if (doc.type !== "FT") continue;
    const originalTotal = Number(doc.total) || 0;
    const status = (doc.status || "emitido").toLowerCase() as DocumentStatus;

    if (status === "rascunho" || status === "cancelado") {
      const info: InvoiceBalanceInfo = {
        documentId: doc.id,
        invoiceNumber: doc.number,
        originalTotal,
        creditNotesTotal: 0,
        debitNotesTotal: 0,
        netTotal: originalTotal,
        paidAmount: 0,
        remainingAmount: 0,
        effectiveStatus: status,
      };
      invoiceBalancesByNumber[doc.number] = info;
      invoiceBalancesById[doc.id] = info;
      continue;
    }

    const creditNotesTotal = ncByInvoice[doc.number] || 0;
    const debitNotesTotal = ndByInvoice[doc.number] || 0;
    const paidAmount = rcByInvoice[doc.number] || 0;
    const netTotal = Math.max(0, originalTotal + debitNotesTotal - creditNotesTotal);
    const remainingAmount = Math.max(0, netTotal - paidAmount);

    let effectiveStatus: DocumentStatus = "emitido";
    if (remainingAmount <= 0.01 && (paidAmount > 0 || creditNotesTotal >= originalTotal)) {
      effectiveStatus = "pago";
    } else if (paidAmount > 0.01) {
      effectiveStatus = "parcial";
    } else if (status === "pago") {
      // Respect explicit paid flag if set historically
      effectiveStatus = "pago";
    }

    const effectiveRemaining = effectiveStatus === "pago" ? 0 : remainingAmount;

    if (effectiveRemaining > 0.01) {
      pendingTotal += effectiveRemaining;
      pendingCount += 1;
    }

    const info: InvoiceBalanceInfo = {
      documentId: doc.id,
      invoiceNumber: doc.number,
      originalTotal,
      creditNotesTotal,
      debitNotesTotal,
      netTotal,
      paidAmount,
      remainingAmount: effectiveRemaining,
      effectiveStatus,
    };
    invoiceBalancesByNumber[doc.number] = info;
    invoiceBalancesById[doc.id] = info;
  }

  let earnedToday = 0;
  let earnedMonth = 0;
  let earnedPrevMonth = 0;
  let earnedTotal = 0;
  let receiptsMonth = 0;
  let cashSalesMonth = 0;

  let invoicedToday = 0;
  let invoicedMonth = 0;
  let invoicedPrevMonth = 0;
  let ftCountMonth = 0;
  let ftCountPrevMonth = 0;

  let canceledMonth = 0;
  let draftsCount = 0;

  const clientsMonth = new Set<string>();
  const clientsPrevMonth = new Set<string>();

  for (const doc of documents) {
    const status = (doc.status || "").toLowerCase();
    const total = Number(doc.total) || 0;
    const inCurMonth = isInMonth(doc.date, currentMonth, currentYear);
    const inPrevMonth = isInMonth(doc.date, prevMonth, prevYear);

    if (status === "rascunho") {
      draftsCount += 1;
      continue;
    }

    if (status === "cancelado") {
      if (inCurMonth && ["FT", "VD", "RC", "NC", "ND"].includes(doc.type)) {
        canceledMonth += total;
      }
      continue;
    }

    // Active emitted documents
    if (doc.type === "RC" || doc.type === "VD") {
      earnedTotal += total;
      if (doc.date === todayIso) {
        earnedToday += total;
      }
      if (inCurMonth) {
        earnedMonth += total;
        if (doc.type === "RC") receiptsMonth += total;
        if (doc.type === "VD") cashSalesMonth += total;
      }
      if (inPrevMonth) {
        earnedPrevMonth += total;
      }
    }

    if (doc.type === "FT") {
      if (doc.date === todayIso) invoicedToday += total;
      if (inCurMonth) {
        invoicedMonth += total;
        ftCountMonth += 1;
      }
      if (inPrevMonth) {
        invoicedPrevMonth += total;
        ftCountPrevMonth += 1;
      }
    } else if (doc.type === "ND") {
      if (doc.date === todayIso) invoicedToday += total;
      if (inCurMonth) invoicedMonth += total;
      if (inPrevMonth) invoicedPrevMonth += total;
    } else if (doc.type === "NC") {
      if (doc.date === todayIso) invoicedToday -= total;
      if (inCurMonth) invoicedMonth -= total;
      if (inPrevMonth) invoicedPrevMonth -= total;
    }

    if (["FT", "VD", "RC", "NC", "ND"].includes(doc.type) && doc.client_name) {
      const normalized = doc.client_name.trim().toLowerCase();
      if (inCurMonth) clientsMonth.add(normalized);
      if (inPrevMonth) clientsPrevMonth.add(normalized);
    }
  }

  const safeInvoicedToday = Math.max(0, invoicedToday);
  const safeInvoicedMonth = Math.max(0, invoicedMonth);
  const safeInvoicedPrevMonth = Math.max(0, invoicedPrevMonth);

  return {
    earnedToday,
    earnedMonth,
    earnedPrevMonth,
    earnedDeltaPct: calcDeltaPct(earnedMonth, earnedPrevMonth),
    earnedTotal,
    receiptsMonth,
    cashSalesMonth,
    invoicedToday: safeInvoicedToday,
    invoicedMonth: safeInvoicedMonth,
    invoicedPrevMonth: safeInvoicedPrevMonth,
    invoicedDeltaPct: calcDeltaPct(safeInvoicedMonth, safeInvoicedPrevMonth),
    ftCountMonth,
    ftCountPrevMonth,
    ftCountDeltaPct: calcDeltaPct(ftCountMonth, ftCountPrevMonth),
    pendingTotal,
    pendingCount,
    canceledMonth,
    draftsCount,
    activeClientsMonth: clientsMonth.size,
    activeClientsPrevMonth: clientsPrevMonth.size,
    activeClientsDeltaPct: calcDeltaPct(clientsMonth.size, clientsPrevMonth.size),
    invoiceBalancesByNumber,
    invoiceBalancesById,
  };
}

/** Resolve effective display status for any document (accounting for linked RC/NC/ND on FT). */
export function getEffectiveDocumentStatus(
  doc: Pick<Document, "id" | "type" | "status">,
  metrics?: Pick<FinancialMetrics, "invoiceBalancesById">,
): DocumentStatus {
  const raw = (doc.status || "emitido").toLowerCase() as DocumentStatus;
  if (raw === "rascunho" || raw === "cancelado") return raw;
  if (doc.type === "FT" && metrics?.invoiceBalancesById[doc.id]) {
    return metrics.invoiceBalancesById[doc.id].effectiveStatus;
  }
  return raw;
}

/** Build chart data points for Week (last 7 days), Month (days in current month), or Year (12 months). */
export function buildFinancialChartSeries(
  documents: Document[],
  period: ChartPeriod,
  referenceDate: Date = new Date(),
): FinancialChartPoint[] {
  const activeDocs = documents.filter(isActiveIssuedDoc);

  if (period === "week") {
    const weekdayShort = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
    const points: FinancialChartPoint[] = [];
    const byDate: Record<string, { earned: number; invoiced: number }> = {};

    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(referenceDate);
      d.setDate(referenceDate.getDate() - offset);
      const iso = toLocalIsoDate(d);
      const label = `${weekdayShort[d.getDay()]} ${String(d.getDate()).padStart(2, "0")}`;
      const bucket = { earned: 0, invoiced: 0 };
      byDate[iso] = bucket;
      points.push({ label, earned: 0, invoiced: 0 });
    }

    for (const doc of activeDocs) {
      const bucket = byDate[doc.date];
      if (!bucket) continue;
      const total = Number(doc.total) || 0;
      if (doc.type === "RC" || doc.type === "VD") bucket.earned += total;
      if (doc.type === "FT" || doc.type === "ND") bucket.invoiced += total;
      if (doc.type === "NC") bucket.invoiced -= total;
    }

    let idx = 0;
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(referenceDate);
      d.setDate(referenceDate.getDate() - offset);
      const iso = toLocalIsoDate(d);
      points[idx].earned = Math.max(0, Math.round(byDate[iso].earned * 100) / 100);
      points[idx].invoiced = Math.max(0, Math.round(byDate[iso].invoiced * 100) / 100);
      idx++;
    }
    return points;
  }

  if (period === "month") {
    const year = referenceDate.getFullYear();
    const month = referenceDate.getMonth();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const buckets = Array.from({ length: daysInMonth }, () => ({ earned: 0, invoiced: 0 }));

    for (const doc of activeDocs) {
      const parts = parseIsoDateParts(doc.date);
      if (!parts || parts.year !== year || parts.month !== month) continue;
      const idx = parts.day - 1;
      if (idx < 0 || idx >= daysInMonth) continue;
      const total = Number(doc.total) || 0;
      if (doc.type === "RC" || doc.type === "VD") buckets[idx].earned += total;
      if (doc.type === "FT" || doc.type === "ND") buckets[idx].invoiced += total;
      if (doc.type === "NC") buckets[idx].invoiced -= total;
    }

    return buckets.map((b, i) => ({
      label: String(i + 1).padStart(2, "0"),
      earned: Math.max(0, Math.round(b.earned * 100) / 100),
      invoiced: Math.max(0, Math.round(b.invoiced * 100) / 100),
    }));
  }

  // Year view: Jan - Dez
  const year = referenceDate.getFullYear();
  const months = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const buckets = Array.from({ length: 12 }, () => ({ earned: 0, invoiced: 0 }));

  for (const doc of activeDocs) {
    const parts = parseIsoDateParts(doc.date);
    if (!parts || parts.year !== year) continue;
    const total = Number(doc.total) || 0;
    if (doc.type === "RC" || doc.type === "VD") buckets[parts.month].earned += total;
    if (doc.type === "FT" || doc.type === "ND") buckets[parts.month].invoiced += total;
    if (doc.type === "NC") buckets[parts.month].invoiced -= total;
  }

  return months.map((m, i) => ({
    label: m,
    earned: Math.max(0, Math.round(buckets[i].earned * 100) / 100),
    invoiced: Math.max(0, Math.round(buckets[i].invoiced * 100) / 100),
  }));
}

export interface RangeFinancialSummary {
  earned: number;
  earnedPrev: number;
  earnedDeltaPct: number;
  receipts: number;
  cashSales: number;
  invoiced: number;
  invoicedPrev: number;
  invoicedDeltaPct: number;
  ftCount: number;
  pendingTotal: number;
  pendingCount: number;
  canceledTotal: number;
  draftsCount: number;
  activeClients: number;
  activeClientsDeltaPct: number;
}

/**
 * Compute metrics scoped to an arbitrary [startIso..endIso] window while preserving
 * global FT payment settlement state from `baseMetrics`.
 */
export function computeRangeFinancialMetrics(
  documents: Document[],
  baseMetrics: FinancialMetrics,
  startIso: string | null,
  endIso: string | null,
  prevStartIso: string | null = null,
  prevEndIso: string | null = null,
): RangeFinancialSummary {
  const inBounds = (dateStr: string | undefined | null, s: string | null, e: string | null) => {
    if (!s && !e) return true;
    if (!dateStr) return false;
    const norm = dateStr.trim().slice(0, 10);
    if (s && norm < s) return false;
    if (e && norm > e) return false;
    return true;
  };

  let earned = 0;
  let earnedPrev = 0;
  let receipts = 0;
  let cashSales = 0;
  let invoiced = 0;
  let invoicedPrev = 0;
  let ftCount = 0;
  let pendingTotal = 0;
  let pendingCount = 0;
  let canceledTotal = 0;
  let draftsCount = 0;
  const clients = new Set<string>();
  const prevClients = new Set<string>();

  for (const doc of documents) {
    const status = (doc.status || "").toLowerCase();
    const total = Number(doc.total) || 0;
    const inCur = inBounds(doc.date, startIso, endIso);
    const inPrev = Boolean(prevStartIso || prevEndIso) && inBounds(doc.date, prevStartIso, prevEndIso);

    if (status === "rascunho") {
      if (inCur) draftsCount += 1;
      continue;
    }

    if (status === "cancelado") {
      if (inCur && ["FT", "VD", "RC", "NC", "ND"].includes(doc.type)) {
        canceledTotal += total;
      }
      continue;
    }

    if (doc.type === "RC" || doc.type === "VD") {
      if (inCur) {
        earned += total;
        if (doc.type === "RC") receipts += total;
        if (doc.type === "VD") cashSales += total;
      }
      if (inPrev) earnedPrev += total;
    }

    if (doc.type === "FT") {
      if (inCur) {
        invoiced += total;
        ftCount += 1;
        const bal = baseMetrics.invoiceBalancesById[doc.id];
        if (bal && bal.remainingAmount > 0.01) {
          pendingTotal += bal.remainingAmount;
          pendingCount += 1;
        }
      }
      if (inPrev) invoicedPrev += total;
    } else if (doc.type === "ND") {
      if (inCur) invoiced += total;
      if (inPrev) invoicedPrev += total;
    } else if (doc.type === "NC") {
      if (inCur) invoiced -= total;
      if (inPrev) invoicedPrev -= total;
    }

    if (["FT", "VD", "RC", "NC", "ND"].includes(doc.type) && doc.client_name) {
      const normalized = doc.client_name.trim().toLowerCase();
      if (inCur) clients.add(normalized);
      if (inPrev) prevClients.add(normalized);
    }
  }

  const safeInvoiced = Math.max(0, invoiced);
  const safeInvoicedPrev = Math.max(0, invoicedPrev);

  return {
    earned,
    earnedPrev,
    earnedDeltaPct: calcDeltaPct(earned, earnedPrev),
    receipts,
    cashSales,
    invoiced: safeInvoiced,
    invoicedPrev: safeInvoicedPrev,
    invoicedDeltaPct: calcDeltaPct(safeInvoiced, safeInvoicedPrev),
    ftCount,
    pendingTotal,
    pendingCount,
    canceledTotal,
    draftsCount,
    activeClients: clients.size,
    activeClientsDeltaPct: calcDeltaPct(clients.size, prevClients.size),
  };
}
