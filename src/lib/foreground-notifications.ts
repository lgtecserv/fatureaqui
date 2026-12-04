import { playNotificationChime } from "@/lib/notification-sound";

export interface ForegroundBannerItem {
  id: string;
  title: string;
  message: string;
  type: "info" | "success" | "warning" | "error";
  link?: string;
  sound?: boolean;
  createdAt: number;
}

type BannerListener = (item: ForegroundBannerItem) => void;
const listeners = new Set<BannerListener>();
const shownIds = new Set<string>();

export function subscribeForegroundNotificationBanner(
  handler: BannerListener,
): () => void {
  listeners.add(handler);
  return () => {
    listeners.delete(handler);
  };
}

export function pushForegroundNotificationBanner(
  item: Omit<ForegroundBannerItem, "createdAt">,
): void {
  if (shownIds.has(item.id)) return;
  shownIds.add(item.id);
  if (shownIds.size > 200) {
    const first = shownIds.values().next().value;
    if (first) shownIds.delete(first);
  }

  if (item.sound !== false) {
    playNotificationChime();
  }

  const full: ForegroundBannerItem = { ...item, createdAt: Date.now() };
  listeners.forEach((fn) => fn(full));
}
