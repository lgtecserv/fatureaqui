import { parseIsoDateParts, toLocalIsoDate } from "@/lib/utils/financialMetrics";

export type PeriodPreset = "all" | "daily" | "weekly" | "monthly" | "annual" | "custom";

export interface PeriodFilterState {
  preset: PeriodPreset;
  anchorDate: string; // YYYY-MM-DD
  customStart: string; // YYYY-MM-DD
  customEnd: string; // YYYY-MM-DD
}

export interface ComputedPeriodRange {
  preset: PeriodPreset;
  isFiltered: boolean;
  startIso: string | null;
  endIso: string | null;
  prevStartIso: string | null;
  prevEndIso: string | null;
  label: string;
  shortLabel: string;
  comparisonLabel: string;
}

const PT_MONTHS_SHORT = [
  "Jan",
  "Fev",
  "Mar",
  "Abr",
  "Mai",
  "Jun",
  "Jul",
  "Ago",
  "Set",
  "Out",
  "Nov",
  "Dez",
];

const PT_MONTHS_FULL = [
  "Janeiro",
  "Fevereiro",
  "Março",
  "Abril",
  "Maio",
  "Junho",
  "Julho",
  "Agosto",
  "Setembro",
  "Outubro",
  "Novembro",
  "Dezembro",
];

export function createInitialPeriodFilter(defaultPreset: PeriodPreset = "all"): PeriodFilterState {
  const today = toLocalIsoDate();
  return {
    preset: defaultPreset,
    anchorDate: today,
    customStart: today,
    customEnd: today,
  };
}

function parseAnchorToLocalDate(iso: string): Date {
  const parts = parseIsoDateParts(iso);
  if (!parts) return new Date();
  return new Date(parts.year, parts.month, parts.day);
}

function addDaysLocal(base: Date, days: number): Date {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() + days);
  return d;
}

function formatDayMonth(d: Date): string {
  return `${String(d.getDate()).padStart(2, "0")} ${PT_MONTHS_SHORT[d.getMonth()]}`;
}

export function shiftPeriodAnchor(
  state: PeriodFilterState,
  delta: -1 | 1,
): PeriodFilterState {
  const base = parseAnchorToLocalDate(state.anchorDate);
  if (state.preset === "daily") {
    return { ...state, anchorDate: toLocalIsoDate(addDaysLocal(base, delta)) };
  }
  if (state.preset === "weekly") {
    return { ...state, anchorDate: toLocalIsoDate(addDaysLocal(base, delta * 7)) };
  }
  if (state.preset === "monthly") {
    const next = new Date(base.getFullYear(), base.getMonth() + delta, 1);
    return { ...state, anchorDate: toLocalIsoDate(next) };
  }
  if (state.preset === "annual") {
    const next = new Date(base.getFullYear() + delta, base.getMonth(), 1);
    return { ...state, anchorDate: toLocalIsoDate(next) };
  }
  return state;
}

