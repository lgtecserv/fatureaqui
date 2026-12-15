import { useEffect, useState } from "react";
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
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/lib/supabase";
import type { Company, HrProfile } from "@/types";

function formatEdgeFunctionError(err: unknown, rawDataError?: string): string {
  const raw = rawDataError || (err instanceof Error ? err.message : String(err || ""));
  if (/Failed to send a request to the Edge Function|FunctionsFetchError|404|Not Found/i.test(raw)) {
    return "Para criar o acesso automático sem Edge Functions, execute a migração SQL 0044 no Supabase Dashboard.";
  }
  return raw || "Erro ao comunicar com o serviço de Recursos Humanos.";
}

function isEdgeFunctionUnavailableError(err: unknown, rawDataError?: string): boolean {
  const raw = rawDataError || (err instanceof Error ? err.message : String(err || ""));
  return /Failed to send a request to the Edge Function|FunctionsFetchError|404|Not Found|non-2xx/i.test(raw);
}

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
  const [edgeServiceOnline, setEdgeServiceOnline] = useState<boolean | null>(null);

  // PIN verification prompt state
  const [pinInput, setPinInput] = useState("");
  const [verifyingPin, setVerifyingPin] = useState(false);

  const hasConfiguredPin = Boolean(hrProfile?.has_pin || hrProfile?.pin_hash);

  useEffect(() => {
    setHrName(hrProfile?.hr_name || "");
    setHrEmail(hrProfile?.hr_email || "");
    setHrPhone(hrProfile?.hr_phone || "");
    setStrictHrOnly(hrProfile?.strict_hr_only ?? true);
    setRestrictSalaryToHr(hrProfile?.restrict_salary_to_hr ?? true);
  }, [hrProfile]);

  useEffect(() => {
    let active = true;
    const baseUrl = import.meta.env.VITE_SUPABASE_URL;
    if (!baseUrl) return;
    fetch(`${baseUrl}/functions/v1/hr-account-manager`, { method: "OPTIONS" })
      .then((res) => {
        if (active) setEdgeServiceOnline(res.status >= 200 && res.status < 400);
      })
      .catch(() => {
        if (active) setEdgeServiceOnline(false);
      });
    return () => {
      active = false;
    };
  }, []);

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
      const cleanName = hrName.trim();
      const cleanEmail = hrEmail.trim().toLowerCase();
      const cleanPhone = hrPhone.trim();
      const cleanPw = password.trim();
      const cleanPin = pin.trim();

      const { data, error } = await supabase.functions.invoke("hr-account-manager", {
        body: {
          action: "provision",
          hr_name: cleanName,
          hr_email: cleanEmail,
          hr_phone: cleanPhone,
          password: cleanPw || undefined,
          pin: cleanPin || undefined,
          strict_hr_only: strictHrOnly,
          restrict_salary_to_hr: restrictSalaryToHr,
        },
      });

      if (!error && !data?.error) {
        toast.success("Perfil de Recursos Humanos configurado com sucesso!");
        setPassword("");
        setPin("");
        onProfileChanged();
        return;
      }

      // Direct Client+SQL Provisioning Fallback when Edge Function is not yet published
      if (isEdgeFunctionUnavailableError(error, data?.error)) {
        const { data: prepData, error: prepErr } = await supabase.rpc(
          "prepare_hr_profile_claim",
          {
            p_company_id: company.id,
            p_hr_name: cleanName,
            p_hr_email: cleanEmail,
            p_hr_phone: cleanPhone || null,
            p_pin: cleanPin || null,
            p_strict_hr_only: strictHrOnly,
            p_restrict_salary_to_hr: restrictSalaryToHr,
          },
        );
        if (prepErr) {
          throw new Error(prepErr.message || formatEdgeFunctionError(error, data?.error));
        }

        const prep = (prepData || {}) as {
          claim_token?: string;
          existing_hr_user_id?: string | null;
        };

        if (!prep.existing_hr_user_id) {
          if (cleanPw.length < 6) {
            throw new Error(
              "Defina uma palavra-passe com pelo menos 6 caracteres para o utilizador de RH.",
            );
          }

          const baseUrl = import.meta.env.VITE_SUPABASE_URL;
          const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
          const ephemeral = createClient(baseUrl, anonKey, {
            auth: {
              persistSession: false,
              autoRefreshToken: false,
              detectSessionInUrl: false,
            },
          });

          const { data: signUpRes, error: signUpErr } = await ephemeral.auth.signUp({
            email: cleanEmail,
            password: cleanPw,
            options: {
              data: {
                full_name: cleanName,
                hr_company_id: company.id,
                account_role: "hr_manager",
              },
            },
          });

          if (signUpErr && !/already registered|already exists/i.test(signUpErr.message)) {
            throw signUpErr;
          }

          let activeHrSession = signUpRes?.session || null;
          if (!activeHrSession) {
            const { data: signInRes, error: signInErr } =
              await ephemeral.auth.signInWithPassword({
                email: cleanEmail,
                password: cleanPw,
              });
            if (signInErr || !signInRes?.session) {
              throw new Error(
                "Este e-mail já está registado noutra conta com outra palavra-passe. Utilize um e-mail exclusivo para o responsável de RH.",
              );
            }
            activeHrSession = signInRes.session;
          }

          if (activeHrSession && prep.claim_token) {
            const { error: claimErr } = await ephemeral.rpc("claim_hr_profile_with_token", {
              p_company_id: company.id,
              p_claim_token: prep.claim_token,
            });
            await ephemeral.auth.signOut().catch(() => {});
            if (claimErr) throw claimErr;
          }
        } else if (cleanPw.length >= 6) {
          toast.info(
            "Perfil e PIN atualizados! A alteração de senha de um login já existente pode ser feita em 'Esqueci a senha' no ecrã de login.",
          );
        }

        toast.success(
          `Perfil de Recursos Humanos criado com sucesso! Já pode entrar com ${cleanEmail}.`,
        );
        setPassword("");
        setPin("");
        onProfileChanged();
        return;
      }

      throw new Error(formatEdgeFunctionError(error, data?.error));
    } catch (err) {
      toast.error(formatEdgeFunctionError(err), { duration: 7000 });
    } finally {
      setSaving(false);
    }
  };

  const handleSavePinOnlyFallback = async () => {
    if (!pin.trim() && !hasConfiguredPin) {
      toast.error("Defina um PIN numérico de 4 a 8 dígitos para ativar o bloqueio por PIN.");
      return;
    }
    setSaving(true);
    try {
      const { error } = await supabase.rpc("set_hr_profile_pin_flags", {
        p_company_id: company.id,
        p_hr_name: hrName.trim() || hrProfile?.hr_name || company.name || "Responsável RH",
        p_hr_email: (hrEmail.trim() || company.email || "").toLowerCase(),
        p_hr_phone: hrPhone.trim() || null,
        p_pin: pin.trim() || null,
        p_strict_hr_only: false,
        p_restrict_salary_to_hr: false,
        p_is_active: true,
      });
      if (error) throw error;
      toast.success("Bloqueio por PIN de Recursos Humanos guardado na base de dados!");
      setPin("");
      onProfileChanged();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Erro ao guardar PIN RH.");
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
        // Clean SQL fallback for flag toggles when password change isn't needed
        if (!updates.new_password && hrProfile) {
          const { error: rpcErr } = await supabase.rpc("set_hr_profile_pin_flags", {
            p_company_id: company.id,
            p_hr_name: hrProfile.hr_name,
            p_hr_email: hrProfile.hr_email,
            p_hr_phone: hrProfile.hr_phone,
            p_pin: updates.new_pin ?? null,
            p_strict_hr_only: updates.strict_hr_only ?? hrProfile.strict_hr_only,
            p_restrict_salary_to_hr:
              updates.restrict_salary_to_hr ?? hrProfile.restrict_salary_to_hr,
            p_is_active: updates.is_active ?? hrProfile.is_active,
          });
          if (!rpcErr) {
            toast.success("Definições de acesso de RH atualizadas.");
            onProfileChanged();
            return;
          }
        }
        throw new Error(formatEdgeFunctionError(error, data?.error));
      }
      toast.success("Definições de acesso de RH atualizadas.");
      onProfileChanged();
    } catch (err) {
      toast.error(formatEdgeFunctionError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setVerifyingPin(true);
    try {
      // Try native SQL RPC first (zero external latency, works everywhere)
      const { data: rpcData, error: rpcErr } = await supabase.rpc("verify_hr_pin_rpc", {
        p_company_id: company.id,
        p_pin: pinInput.trim(),
      });
      if (!rpcErr && rpcData) {
        const res = rpcData as { valid?: boolean };
        if (res.valid) {
          toast.success("Sessão de RH desbloqueada.");
          setPinInput("");
          onPinUnlocked();
        } else {
          toast.error("PIN incorreto. Tente novamente.");
        }
        return;
      }

      const { data, error } = await supabase.functions.invoke("hr-account-manager", {
        body: { action: "verify_pin", company_id: company.id, pin: pinInput.trim() },
      });
      if (error) throw new Error(formatEdgeFunctionError(error));
      if (data?.valid) {
        toast.success("Sessão de RH desbloqueada.");
        setPinInput("");
        onPinUnlocked();
      } else {
        toast.error("PIN incorreto. Tente novamente.");
      }
    } catch (err) {
      toast.error(formatEdgeFunctionError(err));
    } finally {
      setVerifyingPin(false);
    }
  };

  // PIN gate screen if configured and not yet unlocked in this browser session
  if (hasConfiguredPin && !pinUnlocked && (isHrAccount || !hrProfile?.strict_hr_only)) {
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
        <div className="flex flex-wrap items-center gap-2 self-start">
          {edgeServiceOnline !== null && (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                edgeServiceOnline
                  ? "bg-emerald-500/12 text-emerald-700"
                  : "bg-amber-500/15 text-amber-800 dark:text-amber-300"
              }`}
            >
              {edgeServiceOnline ? (
                <>
                  <CheckCircle2 className="h-3 w-3" /> Serviço Contas RH: Online
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" /> Provisionamento Direto Ativo
                </>
              )}
            </span>
          )}
          {hrProfile?.is_active && (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-3 py-1 text-xs font-bold text-primary">
              <CheckCircle2 className="h-3.5 w-3.5" /> Perfil Ativo ({hrProfile.hr_email})
            </span>
          )}
        </div>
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
                placeholder={hasConfiguredPin ? "PIN já configurado" : "Ex: 4820"}
                className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-xl bg-muted/40 p-3 border border-border/70">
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

            <div className="flex flex-wrap items-center gap-2">
              {pin.trim().length > 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleSavePinOnlyFallback}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-primary/40 bg-background px-4 text-xs font-bold text-primary hover:bg-primary-soft/30 disabled:opacity-60"
                >
                  <KeyRound className="h-3.5 w-3.5" /> Ativar Apenas PIN
                </button>
              )}

              <button
                type="submit"
                disabled={saving}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-primary px-5 text-sm font-bold text-primary-foreground shadow-soft hover:opacity-95 disabled:opacity-60"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
                {hrProfile ? "Atualizar Perfil RH" : "Criar Perfil RH"}
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
