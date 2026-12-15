import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { usePainelContext } from "@/hooks/use-painel-context";
import { useSystemSettings } from "@/hooks/use-system-settings";
import { computePlanAccess, type CompanySubscription } from "@/lib/plans";

export function useProPlan() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const { data: painelCtx, isLoading: isLoadingCtx } = usePainelContext();

  const { data: ownedCompany, isLoading: isLoadingCompany } = useQuery({
    queryKey: ["company", user?.id],
    queryFn: async () => {
      if (!user) return null;
      const { data } = await supabase
        .from("companies")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      return data;
    },
    enabled: !!user && !painelCtx?.company,
  });

  const company = painelCtx?.company || ownedCompany;
  const subTargetUserId = company?.user_id || user?.id;

  const { data: subscription, isLoading: isLoadingSub } = useQuery<CompanySubscription | null>({
    queryKey: ["subscription", subTargetUserId],
    queryFn: async () => {
      if (!subTargetUserId) return null;
      const { data } = await supabase
        .from("subscriptions")
        .select("*")
        .eq("user_id", subTargetUserId)
        .maybeSingle();
      return (data as CompanySubscription | null) ?? null;
    },
    enabled: !!subTargetUserId,
  });

  // Realtime sync whenever subscription status or tier is approved/upgraded
  useEffect(() => {
    if (!subTargetUserId) return;
    const channel = supabase
      .channel(`subscription-live-${subTargetUserId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "subscriptions",
          filter: `user_id=eq.${subTargetUserId}`,
        },
        (payload) => {
          if (payload.eventType !== "DELETE" && payload.new) {
            queryClient.setQueryData(
              ["subscription", subTargetUserId],
              payload.new as CompanySubscription,
            );
          }
          queryClient.invalidateQueries({ queryKey: ["subscription", subTargetUserId] });
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [subTargetUserId, queryClient]);

  const { data: settings, isLoading: isLoadingSettings } = useSystemSettings();
  const access = computePlanAccess(company, subscription, settings);

  return {
    ...access,
    /** Alias maintained for backward compatibility across core billing/API/templates */
    isPro: access.isProOrHigher,
    subscription,
    company,
    settings,
    isLoading: isLoadingCtx || isLoadingCompany || isLoadingSub || isLoadingSettings,
  };
}