export function computePeriodRange(state: PeriodFilterState): ComputedPeriodRange {
  const todayIso = toLocalIsoDate();
  const base = parseAnchorToLocalDate(state.anchorDate);

  if (state.preset === "all") {
    return {
      preset: "all",
      isFiltered: false,
      startIso: null,
      endIso: null,
      prevStartIso: null,
      prevEndIso: null,
      label: "Todo o histórico",
      shortLabel: "Todos",
      comparisonLabel: "vs. mês anterior",
    };
  }

  if (state.preset === "daily") {
    const iso = toLocalIsoDate(base);
    const prev = toLocalIsoDate(addDaysLocal(base, -1));
    const isToday = iso === todayIso;
    return {
      preset: "daily",
      isFiltered: true,
      startIso: iso,
      endIso: iso,
      prevStartIso: prev,
      prevEndIso: prev,
      label: isToday
        ? `Hoje · ${formatDayMonth(base)} ${base.getFullYear()}`
        : `${formatDayMonth(base)} ${base.getFullYear()}`,
      shortLabel: isToday ? "Hoje" : formatDayMonth(base),
      comparisonLabel: "vs. dia anterior",
    };
  }

  if (state.preset === "weekly") {
    const jsDay = base.getDay(); // 0=Sun..6=Sat
    const mondayOffset = jsDay === 0 ? -6 : 1 - jsDay;
    const start = addDaysLocal(base, mondayOffset);
    const end = addDaysLocal(start, 6);
    const prevStart = addDaysLocal(start, -7);
    const prevEnd = addDaysLocal(start, -1);
    const startIso = toLocalIsoDate(start);
    const endIso = toLocalIsoDate(end);
    return {
      preset: "weekly",
      isFiltered: true,
      startIso,
      endIso,
      prevStartIso: toLocalIsoDate(prevStart),
      prevEndIso: toLocalIsoDate(prevEnd),
      label: `${formatDayMonth(start)} – ${formatDayMonth(end)} ${end.getFullYear()}`,
      shortLabel: "Semana",
      comparisonLabel: "vs. semana anterior",
    };
  }

  if (state.preset === "monthly") {
    const start = new Date(base.getFullYear(), base.getMonth(), 1);
    const end = new Date(base.getFullYear(), base.getMonth() + 1, 0);
    const prevStart = new Date(base.getFullYear(), base.getMonth() - 1, 1);
    const prevEnd = new Date(base.getFullYear(), base.getMonth(), 0);
    return {
      preset: "monthly",
      isFiltered: true,
      startIso: toLocalIsoDate(start),
      endIso: toLocalIsoDate(end),
      prevStartIso: toLocalIsoDate(prevStart),
      prevEndIso: toLocalIsoDate(prevEnd),
      label: `${PT_MONTHS_FULL[base.getMonth()]} ${base.getFullYear()}`,
      shortLabel: PT_MONTHS_SHORT[base.getMonth()],
      comparisonLabel: "vs. mês anterior",
    };
  }

  if (state.preset === "annual") {
    const y = base.getFullYear();
    return {
      preset: "annual",
      isFiltered: true,
      startIso: `${y}-01-01`,
      endIso: `${y}-12-31`,
      prevStartIso: `${y - 1}-01-01`,
      prevEndIso: `${y - 1}-12-31`,
      label: `Ano ${y}`,
      shortLabel: String(y),
      comparisonLabel: "vs. ano anterior",
    };
  }

  // Custom range
  const rawStart = state.customStart || todayIso;
  const rawEnd = state.customEnd || rawStart;
  const [startIso, endIso] = rawStart <= rawEnd ? [rawStart, rawEnd] : [rawEnd, rawStart];
  const sDate = parseAnchorToLocalDate(startIso);
  const eDate = parseAnchorToLocalDate(endIso);
  const diffDays = Math.max(1, Math.round((eDate.getTime() - sDate.getTime()) / 86400000) + 1);
  const prevEnd = addDaysLocal(sDate, -1);
  const prevStart = addDaysLocal(prevEnd, -(diffDays - 1));
  return {
    preset: "custom",
    isFiltered: true,
    startIso,
    endIso,
    prevStartIso: toLocalIsoDate(prevStart),
    prevEndIso: toLocalIsoDate(prevEnd),
    label: `${formatDayMonth(sDate)} – ${formatDayMonth(eDate)} ${eDate.getFullYear()}`,
    shortLabel: "Personalizado",
    comparisonLabel: "vs. período anterior",
  };
}

export function isIsoDateInBounds(
  dateStr: string | null | undefined,
  startIso: string | null,
  endIso: string | null,
): boolean {
  if (!startIso && !endIso) return true;
  if (!dateStr) return false;
  const normalized = dateStr.trim().slice(0, 10);
  if (startIso && normalized < startIso) return false;
  if (endIso && normalized > endIso) return false;
  return true;
}
