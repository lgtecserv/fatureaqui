import { useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { ExternalLink, GripVertical } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/hooks/use-auth";
import { buildSupportWhatsAppUrl } from "@/lib/support-whatsapp";
import { DraggableFloatingWidget } from "@/components/ui/draggable-floating-widget";
import type { Company } from "@/types";

export function WhatsAppIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M16.002 3C8.832 3 3 8.832 3 16.002c0 2.294.602 4.534 1.744 6.506L3 29l6.678-1.714A12.94 12.94 0 0 0 16.002 29C23.172 29 29 23.172 29 16.002S23.172 3 16.002 3zm0 23.62c-1.99 0-3.938-.534-5.636-1.544l-.404-.24-3.963 1.017 1.058-3.864-.263-.42A10.576 10.576 0 0 1 5.38 16.002C5.38 10.145 10.145 5.38 16.002 5.38S26.62 10.145 26.62 16.002 21.859 26.62 16.002 26.62zm5.825-7.934c-.32-.16-1.89-.933-2.183-1.04-.293-.107-.506-.16-.72.16-.213.32-.826 1.04-1.013 1.253-.187.213-.373.24-.693.08-.32-.16-1.35-.498-2.572-1.588-.95-.847-1.592-1.894-1.778-2.214-.187-.32-.02-.493.14-.652.144-.144.32-.373.48-.56.16-.187.213-.32.32-.533.107-.213.053-.4-.027-.56-.08-.16-.72-1.733-.986-2.373-.26-.623-.523-.538-.72-.548-.186-.009-.4-.011-.613-.011s-.56.08-.853.4c-.293.32-1.12 1.093-1.12 2.666 0 1.573 1.147 3.093 1.307 3.306.16.213 2.256 3.445 5.465 4.83.764.33 1.36.527 1.824.674.766.244 1.464.21 2.016.127.615-.092 1.89-.773 2.157-1.52.266-.746.266-1.386.186-1.52-.08-.133-.293-.213-.613-.373z" />
    </svg>
  );
}

export function useSupportWhatsApp(opts?: {
  company?: Pick<Company, "name"> | null;
  ticketSubject?: string | null;
}) {
  const { user } = useAuth();
  const location = useLocation();

  const { data: settings } = useQuery({
    queryKey: ["system-settings"],
    queryFn: async () => {
      const { data } = await supabase
        .from("system_settings")
        .select("support_phone, support_email")
        .eq("id", "00000000-0000-0000-0000-000000000001")
        .maybeSingle();
      return data as { support_phone?: string | null; support_email?: string | null } | null;
    },
    staleTime: 1000 * 60 * 5,
  });

  const resolved = buildSupportWhatsAppUrl({
    supportPhone: settings?.support_phone,
    companyName: opts?.company?.name,
    userEmail: user?.email,
    ticketSubject: opts?.ticketSubject,
    currentPath: location.pathname,
  });

  return {
    ...resolved,
    supportPhoneDisplay: settings?.support_phone || null,
  };
}

/**
 * Global draggable floating WhatsApp Support button (user can move anywhere on screen).
 */
export function WhatsAppSupportFloatingButton({
  company,
}: {
  company?: Pick<Company, "name"> | null;
}) {
  const { url } = useSupportWhatsApp({ company });

  return (
    <DraggableFloatingWidget
      storageKey="fatureaqui_floating_pos_whatsapp"
      defaultBottom={84}
      defaultRight={20}
    >
      {({ isDragging }) => (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
          aria-label="Suporte pelo WhatsApp (arraste para mover)"
          title="Clique para falar no WhatsApp ou arraste para mover"
          className={`group relative flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#25D366] via-[#20BD5A] to-[#128C7E] text-white w-12 h-12 sm:w-auto sm:h-auto sm:pl-2.5 sm:pr-4 sm:py-2.5 shadow-xl shadow-[#25D366]/30 transition-shadow duration-200 border border-white/25 ${
            isDragging ? "scale-105 shadow-2xl opacity-95" : "hover:shadow-2xl hover:shadow-[#25D366]/45"
          }`}
        >
          <GripVertical className="hidden sm:block h-3.5 w-3.5 text-white/65 shrink-0" />
          <span className="relative flex items-center justify-center">
            <WhatsAppIcon className="h-5 w-5 text-white shrink-0" />
            <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-white ring-2 ring-[#25D366] animate-pulse" />
          </span>
          <span className="hidden sm:inline-block text-sm font-extrabold tracking-tight whitespace-nowrap">
            Suporte WhatsApp
          </span>
        </a>
      )}
    </DraggableFloatingWidget>
  );
}

/**
 * Prominent WhatsApp Support banner card for the Support Tickets page.
 */
export function WhatsAppSupportCard({
  company,
  ticketSubject,
}: {
  company?: Pick<Company, "name"> | null;
  ticketSubject?: string | null;
}) {
  const { url, supportPhoneDisplay } = useSupportWhatsApp({ company, ticketSubject });

  return (
    <div className="mb-5 flex flex-col gap-4 rounded-2xl border-2 border-[#25D366]/35 bg-gradient-to-r from-[#25D366]/12 via-[#20BD5A]/8 to-emerald-500/10 p-4 sm:p-5 sm:flex-row sm:items-center sm:justify-between shadow-soft">
      <div className="flex items-start sm:items-center gap-3.5 min-w-0">
        <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#25D366] text-white shadow-md shadow-[#25D366]/30">
          <WhatsAppIcon className="h-6 w-6" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm sm:text-base font-extrabold text-foreground">
              Atendimento Rápido pelo WhatsApp
            </h3>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#25D366]/15 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#128C7E] dark:text-[#25D366]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#25D366] animate-pulse" />
              Resposta Rápida
            </span>
          </div>
          <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
            Precisa de resolver uma dúvida urgente sobre faturas, pagamentos ou conta? Fale diretamente com a nossa equipa no WhatsApp
            {supportPhoneDisplay ? ` (${supportPhoneDisplay})` : ""}.
          </p>
        </div>
      </div>

      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-full bg-[#25D366] px-5 text-sm font-extrabold text-white shadow-md shadow-[#25D366]/30 transition hover:bg-[#1EB958] hover:scale-[1.02] active:scale-95"
      >
        <WhatsAppIcon className="h-5 w-5 shrink-0" />
        <span>Suporte WhatsApp</span>
        <ExternalLink className="h-3.5 w-3.5 opacity-85 shrink-0" />
      </a>
    </div>
  );
}

/**
 * Compact inline WhatsApp support button for ticket chat header & sidebar.
 */
export function WhatsAppSupportInlineButton({
  company,
  ticketSubject,
  label = "Suporte WhatsApp",
  className = "",
}: {
  company?: Pick<Company, "name"> | null;
  ticketSubject?: string | null;
  label?: string;
  className?: string;
}) {
  const { url } = useSupportWhatsApp({ company, ticketSubject });

  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center justify-center gap-2 rounded-full bg-[#25D366] px-4 py-2 text-xs sm:text-sm font-extrabold text-white shadow-sm shadow-[#25D366]/30 transition hover:bg-[#1EB958] active:scale-95 ${className}`}
    >
      <WhatsAppIcon className="h-4 w-4 shrink-0" />
      <span className="whitespace-nowrap">{label}</span>
    </a>
  );
}
