import { useState, useEffect } from "react";
import { toast } from "sonner";
import {
  ArrowDownUp,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  Loader2,
  RefreshCw,
  Save,
  Upload,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { buildGoogleAppsScriptCode } from "@/lib/hr-apps-script";
import type { HrSheetConnection, HrSheetSyncLog } from "@/types";

function extractSpreadsheetId(url: string): string {
  const match = /\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/.exec(url);
  return match ? match[1] : "";
}

export function HrSheetsSyncPanel({
  companyId,
  connection,
  logs,
  onRefresh,
}: {
  companyId: string;
  connection: HrSheetConnection | null;
  logs: HrSheetSyncLog[];
  onRefresh: () => void;
}) {
  const [sheetUrl, setSheetUrl] = useState(connection?.spreadsheet_url || "");
  const [appsScriptUrl, setAppsScriptUrl] = useState(connection?.apps_script_webhook_url || "");
  const [autoSync, setAutoSync] = useState(connection?.auto_sync_enabled ?? true);
  const [saving, setSaving] = useState(false);
  const [syncingDir, setSyncingDir] = useState<"push" | "pull" | null>(null);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [sheetsEdgeOnline, setSheetsEdgeOnline] = useState<boolean | null>(null);

  useEffect(() => {
    setSheetUrl(connection?.spreadsheet_url || "");
    setAppsScriptUrl(connection?.apps_script_webhook_url || "");
    setAutoSync(connection?.auto_sync_enabled ?? true);
  }, [connection]);

  useEffect(() => {
    let active = true;
    const baseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (!baseUrl) return;
    fetch(`${baseUrl}/functions/v1/hr-sheets-sync`, { method: "OPTIONS" })
      .then((res) => {
        if (active) setSheetsEdgeOnline(res.status >= 200 && res.status < 400);
      })
      .catch(() => {
        if (active) setSheetsEdgeOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || "";
  const endpointUrl = `${supabaseUrl}/functions/v1/hr-sheets-sync`;

  const ensureConnectionRow = async (): Promise<HrSheetConnection> => {
    const spreadsheetId = extractSpreadsheetId(sheetUrl.trim()) || null;
    const { data, error } = await supabase
      .from("hr_sheet_connections")
      .upsert(
        {
          company_id: companyId,
          spreadsheet_url: sheetUrl.trim() || null,
          spreadsheet_id: spreadsheetId,
          apps_script_webhook_url: appsScriptUrl.trim() || null,
          auto_sync_enabled: autoSync,
          sync_mode: "apps_script_2way",
        },
        { onConflict: "company_id" },
      )
      .select("*")
      .single();
    if (error) throw error;
    onRefresh();
    return data as HrSheetConnection;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await ensureConnectionRow();
      toast.success("Ligação com Google Sheets guardada!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar ligação.");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyScript = async () => {
    try {
      const conn = connection || (await ensureConnectionRow());
      const code = buildGoogleAppsScriptCode({
        companyId,
        syncSecret: conn.sync_secret,
        endpointUrl,
      });
      await navigator.clipboard.writeText(code);
      setShowScriptCode(true);
      toast.success(
        "Código do Google Apps Script copiado! Cole em Extensões > Apps Script no Google Sheets.",
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gerar script.");
    }
  };

  const handleSyncDirection = async (direction: "push" | "pull") => {
    setSyncingDir(direction);
    try {
      await ensureConnectionRow();
      const action = direction === "push" ? "push_to_sheets" : "pull_from_sheets";
      const { data, error } = await supabase.functions.invoke("hr-sheets-sync", {
        body: { action, company_id: companyId },
      });
      if (error || data?.error) {
        const rawMsg = data?.error || error?.message || "Erro na sincronização.";
        if (/Failed to send a request to the Edge Function|404|Not Found/i.test(rawMsg)) {
          throw new Error(
            "A função 'hr-sheets-sync' ainda não foi publicada no Supabase. Publique as Edge Functions para ativar a sincronização bidirecional.",
          );
        }
        throw new Error(rawMsg);
      }
      if (data?.skipped && data?.reason === "no_webhook_url") {
        toast.warning("Configure primeiro o URL da App da Web do Google Apps Script.");
        return;
      }
      toast.success(
        direction === "push"
          ? `Dados enviados para o Google Sheets (${data?.rowsPushed ?? 0} colaboradores).`
          : `Dados puxados do Google Sheets (${data?.rowsAffected ?? 0} registos atualizados)!`,
      );
      onRefresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro na sincronização com Google Sheets.");
    } finally {
      setSyncingDir(null);
    }
  };

  const scriptPreview = connection
    ? buildGoogleAppsScriptCode({
        companyId,
        syncSecret: connection.sync_secret,
        endpointUrl,
      })
    : "";

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-soft space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-500/12 text-emerald-700">
              <ArrowDownUp className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">
                Sincronização Bidirecional com Google Sheets
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Qualquer alteração feita na planilha Google reflete automaticamente no FatureAqui — e vice-versa em tempo real.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start">
            {sheetsEdgeOnline !== null && (
              <span
                className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                  sheetsEdgeOnline
                    ? "bg-emerald-500/12 text-emerald-700"
                    : "bg-amber-500/15 text-amber-800"
                }`}
              >
                {sheetsEdgeOnline ? "Sincronizador: Online" : "Sincronizador: Pendente deploy no Supabase"}
              </span>
            )}
            {connection?.last_synced_at && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Última sincronização:{" "}
                {new Date(connection.last_synced_at).toLocaleString("pt-PT")}
              </span>
            )}
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                URL da Planilha Google Sheets
              </label>
              <div className="flex gap-2">
                <input
                  type="url"
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="h-10 flex-1 rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
                />
                {sheetUrl && (
                  <a
                    href={sheetUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-border hover:border-primary/40"
                    title="Abrir planilha"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </a>
                )}
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                URL da App da Web (Google Apps Script)
              </label>
              <input
                type="url"
                value={appsScriptUrl}
                onChange={(e) => setAppsScriptUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/40 p-3 border border-border/70">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={autoSync}
                onChange={(e) => setAutoSync(e.target.checked)}
                className="h-4 w-4 accent-primary"
              />
              Sincronização automática em tempo real (FatureAqui ↔ Google Sheets)
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-bold hover:border-primary/40"
              >
                {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5 text-primary" />}
                Guardar Ligação
              </button>

              <button
                type="button"
                disabled={syncingDir !== null}
                onClick={() => handleSyncDirection("pull")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-primary/30 bg-primary-soft/30 px-3.5 text-xs font-bold text-primary hover:bg-primary hover:text-primary-foreground transition"
              >
                {syncingDir === "pull" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                Puxar do Sheets
              </button>

              <button
                type="button"
                disabled={syncingDir !== null}
                onClick={() => handleSyncDirection("push")}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 transition"
              >
                {syncingDir === "push" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Upload className="h-3.5 w-3.5" />
                )}
                Enviar para Sheets
              </button>
            </div>
          </div>
        </form>

        {/* Step-by-step connector setup */}
        <div className="rounded-2xl border border-primary/20 bg-primary-soft/15 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-foreground">
              Ativação rápida em 3 passos (sem burocracia OAuth)
            </h4>
            <button
              type="button"
              onClick={handleCopyScript}
              className="inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-3.5 text-xs font-bold text-primary-foreground hover:opacity-95"
            >
              <Copy className="h-3.5 w-3.5" /> Copiar Script Conector
            </button>
          </div>
          <ol className="list-decimal pl-5 space-y-1 text-xs text-muted-foreground">
            <li>
              Na sua planilha Google Sheets, abra <strong>Extensões → Apps Script</strong> e cole o código copiado acima.
            </li>
            <li>
              Clique em <strong>Implementar → Nova implementação → App da Web</strong> (Executar como: <em>Eu</em> · Acesso: <em>Qualquer pessoa</em>) e cole o URL gerado no campo acima.
            </li>
            <li>
              No Google Sheets, abra o menu <strong>FatureAqui RH → Ativar Sincronização Automática</strong> (ou em Acionadores configure <code>onFatureAquiEdit</code> no evento <strong>Ao editar</strong>) para que qualquer alteração lá atualize aqui na hora!
            </li>
          </ol>

          {showScriptCode && scriptPreview && (
            <pre className="max-h-56 overflow-auto rounded-xl border border-border bg-slate-950 p-3 text-[11px] text-emerald-300 font-mono">
              {scriptPreview}
            </pre>
          )}
        </div>
      </div>

      {/* Sync Audit History */}
      <div className="rounded-2xl border border-border bg-card p-5 shadow-soft space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-bold text-foreground">Histórico de Sincronizações</h4>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline"
          >
            <RefreshCw className="h-3.5 w-3.5" /> Atualizar
          </button>
        </div>

        {logs.length === 0 ? (
          <p className="text-xs text-muted-foreground py-3">
            Nenhuma sincronização registada ainda. Importe um Excel ou sincronize com o Google Sheets.
          </p>
        ) : (
          <div className="divide-y divide-border text-xs">
            {logs.slice(0, 10).map((log) => (
              <div key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-primary">
                      {log.direction === "sheets_to_app"
                        ? "Google Sheets → App"
                        : log.direction === "app_to_sheets"
                          ? "App → Google Sheets"
                          : "Importação Excel"}
                    </span>
                    <span className="font-semibold text-foreground">
                      {log.rows_affected} registo(s)
                    </span>
                  </div>
                  <p className="text-muted-foreground">{log.summary || log.error_message}</p>
                </div>
                <span className="text-[11px] text-muted-foreground">
                  {new Date(log.created_at).toLocaleString("pt-PT")}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
