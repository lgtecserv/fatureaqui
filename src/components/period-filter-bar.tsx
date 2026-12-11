import { CalendarRange, ChevronLeft, ChevronRight, RotateCcw } from "lucide-react";
import {
  computePeriodRange,
  shiftPeriodAnchor,
  type PeriodFilterState,
  type PeriodPreset,
} from "@/lib/period-filter";
import { toLocalIsoDate } from "@/lib/utils/financialMetrics";

const PRESETS: { id: PeriodPreset; label: string }[] = [
  { id: "all", label: "Todos" },
  { id: "daily", label: "Diário" },
  { id: "weekly", label: "Semanal" },
  { id: "monthly", label: "Mensal" },
  { id: "annual", label: "Anual" },
  { id: "custom", label: "Personalizado" },
];

export function PeriodFilterBar({
  value,
  onChange,
  presets = PRESETS,
  compact = false,
}: {
  value: PeriodFilterState;
  onChange: (next: PeriodFilterState) => void;
  presets?: { id: PeriodPreset; label: string }[];
  compact?: boolean;
}) {
  const computed = computePeriodRange(value);
  const todayIso = toLocalIsoDate();
  const canStep =
    value.preset === "daily" ||
    value.preset === "weekly" ||
    value.preset === "monthly" ||
    value.preset === "annual";

  return (
    <div
      className={`flex flex-col gap-2 ${
        compact ? "" : "rounded-2xl border border-border bg-card/70 px-3.5 py-2.5 shadow-soft"
      } lg:flex-row lg:items-center lg:justify-between`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 pr-1 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          <CalendarRange className="h-3.5 w-3.5 text-primary" />
          Período:
        </span>
        {presets.map((p) => {
          const active = value.preset === p.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() =>
                onChange({
                  ...value,
                  preset: p.id,
                  anchorDate: value.anchorDate || todayIso,
                })
              }
              className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                active
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "border border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground"
              }`}
            >
              {p.label}
            </button>
          );
        })}
      </div>

      {canStep && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChange(shiftPeriodAnchor(value, -1))}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground hover:border-primary/40 transition"
            aria-label="Período anterior"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="min-w-[140px] rounded-full border border-primary/25 bg-primary-soft/40 px-3 py-1 text-center text-xs font-bold text-primary">
            {computed.label}
          </span>
          <button
            type="button"
            onClick={() => onChange(shiftPeriodAnchor(value, 1))}
            className="grid h-8 w-8 place-items-center rounded-full border border-border bg-background text-foreground hover:border-primary/40 transition"
            aria-label="Período seguinte"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
          {value.anchorDate !== todayIso && (
            <button
              type="button"
              onClick={() => onChange({ ...value, anchorDate: todayIso })}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-border px-2.5 text-[11px] font-semibold text-muted-foreground hover:text-foreground transition"
              title="Voltar à data atual"
            >
              <RotateCcw className="h-3 w-3" /> Atual
            </button>
          )}
        </div>
      )}

      {value.preset === "custom" && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>De:</span>
            <input
              type="date"
              value={value.customStart}
              onChange={(e) => onChange({ ...value, customStart: e.target.value })}
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
            />
          </label>
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Até:</span>
            <input
              type="date"
              value={value.customEnd}
              onChange={(e) => onChange({ ...value, customEnd: e.target.value })}
              className="h-8 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
            />
          </label>
        </div>
      )}
    </div>
  );
}
