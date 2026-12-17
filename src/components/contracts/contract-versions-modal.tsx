import { History, Loader2, RotateCcw, X } from "lucide-react";
import type { ContractVersion } from "@/types";

interface ContractVersionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  versions: ContractVersion[];
  isLoading: boolean;
  onRestoreVersion: (version: ContractVersion) => void;
  onCreateManualSnapshot: () => void;
  isCreatingSnapshot: boolean;
}

export function ContractVersionsModal({
  isOpen,
  onClose,
  versions,
  isLoading,
  onRestoreVersion,
  onCreateManualSnapshot,
  isCreatingSnapshot,
}: ContractVersionsModalProps) {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex w-full max-w-lg max-h-[82vh] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-primary/10 text-primary">
              <History className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-foreground">Histórico de Versões</h3>
              <p className="text-xs text-muted-foreground">
                Recupere qualquer versão anterior do contrato com segurança
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-muted-foreground hover:bg-muted"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {isLoading ? (
            <div className="flex justify-center py-10">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : versions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border p-8 text-center text-xs text-muted-foreground">
              Ainda não existem versões gravadas para este contrato. Guarde o contrato ou crie um ponto de restauro abaixo.
            </div>
          ) : (
            versions.map((v) => (
              <div
                key={v.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-background p-3.5 hover:border-primary/40 transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">
                      v{v.version_number}
                    </span>
                    <span className="truncate text-xs font-bold text-foreground">
                      {v.label || v.title}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    {new Date(v.created_at).toLocaleString("pt-PT")} · {v.word_count} palavras
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (
                      window.confirm(
                        `Restaurar a versão v${v.version_number}? O texto atual será substituído (pode guardar uma cópia antes se desejar).`,
                      )
                    ) {
                      onRestoreVersion(v);
                    }
                  }}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:border-primary hover:text-primary transition"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restaurar</span>
                </button>
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-muted/20 px-5 py-3">
          <button
            type="button"
            onClick={onCreateManualSnapshot}
            disabled={isCreatingSnapshot}
            className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:opacity-95 disabled:opacity-50"
          >
            {isCreatingSnapshot && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>Guardar Ponto de Restauro Agora</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
