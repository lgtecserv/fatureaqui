import { useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { verifyAndUpdateCurrentUserPassword } from "@/lib/auth-security";
import type { Company, HrProfile } from "@/types";

export function HrSelfSecurityCard({
  company,
  hrProfile,
  isHrAccount,
  onUpdated,
}: {
  company: Company;
  hrProfile: HrProfile | null;
  isHrAccount: boolean;
  onUpdated: () => void;
}) {
  const { user } = useAuth();

  // Password state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  // PIN state
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);

  // Fiscal sharing toggle
  const [savingFiscalToggle, setSavingFiscalToggle] = useState(false);

  const hasConfiguredPin = Boolean(hrProfile?.has_pin || hrProfile?.pin_hash);
  const canEditSecurity = Boolean(
    hrProfile &&
      (isHrAccount || !hrProfile.hr_user_id || !hrProfile.strict_hr_only),
  );

  const handleChangeLoginPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) {
      toast.error("Sessão inválida. Inicie sessão novamente.");
      return;
    }
    if (!currentPassword) {
      toast.error("Introduza a sua palavra-passe atual.");
      return;
    }
    if (newPassword.length < 6) {
      toast.error("A nova palavra-passe deve ter pelo menos 6 caracteres.");
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error("A confirmação da nova palavra-passe não coincide.");
      return;
    }

    setSavingPassword(true);
    try {
      await verifyAndUpdateCurrentUserPassword({
        email: user.email,
        currentPassword,
        newPassword,
      });

      toast.success("Palavra-passe de login atualizada com sucesso!");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar palavra-passe.");
    } finally {
      setSavingPassword(false);
    }
  };

  const handleChangePin = async (clear = false) => {
    if (!clear) {
      const trimmed = newPin.trim();
      if (trimmed.length < 4 || trimmed.length > 8) {
        toast.error("O PIN de segurança deve ter entre 4 e 8 dígitos.");
        return;
      }
    }
    if (hasConfiguredPin && !currentPin.trim()) {
      toast.error("Introduza o PIN de segurança atual para confirmar.");
      return;
    }

    setSavingPin(true);
    try {
      const { error } = await supabase.rpc("update_my_hr_security_settings", {
        p_company_id: company.id,
        p_current_pin: currentPin.trim() || null,
        p_new_pin: clear ? null : newPin.trim(),
        p_clear_pin: clear,
        p_share_tax_maps_with_finance: null,
      });
      if (error) throw error;

      toast.success(
        clear
          ? "PIN de segurança removido."
          : "PIN de segurança do RH atualizado com sucesso!",
      );
      setCurrentPin("");
      setNewPin("");
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar PIN.");
    } finally {
      setSavingPin(false);
    }
  };

  const handleToggleShareTaxMaps = async (nextValue: boolean) => {
    setSavingFiscalToggle(true);
    try {
      const { error } = await supabase.rpc("update_my_hr_security_settings", {
        p_company_id: company.id,
        p_current_pin: null,
        p_new_pin: null,
        p_clear_pin: false,
        p_share_tax_maps_with_finance: nextValue,
      });
      if (error) throw error;
      toast.success(
        nextValue
          ? "Mapas nominais de IRPS/INSS autorizados para o Departamento de Finanças."
          : "Partilha nominal desativada — Finanças receberá apenas os totais agregados do Estado.",
      );
      onUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar privacidade fiscal.");
    } finally {
      setSavingFiscalToggle(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Login Password Change */}
        <form
          onSubmit={handleChangeLoginPassword}
          className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4"
        >
          <div className="flex items-start gap-3">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
              <Lock className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">
                Alterar Palavra-passe de Acesso
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                Altere a senha que utiliza para iniciar sessão em{" "}
                <strong className="text-foreground">{user?.email}</strong>.
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Palavra-passe Atual *
              </label>
              <div className="relative">
                <input
                  type={showPasswords ? "text" : "password"}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  required
                  className="h-10 w-full rounded-xl border border-border bg-background pl-3 pr-9 text-sm focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPasswords((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                >
                  {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Nova Palavra-passe (mín. 6 caracteres) *
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Nova palavra-passe forte"
                required
                minLength={6}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Confirmar Nova Palavra-passe *
              </label>
              <input
                type={showPasswords ? "text" : "password"}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repita a nova palavra-passe"
                required
                minLength={6}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingPassword}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {savingPassword ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Guardar Nova Palavra-passe
            </button>
          </div>
        </form>

        {/* Card 2: Security PIN (Senha de Segurança do RH) */}
        <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-3">
              <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500/15 text-amber-700">
                <KeyRound className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-foreground">
                  PIN de Segurança do RH (Senha Secreta)
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Proteção adicional solicitada ao abrir os dados e folha salarial no navegador.
                </p>
              </div>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${
                hasConfiguredPin
                  ? "bg-emerald-500/15 text-emerald-700"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {hasConfiguredPin ? "PIN Ativo" : "Sem PIN"}
            </span>
          </div>

          {!canEditSecurity ? (
            <p className="rounded-xl border border-border bg-muted/40 p-4 text-xs text-muted-foreground">
              Configure primeiro o perfil exclusivo de RH para gerir o PIN secreto dedicado.
            </p>
          ) : (
            <>
              <div className="space-y-3">
                {hasConfiguredPin && (
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-foreground">
                      PIN de Segurança Atual *
                    </label>
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={8}
                      value={currentPin}
                      onChange={(e) => setCurrentPin(e.target.value)}
                      placeholder="Introduza o PIN atual"
                      className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tracking-widest focus:border-primary focus:outline-none"
                    />
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold text-foreground">
                    Novo PIN Secreto (4 a 8 dígitos)
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value)}
                    placeholder="Ex: 4820"
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm tracking-widest focus:border-primary focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-2">
                {hasConfiguredPin ? (
                  <button
                    type="button"
                    disabled={savingPin}
                    onClick={() => handleChangePin(true)}
                    className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 px-4 text-xs font-bold text-destructive hover:bg-destructive/10 disabled:opacity-60"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Remover PIN
                  </button>
                ) : (
                  <div />
                )}

                <button
                  type="button"
                  disabled={savingPin || !newPin.trim()}
                  onClick={() => handleChangePin(false)}
                  className="inline-flex h-10 items-center gap-2 rounded-xl bg-slate-900 px-5 text-sm font-bold text-white shadow-soft hover:bg-slate-800 disabled:opacity-60"
                >
                  {savingPin ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <ShieldCheck className="h-4 w-4" />
                  )}
                  {hasConfiguredPin ? "Atualizar PIN" : "Ativar PIN Secreto"}
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Card 3: Privacy control over IRPS/INSS sharing with Finance */}
      {canEditSecurity && hrProfile && (
        <div className="rounded-2xl border border-border bg-card p-6 shadow-soft flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1 max-w-2xl">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              Sigilo Salarial vs. Departamento de Finanças (Mapas AT / INSS)
            </h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Quando desativado (predefinido), apenas os <strong>totais agregados</strong> do mês (Total IRPS e Total INSS a pagar ao Estado) são enviados ao módulo de Finanças, mantendo ocultos os salários individuais. Ative apenas se desejar que Finanças exporte diretamente as listas nominais por colaborador.
            </p>
          </div>

          <label className="inline-flex items-center gap-2.5 rounded-xl border border-border bg-muted/40 px-4 py-2.5 text-xs font-bold text-foreground cursor-pointer shrink-0">
            <input
              type="checkbox"
              disabled={savingFiscalToggle}
              checked={Boolean(hrProfile.share_tax_maps_with_finance)}
              onChange={(e) => handleToggleShareTaxMaps(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            {savingFiscalToggle
              ? "A guardar..."
              : "Partilhar lista nominal IRPS/INSS"}
          </label>
        </div>
      )}
    </div>
  );
}
