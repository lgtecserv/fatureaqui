import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import type { Company, FinanceProfile, HrProfile } from "@/types";

export interface PainelContextData {
  role: "owner" | "hr_manager" | "finance_manager";
  is_paused?: boolean;
  company: Company | null;
  hr_profile: HrProfile | null;
  finance_profile?: FinanceProfile | null;
}

export function usePainelContext() {
  const { user } = useAuth();

  return useQuery<PainelContextData | null>({
    queryKey: ["painel-context", user?.id],
    queryFn: async () => {
      if (!user) return null;

      // Try unified RPC from migrations 0041-0045 first
      const { data: rpcData, error: rpcErr } = await supabase.rpc("get_my_painel_context");
      if (!rpcErr && rpcData) {
        return rpcData as PainelContextData;
      }

      // Clean fallback if RPC hasn't been applied yet
      const { data: ownedComp } = await supabase
        .from("companies")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      if (ownedComp) {
        const [{ data: hrProf }, { data: finProf }] = await Promise.all([
          supabase.from("hr_profiles").select("*").eq("company_id", ownedComp.id).maybeSingle(),
          supabase.from("finance_profiles").select("*").eq("company_id", ownedComp.id).maybeSingle(),
        ]);
        return {
          role: "owner",
          is_paused: false,
          company: ownedComp as Company,
          hr_profile: hrProf
            ? ({
                ...(hrProf as HrProfile),
                has_pin: Boolean((hrProf as HrProfile).pin_hash || (hrProf as HrProfile).has_pin),
                pin_hash: undefined,
              } as HrProfile)
            : null,
          finance_profile: finProf
            ? ({
                ...(finProf as FinanceProfile),
                has_pin: Boolean((finProf as FinanceProfile).pin_hash || (finProf as FinanceProfile).has_pin),
                pin_hash: undefined,
              } as FinanceProfile)
            : null,
        };
      }

      return { role: "owner", company: null, hr_profile: null, finance_profile: null };
    },
    enabled: Boolean(user?.id),
    staleTime: 60_000,
  });
}
