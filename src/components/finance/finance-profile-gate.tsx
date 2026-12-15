import { useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { toast } from "sonner";
import {
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { verifyAndUpdateCurrentUserPassword } from "@/lib/auth-security";
import type { Company, FinanceProfile } from "@/types";

export function FinancePinModal({
  companyId,
  financeName,
  onVerified,
  onClose,
}: {
  companyId: string;
  financeName?: string | null;
  onVerified: () => void;
  onClose: () => void;
}) {
  const [pin, setPin] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError("Introduza o PIN de Finanças.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc("verify_finance_pin_rpc", {
        p_company_id: companyId,
        p_pin: pin.trim(),
      });
      if (rpcErr) throw rpcErr;
      if (!data?.valid) {
        setError("PIN incorreto. Tente novamente.");
        return;
      }
      onVerified();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao verificar PIN.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 shadow-elevated">
        <div className="mb-4 flex items-center gap-3">
          <div className="grid h-11 w-11 place-items-center rounded-xl bg-primary/10 text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Cofre de Segurança — Finanças</h3>
            <p className="text-xs text-muted-foreground">
              Introduza o PIN para aceder a {financeName || "Finanças e Mapas Fiscais"}.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground">
              PIN Financeiro (4 a 8 dígitos)
            </label>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              maxLength={8}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              placeholder="••••"
              className="h-11 w-full rounded-xl border border-input bg-background px-4 text-center text-lg tracking-[0.4em] font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            />
            {error && <p className="mt-1.5 text-xs font-medium text-destructive">{error}</p>}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-10 rounded-full border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={checking}
              className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unlock className="h-3.5 w-3.5" />}
              Desbloquear Finanças
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function FinancePinLockCard({
  companyId,
  financeName,
  onVerified,
}: {
  companyId: string;
  financeName?: string | null;
  onVerified: () => void;
}) {
  const [pin, setPin] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim()) {
      setError("Introduza o PIN de Finanças.");
      return;
    }
    setChecking(true);
    setError(null);
    try {
      const { data, error: rpcErr } = await supabase.rpc("verify_finance_pin_rpc", {
        p_company_id: companyId,
        p_pin: pin.trim(),
      });
      if (rpcErr) throw rpcErr;
      if (!data?.valid) {
        setError("PIN incorreto. Tente novamente.");
        return;
      }
      onVerified();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao verificar PIN.");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-elevated text-center space-y-4">
      <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
        <Lock className="h-7 w-7" />
      </div>
      <div>
        <h2 className="text-lg font-bold text-foreground">Departamento de Finanças Protegido</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Introduza o PIN de segurança de {financeName || "Finanças"} para aceder aos fluxos,
          despesas e mapas fiscais.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-3 text-left">
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={8}
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="••••"
          className="h-11 w-full rounded-xl border border-input bg-background px-4 text-center text-lg tracking-[0.4em] font-bold focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
        {error && <p className="text-xs font-medium text-destructive text-center">{error}</p>}
        <button
          type="submit"
          disabled={checking}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Unlock className="h-4 w-4" />
          )}
          Desbloquear Finanças
        </button>
      </form>
    </div>
  );
}

