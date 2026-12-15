import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/lib/supabase";
import {
  DEFAULT_BUSINESS_FEATURES,
  DEFAULT_BUSINESS_PRICE,
  DEFAULT_PRO_FEATURES,
  DEFAULT_PRO_PRICE,
  DEFAULT_TRIAL_DAYS,
  type SystemSettings,
} from "@/lib/plans";

export const SYSTEM_SETTINGS_ID = "00000000-0000-0000-0000-000000000001";

export const FALLBACK_SYSTEM_SETTINGS: SystemSettings = {
  id: SYSTEM_SETTINGS_ID,
  pro_price: DEFAULT_PRO_PRICE,
  business_price: DEFAULT_BUSINESS_PRICE,
  trial_days: DEFAULT_TRIAL_DAYS,
  free_plan_docs_limit: 5,
  free_plan_name: "Teste Grátis",
  free_plan_description:
    "Experimente a faturação certificada pela AT e a gestão essencial do seu negócio.",
  pro_plan_name: "Plano Pro",
  pro_plan_description:
    "Faturação ilimitada, controlo de stock, agenda de cobranças e API para empresas em crescimento.",
  business_plan_name: "Plano Business",
  business_plan_description:
    "Gestão empresarial completa com Recursos Humanos, Contratos Jurídicos (IA) e recursos exclusivos.",
  pro_plan_features: DEFAULT_PRO_FEATURES,
  business_plan_features: DEFAULT_BUSINESS_FEATURES,
  business_modules: ["hr", "contracts_ai"],
};

let realtimeSubscriberCount = 0;
let activeSettingsChannel: ReturnType<typeof supabase.channel> | null = null;

export function useSystemSettings() {
  const queryClient = useQueryClient();

  useEffect(() => {
    realtimeSubscriberCount += 1;

    if (!activeSettingsChannel) {
      activeSettingsChannel = supabase
        .channel("public-system-settings-realtime")
        .on(
          "postgres_changes",
          {
            event: "*",
            schema: "public",
            table: "system_settings",
          },
          (payload) => {
            if (payload.new && typeof payload.new === "object") {
              const updated = payload.new as SystemSettings;
              queryClient.setQueryData(["system-settings"], updated);
              queryClient.setQueryData(["system-settings-public"], updated);
            }
            queryClient.invalidateQueries({ queryKey: ["system-settings"] });
            queryClient.invalidateQueries({ queryKey: ["system-settings-public"] });
            queryClient.invalidateQueries({ queryKey: ["admin-metrics"] });
          },
        )
        .subscribe();
    }

    return () => {
      realtimeSubscriberCount = Math.max(0, realtimeSubscriberCount - 1);
      if (realtimeSubscriberCount === 0 && activeSettingsChannel) {
        supabase.removeChannel(activeSettingsChannel);
        activeSettingsChannel = null;
      }
    };
  }, [queryClient]);

  return useQuery<SystemSettings>({
    queryKey: ["system-settings"],
    staleTime: 1000 * 30,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("system_settings")
        .select("*")
        .eq("id", SYSTEM_SETTINGS_ID)
        .maybeSingle();

      if (error && error.code !== "PGRST116") throw error;
      if (!data) return FALLBACK_SYSTEM_SETTINGS;

      return {
        ...FALLBACK_SYSTEM_SETTINGS,
        ...(data as Partial<SystemSettings>),
      };
    },
  });
}
