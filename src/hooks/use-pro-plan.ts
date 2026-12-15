import { useEffect } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { usePainelContext } from "@/hooks/use-painel-context";
import { useSystemSettings } from "@/hooks/use-system-settings";
import { computePlanAccess, type CompanySubscription } from "@/lib/plans";

interface SubRealtimeEntry {
  count: number;
  channel: ReturnType<typeof supabase.channel>;
}

const activeSubChannels = new Map<string, SubRealtimeEntry>();
let subChannelSeq = 0;
let latestSubQueryClient: QueryClient | null = null;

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

  // Single reference-counted Realtime listener per user_id so multiple components using
  // useProPlan() never attach callbacks twice to an already-subscribed channel instance.
  useEffect(() => {
    if (!subTargetUserId) return;
    latestSubQueryClient = queryClient;

    let entry = activeSubChannels.get(subTargetUserId);
    if (!entry) {
      const channelName = `subscription-live-${subTargetUserId}-${++subChannelSeq}`;
      const channel = supabase
        .channel(channelName)
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "subscriptions",
            filter: `user_id=eq.${subTargetUserId}`,
          },
          (payload) => {
            const qc = latestSubQueryClient;
            if (!qc) return;
            if (payload.eventType !== "DELETE" && payload.new) {
              qc.setQueryData(
                ["subscription", subTargetUserId],
                payload.new as CompanySubscription,
              );
            }
            qc.invalidateQueries({ queryKey: ["subscription", subTargetUserId] });
          },
        )
        .subscribe();

      entry = { count: 0, channel };
      activeSubChannels.set(subTargetUserId, entry);
    }
    entry.count += 1;

    return () => {
      const current = activeSubChannels.get(subTargetUserId);
      if (!current) return;
      current.count = Math.max(0, current.count - 1);
      if (current.count === 0) {
        activeSubChannels.delete(subTargetUserId);
        void supabase.removeChannel(current.channel);
      }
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
