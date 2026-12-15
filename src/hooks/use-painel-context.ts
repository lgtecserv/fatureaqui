import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import type { Company, HrProfile } from "@/types";

export interface PainelContextData {
  role: "owner" | "hr_manager";
  is_paused?: boolean;
  company: Company | null;
  hr_profile: HrProfile | null;
}

export function usePainelContext() {
  const { user } = useAuth();

  return useQuery<PainelContextData | null>({
    queryKey: ["painel-context", user?.id],
    queryFn: async () => {
      if (!user) return null;

      // Try unified RPC from migration 0041 first (resolves both company owners and dedicated HR logins)
      const { data: rpcData, error: rpcErr } = await supabase.rpc("get_my_painel_context");
      if (!rpcErr && rpcData) {
        return rpcData as PainelContextData;
      }

      // Clean fallback if 0041 hasn't been applied yet
      const { data: ownedComp } = await supabase
        .from("companies")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();

      if (ownedComp) {
        const { data: hrProf } = await supabase
          .from("hr_profiles")
          .select("*")
          .eq("company_id", ownedComp.id)
          .maybeSingle();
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
        };
      }

      return { role: "owner", company: null, hr_profile: null };
    },
    enabled: Boolean(user?.id),
    staleTime: 60_000,
  });
}
