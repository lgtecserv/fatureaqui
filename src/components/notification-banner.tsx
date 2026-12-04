import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  Bell,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  X,
  ArrowRight,
  Sparkles,
} from "lucide-react";
import {
  subscribeForegroundNotificationBanner,
  type ForegroundBannerItem,
} from "@/lib/foreground-notifications";

function getAccentStyles(type: ForegroundBannerItem["type"]) {
  switch (type) {
    case "success":
      return {
        bar: "from-emerald-500 via-teal-500 to-emerald-600",
        ring: "bg-emerald-500/12 text-emerald-600 ring-emerald-500/20",
        Icon: CheckCircle2,
      };
    case "warning":
      return {
        bar: "from-amber-500 via-orange-500 to-amber-600",
        ring: "bg-amber-500/12 text-amber-600 ring-amber-500/20",
        Icon: AlertTriangle,
      };
    case "error":
      return {
        bar: "from-rose-500 via-red-500 to-rose-600",
        ring: "bg-rose-500/12 text-rose-600 ring-rose-500/20",
        Icon: XCircle,
      };
    default:
      return {
        bar: "from-[#02664D] via-emerald-500 to-teal-500",
        ring: "bg-[#02664D]/12 text-[#02664D] ring-[#02664D]/20",
        Icon: Bell,
      };
  }
}

export function RealtimeNotificationHost({
  onMarkRead,
}: {
  onMarkRead?: (id: string) => void;
}) {
  const navigate = useNavigate();
  const [banners, setBanners] = useState<ForegroundBannerItem[]>([]);
  const [pausedId, setPausedId] = useState<string | null>(null);

  useEffect(() => {
    return subscribeForegroundNotificationBanner((item) => {
      setBanners((prev) => [item, ...prev].slice(0, 3));
    });
  }, []);

  useEffect(() => {
    if (banners.length === 0) return;
    const timers = banners.map((banner) => {
      if (pausedId === banner.id) return null;
      return window.setTimeout(() => {
        setBanners((prev) => prev.filter((b) => b.id !== banner.id));
      }, 6500);
    });
    return () => {
      timers.forEach((t) => {
        if (t !== null) window.clearTimeout(t);
      });
    };
  }, [banners, pausedId]);

  if (banners.length === 0) return null;

  const dismiss = (id: string) => {
    setBanners((prev) => prev.filter((b) => b.id !== id));
  };

  const openBanner = (banner: ForegroundBannerItem) => {
    if (!banner.id.startsWith("local-")) {
      onMarkRead?.(banner.id);
    }
    dismiss(banner.id);
    if (banner.link) {
      navigate({ to: banner.link as never });
    }
  };

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 top-3 z-[120] flex flex-col gap-2.5 sm:inset-x-auto sm:right-5 sm:top-5 sm:w-[400px]"
    >
      {banners.map((banner) => {
        const accent = getAccentStyles(banner.type);
        const AccentIcon = accent.Icon;

        return (
          <div
            key={banner.id}
            onMouseEnter={() => setPausedId(banner.id)}
            onMouseLeave={() => setPausedId(null)}
            className="pointer-events-auto relative overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-[0_18px_45px_-12px_rgba(2,102,77,0.28)] backdrop-blur-xl transition-all duration-300 animate-in slide-in-from-top-4 fade-in"
          >
            {/* Top Brand Accent Bar */}
            <div className={`h-1 w-full bg-gradient-to-r ${accent.bar}`} />

            <div className="flex items-start gap-3 p-3.5 sm:p-4">
              {/* App Mark + Status Icon */}
              <div className="relative shrink-0">
                <div className="grid h-11 w-11 place-items-center rounded-xl border border-border/60 bg-white shadow-xs p-1.5">
                  <img
                    src="/icons/icon-192x192.png"
                    alt="FatureAqui"
                    className="h-full w-full object-contain"
                  />
                </div>
                <span
                  className={`absolute -bottom-1 -right-1 grid h-5 w-5 place-items-center rounded-full bg-card ring-1 ${accent.ring} shadow-xs`}
                >
                  <AccentIcon className="h-3 w-3" />
                </span>
              </div>

              {/* Text Content */}
              <button
                type="button"
                onClick={() => openBanner(banner)}
                className="min-w-0 flex-1 text-left focus:outline-none"
              >
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold text-foreground">
                    {banner.title}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                    <Sparkles className="h-2.5 w-2.5" />
                    Agora
                  </span>
                </div>

                <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {banner.message}
                </p>

                {banner.link && (
                  <span className="mt-2 inline-flex items-center gap-1 text-[11px] font-semibold text-primary">
                    Abrir detalhes
                    <ArrowRight className="h-3 w-3" />
                  </span>
                )}
              </button>

              {/* Close */}
              <button
                type="button"
                aria-label="Fechar notificação"
                onClick={() => dismiss(banner.id)}
                className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