export function FinanceSelfSecurityCard({
  company,
  financeProfile,
  isFinanceAccount,
  onUpdated,
}: {
  company: Company;
  financeProfile: FinanceProfile | null;
  isFinanceAccount: boolean;
  onUpdated: () => void;
}) {
  const { user } = useAuth();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPasswords, setShowPasswords] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [savingPin, setSavingPin] = useState(false);

  const hasConfiguredPin = Boolean(financeProfile?.has_pin || financeProfile?.pin_hash);
  const canEditPin = Boolean(
    financeProfile &&
      (isFinanceAccount || !financeProfile.finance_user_id || !financeProfile.strict_finance_only),
  );

  const handleChangeLoginPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) {
      toast.error("Sessão inválida. Inicie sessão novamente.");
      return;
    }
    if (!currentPassword) {
      toast.error("Introduza a palavra-passe atual.");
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
        toast.error("O PIN de Finanças deve ter entre 4 e 8 dígitos.");
        return;
      }
    }
    if (hasConfiguredPin && !currentPin.trim()) {
      toast.error("Introduza o PIN de segurança atual para confirmar.");
      return;
    }

    setSavingPin(true);
    try {
      const { error } = await supabase.rpc("update_my_finance_security_settings", {
        p_company_id: company.id,
        p_current_pin: currentPin.trim() || null,
        p_new_pin: clear ? null : newPin.trim(),
        p_clear_pin: clear,
        p_is_active: null,
      });
      if (error) throw error;
      toast.success(
        clear ? "PIN de Finanças removido." : "PIN de segurança de Finanças atualizado!",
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

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <form
        onSubmit={handleChangeLoginPassword}
        className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4"
      >
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Alterar Palavra-passe de Acesso</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Conta autenticada: <strong className="text-foreground">{user?.email}</strong>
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
                placeholder="Introduza a senha atual"
                className="h-10 w-full rounded-xl border border-input bg-background pl-3 pr-10 text-sm focus:border-primary focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPasswords((v) => !v)}
                className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
              >
                {showPasswords ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-foreground">
              Nova Palavra-passe *
            </label>
            <input
              type={showPasswords ? "text" : "password"}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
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
              placeholder="Repita a nova senha"
              className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
            />
          </div>
        </div>

        <div className="flex justify-end pt-1">
          <button
            type="submit"
            disabled={savingPassword}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
          >
            {savingPassword ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5" />
            )}
            Guardar Nova Palavra-passe
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-500/10 text-amber-700">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">PIN de Segurança de Finanças</h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {hasConfiguredPin
                ? "PIN ativo para proteger os Mapas Fiscais e despesas."
                : "Opcional: defina um PIN de 4 a 8 dígitos para trancar este módulo."}
            </p>
          </div>
        </div>

        {!financeProfile ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 p-4 text-xs text-muted-foreground">
            Crie abaixo o Perfil Exclusivo de Finanças se pretender atribuir um login e PIN
            dedicados para o departamento financeiro ou contabilista.
          </div>
        ) : !canEditPin ? (
          <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground">
            Em modo exclusivo de Finanças, apenas a conta do responsável financeiro pode alterar o
            PIN de segurança.
          </div>
        ) : (
          <div className="space-y-3">
            {hasConfiguredPin && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-foreground">PIN Atual *</label>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={currentPin}
                  onChange={(e) => setCurrentPin(e.target.value)}
                  placeholder="••••"
                  className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm tracking-widest focus:border-primary focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                {hasConfiguredPin ? "Novo PIN de Segurança *" : "Definir PIN de Segurança *"}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                placeholder="4 a 8 dígitos"
                className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm tracking-widest focus:border-primary focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              {hasConfiguredPin && (
                <button
                  type="button"
                  disabled={savingPin}
                  onClick={() => handleChangePin(true)}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-destructive/30 px-4 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Remover PIN
                </button>
              )}
              <button
                type="button"
                disabled={savingPin}
                onClick={() => handleChangePin(false)}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
              >
                {savingPin ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                {hasConfiguredPin ? "Atualizar PIN" : "Ativar PIN"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export function FinanceProfileSetupAndLockCard({
  company,
  financeProfile,
  isOwner,
  isBlockedByStrictIsolation,
  onCreatedOrUpdated,
}: {
  company: Company;
  financeProfile: FinanceProfile | null;
  isOwner: boolean;
  isBlockedByStrictIsolation: boolean;
  onCreatedOrUpdated: () => void;
}) {
  const [financeName, setFinanceName] = useState(financeProfile?.finance_name || "");
  const [financeEmail, setFinanceEmail] = useState(financeProfile?.finance_email || "");
  const [financePhone, setFinancePhone] = useState(financeProfile?.finance_phone || "");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [pin, setPin] = useState("");
  const [strictFinanceOnly, setStrictFinanceOnly] = useState(
    financeProfile?.strict_finance_only ?? true,
  );
  const [saving, setSaving] = useState(false);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = financeEmail.trim().toLowerCase();
    const cleanName = financeName.trim();
    if (!cleanName || !cleanEmail) {
      toast.error("Indique o nome e o e-mail do responsável de Finanças.");
      return;
    }
    if (!financeProfile?.finance_user_id && password.length < 6) {
      toast.error("A senha inicial do Perfil de Finanças deve ter pelo menos 6 caracteres.");
      return;
    }

    setSaving(true);
    try {
      const { data: prepData, error: prepErr } = await supabase.rpc(
        "prepare_finance_profile_claim",
        {
          p_company_id: company.id,
          p_finance_name: cleanName,
          p_finance_email: cleanEmail,
          p_finance_phone: financePhone.trim() || null,
          p_pin: pin.trim() || null,
          p_strict_finance_only: strictFinanceOnly,
        },
      );
      if (prepErr) throw prepErr;

      const claimToken = prepData?.claim_token as string | undefined;
      if (!claimToken) {
        throw new Error("Não foi possível gerar o token de ativação do Perfil de Finanças.");
      }

      if (!prepData?.existing_finance_user_id || password.length >= 6) {
        const baseUrl = import.meta.env.VITE_SUPABASE_URL;
        const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
        const ephemeralClient = createClient(baseUrl, anonKey, {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        });

        let hasFinSession = false;
        const { data: signUpData, error: signUpErr } = await ephemeralClient.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              account_role: "finance_manager",
              finance_company_id: company.id,
              full_name: cleanName,
            },
          },
        });

        if (signUpData?.session) {
          hasFinSession = true;
        } else if (
          signUpErr &&
          /already registered|already exists|user already/i.test(signUpErr.message)
        ) {
          const { data: signInData, error: signInErr } =
            await ephemeralClient.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });
          if (signInErr) {
            throw new Error(
              "Este e-mail já existe no FatureAqui. Indique a palavra-passe correta dessa conta ou utilize outro e-mail.",
            );
          }
          hasFinSession = Boolean(signInData?.session);
        } else if (signUpErr) {
          throw signUpErr;
        } else if (signUpData?.user && !signUpData.session) {
          const { data: signInData, error: signInErr } =
            await ephemeralClient.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });
          if (signInErr) {
            throw new Error(
              "A conta de Finanças foi criada, mas aguarda confirmação de e-mail para vincular.",
            );
          }
          hasFinSession = Boolean(signInData?.session);
        }

        if (!hasFinSession) {
          throw new Error("Não foi possível autenticar a nova conta de Finanças para vinculação.");
        }

        const { error: claimErr } = await ephemeralClient.rpc("claim_finance_profile_with_token", {
          p_company_id: company.id,
          p_claim_token: claimToken,
        });
        await ephemeralClient.auth.signOut().catch(() => {});
        if (claimErr) throw claimErr;
      }

      toast.success("Perfil exclusivo de Finanças configurado com sucesso!");
      setPassword("");
      setPin("");
      onCreatedOrUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao criar Perfil de Finanças.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (nextActive: boolean) => {
    setSaving(true);
    try {
      const { error } = await supabase.rpc("update_my_finance_security_settings", {
        p_company_id: company.id,
        p_current_pin: null,
        p_new_pin: null,
        p_clear_pin: false,
        p_is_active: nextActive,
      });
      if (error) throw error;
      toast.success(nextActive ? "Conta de Finanças reativada." : "Conta de Finanças pausada.");
      onCreatedOrUpdated();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar estado da conta.");
    } finally {
      setSaving(false);
    }
  };

  if (isBlockedByStrictIsolation && financeProfile) {
    return (
      <div className="mx-auto max-w-xl rounded-2xl border border-amber-500/30 bg-card p-6 sm:p-8 shadow-elevated text-center space-y-4">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-amber-500/15 text-amber-700">
          <ShieldAlert className="h-7 w-7" />
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1 text-[11px] font-bold text-amber-800">
          <Shield className="h-3.5 w-3.5" />
          Acesso Exclusivo de Finanças Ativo
        </div>
        <h2 className="text-xl font-bold text-foreground">
          Finanças & Mapas Fiscais — Visível apenas para o Perfil de Finanças
        </h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          O departamento financeiro de <strong>{company.name}</strong> foi configurado em modo
          exclusivo. Apenas a conta dedicada de Finanças pode consultar despesas dedutíveis,
          extratos e mapas fiscais completos, e apenas o responsável de Finanças altera a sua senha
          ou PIN.
        </p>

        <div className="rounded-xl border border-border bg-muted/40 p-4 text-left text-xs space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">Responsável de Finanças:</span>
            <span className="font-semibold text-foreground">{financeProfile.finance_name}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">E-mail de acesso (Login):</span>
            <div className="flex items-center gap-1.5">
              <code className="rounded bg-background px-2 py-0.5 font-mono text-[11px] font-semibold">
                {financeProfile.finance_email}
              </code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(financeProfile.finance_email);
                  toast.success("E-mail copiado!");
                }}
                className="rounded-md p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Copiar e-mail"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>

        {isOwner && (
          <div className="pt-2 border-t border-border/60 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              disabled={saving}
              onClick={() => handleToggleActive(!financeProfile.is_active)}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-destructive/40 px-4 text-xs font-semibold text-destructive hover:bg-destructive/10 disabled:opacity-50"
            >
              {financeProfile.is_active ? "Pausar Acesso Financeiro" : "Reativar Acesso Financeiro"}
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <form
      onSubmit={handleProvision}
      className="rounded-2xl border border-border bg-card p-6 shadow-soft space-y-4"
    >
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
          <UserPlus className="h-5 w-5" />
        </div>
        <div>
          <h3 className="text-base font-bold text-foreground">
            {financeProfile
              ? "Perfil Dedicado de Finanças Configurado"
              : "Criar Perfil Exclusivo de Finanças / Contabilista"}
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Opcional: crie uma conta de login dedicada para o seu gestor financeiro ou contabilista
            aceder apenas às Finanças, Despesas e Mapas para o Estado (AT & INSS).
          </p>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            Nome do Responsável Financeiro *
          </label>
          <input
            type="text"
            required
            value={financeName}
            onChange={(e) => setFinanceName(e.target.value)}
            placeholder="Ex: Contabilista / Diretor Financeiro"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            E-mail de Login Financeiro *
          </label>
          <input
            type="email"
            required
            value={financeEmail}
            onChange={(e) => setFinanceEmail(e.target.value)}
            placeholder="financas@empresa.co.mz"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            Senha Inicial {!financeProfile?.finance_user_id ? "*" : "(deixe vazio p/ manter)"}
          </label>
          <div className="relative">
            <input
              type={showPass ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="h-10 w-full rounded-xl border border-input bg-background pl-3 pr-10 text-sm focus:border-primary focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPass((v) => !v)}
              className="absolute right-2.5 top-2.5 text-muted-foreground hover:text-foreground"
            >
              {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            PIN Inicial (opcional, 4-8 dígitos)
          </label>
          <input
            type="password"
            inputMode="numeric"
            maxLength={8}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            placeholder="••••"
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-foreground">
            Telefone / WhatsApp (opcional)
          </label>
          <input
            type="text"
            value={financePhone}
            onChange={(e) => setFinancePhone(e.target.value)}
            placeholder="+258 84..."
            className="h-10 w-full rounded-xl border border-input bg-background px-3 text-sm focus:border-primary focus:outline-none"
          />
        </div>

        <label className="flex items-center gap-2.5 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs text-foreground cursor-pointer self-end">
          <input
            type="checkbox"
            checked={strictFinanceOnly}
            onChange={(e) => setStrictFinanceOnly(e.target.checked)}
            className="h-4 w-4 rounded accent-primary"
          />
          <span>
            <strong>Modo Exclusivo:</strong> Apenas o perfil de Finanças acede ao módulo
          </span>
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
        {financeProfile && isOwner ? (
          <button
            type="button"
            disabled={saving}
            onClick={() => handleToggleActive(!financeProfile.is_active)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border px-4 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-50"
          >
            {financeProfile.is_active ? "Pausar Acesso" : "Reativar Acesso"}
          </button>
        ) : (
          <span className="text-[11px] text-muted-foreground">
            O responsável de Finanças altera depois a sua senha e PIN em Finanças &gt; Segurança.
          </span>
        )}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
          {financeProfile ? "Atualizar Perfil Finanças" : "Criar Perfil de Finanças"}
        </button>
      </div>
    </form>
  );
}
