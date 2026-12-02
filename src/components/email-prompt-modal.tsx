import { useState, useEffect } from "react";
import { Mail, X, Loader2, Send } from "lucide-react";

interface EmailPromptModalProps {
  isOpen: boolean;
  onClose: () => void;
  onConfirm: (email: string, customMessage?: string) => Promise<void> | void;
  initialEmail?: string;
  recipientName?: string;
  documentLabel?: string;
  isSending?: boolean;
}

export function EmailPromptModal({
  isOpen,
  onClose,
  onConfirm,
  initialEmail = "",
  recipientName,
  documentLabel,
  isSending = false,
}: EmailPromptModalProps) {
  const [email, setEmail] = useState(initialEmail);
  const [message, setMessage] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setEmail(initialEmail || "");
      setMessage("");
      setError(null);
    }
  }, [isOpen, initialEmail]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError("Introduza um endereço de email válido.");
      return;
    }
    setError(null);
    await onConfirm(trimmed, message.trim() || undefined);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="relative w-full max-w-md rounded-2xl bg-card border border-border p-6 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          disabled={isSending}
          className="absolute right-4 top-4 rounded-full p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition disabled:opacity-50"
          aria-label="Fechar"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="mb-4 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Mail className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Enviar Documento por Email</h3>
            <p className="text-xs text-muted-foreground">
              {documentLabel ? `${documentLabel} · ` : ""}
              {recipientName ? `Para ${recipientName}` : "O PDF será enviado em anexo"}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">
              Email do Destinatário *
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (error) setError(null);
              }}
              placeholder="cliente@empresa.co.mz"
              autoFocus
              disabled={isSending}
              className="w-full rounded-xl border border-input bg-background px-3.5 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
            />
            {error && <p className="mt-1 text-xs font-medium text-destructive">{error}</p>}
            {!initialEmail && (
              <p className="mt-1 text-[11px] text-muted-foreground">
                Este cliente não tem email registado. Indique o endereço para envio imediato.
              </p>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-foreground">
              Mensagem Opcional
            </label>
            <textarea
              rows={2}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Ex: Segue em anexo conforme combinado."
              disabled={isSending}
              className="w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSending}
              className="inline-flex h-10 items-center justify-center rounded-full border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted transition disabled:opacity-50"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSending}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground hover:opacity-90 transition disabled:opacity-60"
            >
              {isSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              <span>{isSending ? "Enviando..." : "Enviar PDF"}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
