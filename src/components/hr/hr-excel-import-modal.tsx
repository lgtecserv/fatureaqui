import { useState, useRef } from "react";
import { toast } from "sonner";
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  X,
} from "lucide-react";
import { parseHrExcelFile, type ParsedHrWorkbook } from "@/lib/hr-excel";
import { pushCompanyHrToGoogleSheets, syncHrPayloadToDb } from "@/lib/hr-sheets-sync";

export function HrExcelImportModal({
  isOpen,
  onClose,
  companyId,
  canImportSalaries,
  onImported,
}: {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  canImportSalaries: boolean;
  onImported: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [parsed, setParsed] = useState<ParsedHrWorkbook | null>(null);
  const [replaceDependents, setReplaceDependents] = useState(true);
  const [includeHistory, setIncludeHistory] = useState(true);

  if (!isOpen) return null;

  const handleFileSelected = async (file?: File | null) => {
    if (!file) return;
    setParsing(true);
    try {
      const res = await parseHrExcelFile(file);
      setParsed(res);
      if (res.employees.length === 0) {
        toast.warning("Nenhum colaborador encontrado neste ficheiro Excel.");
      } else {
        toast.success(
          `Excel lido com precisão: ${res.employees.length} colaborador(es) detetado(s).`,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao ler ficheiro Excel.");
    } finally {
      setParsing(false);
    }
  };

  const handleCommitImport = async () => {
    if (!parsed || parsed.employees.length === 0) return;
    setImporting(true);
    try {
      await syncHrPayloadToDb({
        companyId,
        payload: parsed,
        canImportSalaries,
        replaceDependents,
        includeHistory,
        direction: "excel_import",
        summaryLabel: `Importado ficheiro ${parsed.fileName} (${parsed.employees.length} colaboradores, ${parsed.detectedSheets.length} abas).`,
      });

      void pushCompanyHrToGoogleSheets({
        companyId,
        canViewSalaries: canImportSalaries,
        silent: true,
      });

      toast.success(
        `${parsed.employees.length} colaborador(es) importados com todas as abas associadas!`,
      );
      setParsed(null);
      onImported();
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao gravar dados importados.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 p-3 sm:p-6 backdrop-blur-sm">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="grid h-10 w-10 place-items-center rounded-xl bg-emerald-500/12 text-emerald-700">
              <FileSpreadsheet className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-foreground">
                Importar Base de Dados Excel (.xlsx / .xls / .csv)
              </h2>
              <p className="text-xs text-muted-foreground">
                Lê automaticamente Colaboradores, Emergência, Formação, Documentos, Pagamentos, Dependentes e Histórico.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          <input
            ref={fileInputRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="hidden"
            onChange={(e) => handleFileSelected(e.target.files?.[0])}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={parsing}
            className="flex w-full flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-primary/35 bg-primary-soft/15 px-6 py-8 text-center transition hover:border-primary hover:bg-primary-soft/25"
          >
            {parsing ? (
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            ) : (
              <Upload className="h-8 w-8 text-primary" />
            )}
            <div className="text-sm font-bold text-foreground">
              {parsed ? `Ficheiro selecionado: ${parsed.fileName}` : "Clique para selecionar o ficheiro Excel ou CSV"}
            </div>
            <div className="text-xs text-muted-foreground">
              Compatível com a folha modelo de 10 abas ou qualquer folha Excel de RH
            </div>
          </button>

          {parsed && (
            <div className="space-y-4">
              <div className="flex flex-wrap gap-2">
                <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary">
                  Colaboradores: {parsed.employees.length}
                </span>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                  Emergência: {parsed.emergency.length}
                </span>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                  Formação: {parsed.education.length}
                </span>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                  Documentos: {parsed.documents.length}
                </span>
                {canImportSalaries && (
                  <span className="rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-bold text-emerald-700">
                    Pagamentos/Salários: {parsed.payments.length}
                  </span>
                )}
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                  Dependentes: {parsed.dependents.length}
                </span>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-semibold text-foreground">
                  Histórico: {parsed.history.length}
                </span>
              </div>

              {parsed.warnings.length > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>{parsed.warnings.join(" ")}</div>
                </div>
              )}

              {parsed.employees.length > 0 && (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead className="bg-muted/60 text-left uppercase text-[10px] text-muted-foreground">
                      <tr>
                        <th className="px-3 py-2">Código</th>
                        <th className="px-3 py-2">Nome completo</th>
                        <th className="px-3 py-2">Cargo</th>
                        <th className="px-3 py-2">Departamento</th>
                        <th className="px-3 py-2">Telefone</th>
                        <th className="px-3 py-2">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {parsed.employees.slice(0, 8).map((row, i) => (
                        <tr key={i} className="hover:bg-muted/30">
                          <td className="px-3 py-2 font-mono font-bold text-primary">
                            {String(row.employee_code || "-")}
                          </td>
                          <td className="px-3 py-2 font-medium text-foreground">
                            {String(row.full_name || "-")}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {String(row.job_title || "-")}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {String(row.department || "-")}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {String(row.phone || "-")}
                          </td>
                          <td className="px-3 py-2">
                            <span className="rounded-full bg-primary-soft px-2 py-0.5 text-[10px] font-bold text-primary">
                              {String(row.status || "Ativo")}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {parsed.employees.length > 8 && (
                    <div className="bg-muted/30 px-3 py-1.5 text-[11px] text-muted-foreground">
                      + {parsed.employees.length - 8} colaborador(es) adicionais serão importados.
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap gap-4 text-xs text-foreground">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceDependents}
                    onChange={(e) => setReplaceDependents(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Sincronizar dependentes dos colaboradores importados
                </label>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeHistory}
                    onChange={(e) => setIncludeHistory(e.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  Importar registos da aba Histórico
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-border px-5 py-4 sm:px-6 bg-muted/20">
          <button
            type="button"
            onClick={onClose}
            className="h-10 rounded-full border border-border px-5 text-xs font-semibold text-foreground hover:bg-muted"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={!parsed || parsed.employees.length === 0 || importing}
            onClick={handleCommitImport}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-6 text-xs font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-50"
          >
            {importing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <CheckCircle2 className="h-4 w-4" />
            )}
            Confirmar e Importar no Painel
          </button>
        </div>
      </div>
    </div>
  );
}
