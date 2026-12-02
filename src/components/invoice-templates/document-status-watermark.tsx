import type { DocumentStatus } from "@/types";

interface DocumentStatusWatermarkProps {
  status?: DocumentStatus | string;
}

/**
 * Renders a non-intrusive diagonal watermark on draft or canceled documents
 * so previews and exported PDFs clearly distinguish non-final or voided docs.
 */
export function DocumentStatusWatermark({ status }: DocumentStatusWatermarkProps) {
  const normalized = (status || "").toLowerCase();
  if (normalized !== "rascunho" && normalized !== "cancelado") return null;

  const isCanceled = normalized === "cancelado";
  const label = isCanceled ? "ANULADO" : "RASCUNHO";

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center overflow-hidden"
      aria-hidden="true"
    >
      <div
        className={`rotate-[-30deg] select-none rounded-2xl border-4 px-10 py-3 text-5xl font-black tracking-[0.25em] uppercase ${
          isCanceled
            ? "border-red-500/35 text-red-600/20 bg-red-500/5"
            : "border-amber-500/35 text-amber-600/20 bg-amber-500/5"
        }`}
      >
        {label}
      </div>
    </div>
  );
}
