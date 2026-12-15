import { useEffect, useRef } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { supabase } from "@/lib/supabase";
import { useAuth } from "./use-auth";
import { pushForegroundNotificationBanner } from "@/lib/foreground-notifications";

export type NotificationType = "info" | "success" | "warning" | "error";

export interface Notification {
  id: string;
  user_id: string;
  title: string;
  message: string;
  type: NotificationType;
  link?: string;
  event_key?: string | null;
  sound?: boolean;
  is_read: boolean;
  created_at: string;
}

export function useNotifications() {
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ["notifications", user?.id],
    queryFn: async () => {
      if (!user) return [];

      const { data, error } = await supabase
        .from("notifications")
        .select("*")
        .eq("user_id", user.id)
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) throw error;
      return data as Notification[];
    },
    enabled: !!user,
    refetchInterval: 60000,
  });

  const markAsRead = useMutation({
    mutationFn: async (notificationId: string) => {
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("id", notificationId);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications", user?.id] });
    },
  });

  const markAllAsRead = useMutation({
    mutationFn: async () => {
      if (!user) return;
      const { error } = await supabase
        .from("notifications")
        .update({ is_read: true })
        .eq("user_id", user.id)
        .eq("is_read", false);

      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["notifications", user?.id] });
    },
  });

  const createNotification = useMutation({
    mutationFn: async (newNotification: Omit<Notification, "id" | "created_at" | "is_read">) => {
      const { error } = await supabase.from("notifications").insert([newNotification]);

      if (error) throw error;
    },
    onSuccess: (_, variables) => {
      if (variables.user_id === user?.id) {
        queryClient.invalidateQueries({ queryKey: ["notifications", user?.id] });
      }
    },
  });

  return {
    ...query,
    markAsRead,
    markAllAsRead,
    createNotification,
    unreadCount: query.data?.filter((n) => !n.is_read).length || 0,
  };
}

/**
 * Mounted once in PainelLayout and AdminLayout:
 * - Subscribes to Supabase Realtime postgres_changes on `public.notifications`
 * - Shows an instant glassmorphic banner + chime sound whenever a new notification arrives
 * - Handles deep-link navigation when tapping Service Worker OS notifications
 * - Checks once per day for overdue invoices and expiring inventory batches (for companies)
 */
let notifChannelSeq = 0;

export function useRealtimeNotificationEffects(companyId?: string | null, isAdmin = false) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const seenRealtimeIds = useRef<Set<string>>(new Set());

  // 1. Supabase Realtime subscription + Service Worker bridge
  useEffect(() => {
    if (!user?.id) return;

    const channel = supabase
      .channel(`realtime_notifications_${user.id}_${++notifChannelSeq}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "notifications",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const row = payload.new as Notification;
          if (!row?.id || seenRealtimeIds.current.has(row.id)) return;
          seenRealtimeIds.current.add(row.id);

          queryClient.setQueryData<Notification[]>(["notifications", user.id], (prev) => {
            const list = prev || [];
            if (list.some((n) => n.id === row.id)) return list;
            return [row, ...list].slice(0, 50);
          });

          pushForegroundNotificationBanner({
            id: row.id,
            title: row.title,
            message: row.message,
            type: row.type || "info",
            link: row.link,
            sound: row.sound !== false,
          });
        },
      )
      .subscribe();

    const handleSwMessage = (event: MessageEvent) => {
      const msg = event.data as { type?: string; url?: string } | null;
      if (!msg?.type) return;
      if (msg.type === "FATUREAQUI_PUSH_RECEIVED") {
        queryClient.invalidateQueries({ queryKey: ["notifications", user.id] });
      } else if (msg.type === "FATUREAQUI_NAVIGATE" && msg.url) {
        navigate({ to: msg.url as never });
      }
    };

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", handleSwMessage);
    }

    return () => {
      supabase.removeChannel(channel);
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", handleSwMessage);
      }
    };
  }, [user?.id, queryClient, navigate]);

  // 2. Daily smart operational digest (overdue FT invoices + expiring batches) once per day
  useEffect(() => {
    if (!user?.id || !companyId || isAdmin || typeof window === "undefined") return;

    const todayStr = new Date().toISOString().split("T")[0];
    const dailyKey = `fatureaqui_daily_digest_${user.id}_${todayStr}`;
    if (window.localStorage.getItem(dailyKey)) return;
    window.localStorage.setItem(dailyKey, "checked");

    const runDigest = async () => {
      try {
        await supabase.rpc("sync_company_payment_reminders");

        const soonDate = new Date();
        soonDate.setDate(soonDate.getDate() + 15);
        const soonStr = soonDate.toISOString().split("T")[0];

        const [overdueRes, batchesRes] = await Promise.all([
          supabase
            .from("documents")
            .select("id", { count: "exact", head: true })
            .eq("company_id", companyId)
            .eq("type", "FT")
            .in("status", ["emitido", "parcial"])
            .lt("due_date", todayStr),
          supabase
            .from("product_batches")
            .select("id", { count: "exact", head: true })
            .eq("company_id", companyId)
            .not("expiry_date", "is", null)
            .lte("expiry_date", soonStr),
        ]);

        const overdueCount = overdueRes.count || 0;
        const expiringCount = batchesRes.count || 0;

        if (overdueCount > 0) {
          await supabase.from("notifications").insert({
            user_id: user.id,
            title: `${overdueCount} fatura(s) com vencimento ultrapassado`,
            message:
              "Verifique os documentos pendentes de cobrança para enviar lembrete ao cliente.",
            type: "warning",
            link: "/painel/facturacao",
            event_key: "daily_overdue_invoices",
            sound: true,
          });
        }

        if (expiringCount > 0) {
          await supabase.from("notifications").insert({
            user_id: user.id,
            title: `${expiringCount} lote(s) perto da validade ou expirados`,
            message: "Consulte os lotes de stock com validade igual ou inferior a 15 dias.",
            type: "warning",
            link: "/painel/lotes",
            event_key: "daily_expiring_batches",
            sound: true,
          });
        }
      } catch {
        // Ignore optional digest errors cleanly
      }
    };

    const timer = window.setTimeout(runDigest, 3500);
    return () => window.clearTimeout(timer);
  }, [user?.id, companyId, isAdmin]);
}
