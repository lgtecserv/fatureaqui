import {
  Calendar,
  CheckCircle2,
  FileText,
  Mail,
  PlusCircle,
  Printer,
  X,
  Pencil,
  ArrowLeft,
  Loader2,
} from "lucide-react";

export type SuccessModalMode = "issued" | "draft_saved" | "draft_updated";

interface SuccessModalProps {
  isOpen: boolean;
  onClose: () => void;
  documentNumber?: string;
  mode?: SuccessModalMode;
  title?: string;
  message?: string;
  onDownload?: () => void;
  onPrint?: () => void;
  onEmail?: () => void;
  isSendingEmail?: boolean;
  onSchedulePayment?: () => void;
  onNew?: () => void;
  onContinueEditing?: () => void;
}

export function SuccessModal({
  isOpen,
  onClose,
  documentNumber,
  mode = "issued",
  title: customTitle,
  message: customMessage,
  onDownload,
  onPrint,
  onEmail,
  isSendingEmail = false,
  onSchedulePayment,
  onNew,
  onContinueEditing,
}: SuccessModalProps) {
  if (!isOpen) return null;

  const isDraft = mode === "draft_saved" || mode === "draft_updated";
  const title =
    customTitle ||
    (mode === "draft_updated"
      ? "Alterações Guardadas!"
      : mode === "draft_saved"
        ? "Rascunho Guardado!"
        : "Documento Emitido!");

  const description =
    mode === "draft_updated"
      ? "A nova versão do documento"
      : mode === "draft_saved"
        ? "O rascunho"
        : "O documento";

  const suffix =
    mode === "draft_updated"
      ? "foi guardada com sucesso. Já pode baixar ou imprimir a nova versão."
      : mode === "draft_saved"
        ? "foi guardado como rascunho. Pode continuar a editar ou baixar o PDF."
        : "foi emitido e guardado com sucesso.";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-3xl bg-card p-8 shadow-2xl text-center relative animate-in fade-in zoom-in duration-300 border border-border">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-1.5 hover:bg-muted text-muted-foreground"
        >
          <X className="h-5 w-5" />
        </button>

        <div className="mx-auto mb-5 grid h-20 w-20 place-items-center rounded-full bg-primary/10 text-primary">
          <CheckCircle2 className="h-10 w-10" />
        </div>

        <h2 className="text-2xl font-black text-foreground mb-2">{title}</h2>
        <p className="text-sm text-muted-foreground mb-7">
          {customMessage ? (
            customMessage
          ) : (
            <>
              {description} <strong className="text-foreground font-mono">{documentNumber}</strong>{" "}
              {suffix}
            </>
          )}
        </p>

        <div className="space-y-2.5">
          {onDownload && (
            <button
              type="button"
              onClick={onDownload}
              className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-95 transition"
            >
              <FileText className="h-4 w-4" /> Baixar PDF
            </button>
          )}

          {onPrint && (
            <button
              type="button"
              onClick={onPrint}
              className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted transition"
            >
              <Printer className="h-4 w-4" /> Imprimir Documento
            </button>
          )}

          {!isDraft && onEmail && (
            <button
              type="button"
              onClick={onEmail}
              disabled={isSendingEmail}
              className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border bg-background px-4 text-sm font-semibold text-foreground hover:bg-muted transition disabled:opacity-60"
            >
              {isSendingEmail ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Mail className="h-4 w-4" />
              )}
              {isSendingEmail ? "Enviando por Email..." : "Enviar por Email"}
            </button>
          )}

          {isDraft && onContinueEditing && (
            <button
              type="button"
              onClick={onContinueEditing}
              className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary-soft text-primary px-4 text-sm font-semibold hover:bg-primary-soft/80 transition"
            >
              <Pencil className="h-4 w-4" /> Continuar a Editar
            </button>
          )}

          {!isDraft && onSchedulePayment && (
            <button
              type="button"
              onClick={onSchedulePayment}
              className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-primary/35 bg-primary-soft/40 px-4 text-sm font-bold text-primary hover:bg-primary-soft transition"
            >
              <Calendar className="h-4 w-4" /> Agendar Dias de Pagamento
            </button>
          )}

          {onNew && (
            <button
              type="button"
              onClick={onNew}
              className="w-full inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary-soft text-primary px-4 text-sm font-semibold hover:bg-primary-soft/80 transition"
            >
              <PlusCircle className="h-4 w-4" /> Criar Novo
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full inline-flex h-10 items-center justify-center gap-1.5 rounded-xl text-xs font-semibold text-muted-foreground hover:text-foreground transition"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Voltar aos Documentos
          </button>
        </div>
      </div>
    </div>
  );
}
