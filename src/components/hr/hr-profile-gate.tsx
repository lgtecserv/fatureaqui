import { useState } from "react";
import { toast } from "sonner";
import {
  KeyRound,
  Lock,
  ShieldCheck,
  ShieldAlert,
  UserPlus,
  Loader2,
  Eye,
  EyeOff,
  CheckCircle2,
  Copy,
  RefreshCw,
} from "lucide-react";
import { supabase } from "@/lib/supabase";
import type { Company, HrProfile } from "@/types";

export function HrProfileSetupAndLockCard({
  company,
  hrProfile,
  isOwner,
  isHrAccount,
  pinUnlocked,
  onPinUnlocked,
  onProfileChanged,
}: {
  company: Company;
  hrProfile: HrProfile | null;
  isOwner: boolean;
  isHrAccount: boolean;
  pinUnlocked: boolean;
  onPinUnlocked: () => void;
  onProfileChanged: () => void;
}) {
  const [hrName, setHrName] = useState(hrProfile?.hr_name || "");
  const [hrEmail, setHrEmail] = useState(hrProfile?.hr_email || "");
  const [hrPhone, setHrPhone] = useState(hrProfile?.hr_phone || "");
  const [password, setPassword] = useState("");
  const [pin, setPin] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [strictHrOnly, setStrictHrOnly] = useState(hrProfile?.strict_hr_only ?? true);
  const [restrictSalaryToHr, setRestrictSalaryToHr] = useState(
    hrProfile?.restrict_salary_to_hr ?? true,
  );
  const [saving, setSaving] = useState(false);

  // PIN verification prompt state
  const [pinInput, setPinInput] = useState("");
  const [verifyingPin, setVerifyingPin] = useState(false);

  const handleProvision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hrName.trim() || !hrEmail.trim()) {
      toast.error("Preencha o nome e o e-mail do responsável de RH.");
      return;
    }
    if (!hrProfile?.hr_user_id && password.trim().length < 6) {
      toast.error("Defina uma palavra-passe com pelo menos 6 caracteres para o perfil de RH.");
      return;
    }
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("hr-account-manager", {
        body: {
          action: "provision",
          hr_name: hrName.trim(),
          hr_email: hrEmail.trim().toLowerCase(),
          hr_phone: hrPhone.trim(),
          password: password.trim() || undefined,
          pin: pin.trim() || undefined,
          strict_hr_only: strictHrOnly,
          restrict_salary_to_hr: restrictSalaryToHr,
        },
      });
      if (error || data?.error) {
        throw new Error(data?.error || error?.message || "Erro ao guardar perfil de RH.");
      }
      toast.success("Perfil de Recursos Humanos configurado com sucesso!");
      setPassword("");
      setPin("");
      onProfileChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Falha ao configurar perfil RH.");
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateFlags = async (updates: {
    strict_hr_only?: boolean;
    restrict_salary_to_hr?: boolean;
    is_active?: boolean;
    new_password?: string;
    new_pin?: string;
  }) => {
    setSaving(true);
    try {
      const { data, error } = await supabase.functions.invoke("hr-account-manager", {
        body: { action: "update_settings", ...updates },
      });
      if (error || data?.error) {
        throw new Error(data?.error || error?.message || "Erro ao atualizar definições RH.");
      }
      toast.success("Definições de acesso de RH atualizadas.");
      onProfileChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao atualizar RH.");
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setVerifyingPin(true);
    try {
      const { data, error } = await supabase.functions.invoke("hr-account-manager", {
        body: { action: "verify_pin", company_id: company.id, pin: pinInput.trim() },
      });
      if (error) throw error;
      if (data?.valid) {
        toast.success("Sessão de RH desbloqueada.");
        setPinInput("");
        onPinUnlocked();
      } else {
        toast.error("PIN incorreto. Tente novamente.");
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao validar PIN.");
    } finally {
      setVerifyingPin(false);
    }
  };

  // PIN gate screen if configured and not yet unlocked in this browser session
  if (hrProfile?.pin_hash && !pinUnlocked && (isHrAccount || !hrProfile.strict_hr_only)) {
    return (
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-6 sm:p-8 shadow-soft space-y-5 text-center">
        <div className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-primary/10 text-primary">
          <KeyRound className="h-7 w-7" />
        </div>
        <div>
          <h2 className="text-xl font-bold text-foreground">Desbloquear Departamento de RH</h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Esta empresa ativou um PIN de confidencialidade para proteger fichas e salários dos colaboradores.
          </p>
        </div>
        <form onSubmit={handleVerifyPin} className="space-y-3">
          <input
            type="password"
            inputMode="numeric"
            value={pinInput}
            onChange={(e) => setPinInput(e.target.value)}
            placeholder="Introduza o PIN do RH"
            className="h-11 w-full rounded-xl border border-border bg-background px-4 text-center text-base font-bold tracking-widest focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={verifyingPin || !pinInput.trim()}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-60"
          >
            {verifyingPin ? <Loader2 className="h-4 w-4 animate-spin" /> : <Lock className="h-4 w-4" />}
            Aceder ao RH
          </button>
        </form>
      </div>
    );
  }

  // Strict owner isolation screen: HR profile exists & strict_hr_only = true, viewer is company owner (not HR user)
  if (isOwner && hrProfile?.is_active && hrProfile.strict_hr_only && !isHrAccount) {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <div className="rounded-2xl border-2 border-primary/25 bg-card p-6 sm:p-8 shadow-soft space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start gap-4">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-primary text-primary-foreground">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div className="space-y-1.5">
              <span className="inline-flex rounded-full bg-primary-soft px-2.5 py-0.5 text-[11px] font-bold text-primary">
                Acesso Exclusivo de Recursos Humanos Ativo
              </span>
              <h2 className="text-xl font-bold text-foreground">
                Dados protegidos — Visível apenas para o Perfil de RH
              </h2>
              <p className="text-sm text-muted-foreground leading-relaxed">
                O módulo de Recursos Humanos de <strong>{company.name}</strong> está configurado em modo{" "}
                <strong>exclusivo</strong>. Apenas a conta dedicada de RH pode visualizar fichas de colaboradores, documentos, histórico e folha salarial.
              </p>
            </div>
          </div>

          <div className="rounded-xl border border-border bg-muted/40 p-4 space-y-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">Responsável de RH:</span>
              <strong className="text-foreground">{hrProfile.hr_name}</strong>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">E-mail de acesso (Login RH):</span>
              <div className="flex items-center gap-2">
                <code className="rounded bg-background px-2 py-0.5 text-xs font-semibold text-foreground border border-border">
                  {hrProfile.hr_email}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(hrProfile.hr_email);
                    toast.success("E-mail copiado!");
                  }}
                  className="text-primary hover:opacity-80"
                  title="Copiar e-mail"
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-muted-foreground">Link de entrada para RH:</span>
              <code className="text-xs text-primary font-medium">
                {typeof window !== "undefined" ? `${window.location.origin}/login` : "/login"}
              </code>
            </div>
          </div>

          <div className="border-t border-border pt-4 space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Gestão de Acesso pelo Administrador da Empresa
            </h3>
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  const newPw = window.prompt(
                    `Nova palavra-passe para ${hrProfile.hr_email} (mínimo 6 caracteres):`,
                  );
                  if (newPw && newPw.trim().length >= 6) {
                    handleUpdateFlags({ new_password: newPw.trim() });
                  } else if (newPw !== null) {
                    toast.error("A senha precisa ter pelo menos 6 caracteres.");
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-background px-3.5 text-xs font-semibold hover:border-primary/40"
              >
                <KeyRound className="h-3.5 w-3.5 text-primary" /> Redefinir Senha do RH
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (
                    window.confirm(
                      "Permitir que a conta principal da empresa também visualize o painel de RH? (A aba de salários pode continuar restrita ao RH.)",
                    )
                  ) {
                    handleUpdateFlags({ strict_hr_only: false });
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Partilhar Visão Geral com Conta Principal
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => {
                  if (
                    window.confirm(
                      "Desativar temporariamente o acesso do utilizador de RH? Poderá reativar depois.",
                    )
                  ) {
                    handleUpdateFlags({ is_active: !hrProfile.is_active });
                  }
                }}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-destructive/30 bg-destructive/5 px-3.5 text-xs font-semibold text-destructive hover:bg-destructive/10"
              >
                <ShieldAlert className="h-3.5 w-3.5" /> Pausar Conta de RH
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Initial creation OR inline profile management form (shown when owner has not yet registered RH, or paused RH)
  return (
    <div className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-soft space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 border-b border-border pb-4">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <UserPlus className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">
              {hrProfile
                ? "Perfil Dedicado de Recursos Humanos"
                : "Cadastrar Perfil Exclusivo de Recursos Humanos"}
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Crie uma conta de acesso própria para o responsável de RH gerir colaboradores, documentos, Excel, Google Sheets e folha salarial com total privacidade.
            </p>
          </div>
        </div>
        {hrProfile?.is_active && (
          <span className="inline-flex items-center gap-1 self-start rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-bold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Perfil Ativo ({hrProfile.hr_email})
          </span>
        )}
      </div>

      {isOwner && (
        <form onSubmit={handleProvision} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                Nome do Responsável RH *
              </label>
              <input
                type="text"
                required
                value={hrName}
                onChange={(e) => setHrName(e.target.value)}
                placeholder="Ex: Ana Paula RH"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                E-mail Exclusivo do RH *
              </label>
              <input
                type="email"
                required
                value={hrEmail}
                onChange={(e) => setHrEmail(e.target.value)}
                placeholder="rh@suaempresa.co.mz"
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                {hrProfile?.hr_user_id ? "Nova Senha (opcional)" : "Senha de Login RH *"}
              </label>
              <div className="relative">
                <input
                  type={showPw ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mín. 6 caracteres"
                  className="h-10 w-full rounded-xl border border-border bg-background pl-3 pr-9 text-sm focus:border-primary focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
                >
                  {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-foreground">
                PIN Secreto de RH (opcional)
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={8}
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                placeholder={hrProfile?.pin_hash ? "PIN já configurado" : "Ex: 4820"}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between rounded-xl bg-muted/40 p-3 border border-border/70">
            <div className="flex flex-col gap-2 sm:flex-row sm:gap-5">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={strictHrOnly}
                  onChange={(e) => setStrictHrOnly(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                Apenas o Perfil RH vê os dados de RH (isola da conta principal)
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={restrictSalaryToHr}
                  onChange={(e) => setRestrictSalaryToHr(e.target.checked)}
                  className="h-4 w-4 rounded border-border accent-primary"
                />
                Aba Pagamentos & Salários restrita ao RH
              </label>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {hrProfile ? "Atualizar Perfil RH" : "Criar Perfil RH"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
