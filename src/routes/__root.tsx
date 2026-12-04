import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { AuthProvider } from "@/hooks/use-auth";
import "@/lib/i18n";
import { useTranslation } from "react-i18next";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-4 p-4 bg-destructive/10 text-destructive rounded-md text-xs font-mono text-left overflow-auto max-h-32">
          {error.message || "Unknown error"}
        </div>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#02664D" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { name: "apple-mobile-web-app-title", content: "FatureAqui" },
      { httpEquiv: "Content-Security-Policy", content: "default-src 'self' https: wss:; script-src 'self' 'unsafe-inline' 'unsafe-eval' https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob: https:; media-src 'self' data: blob:; worker-src 'self' blob:; connect-src 'self' https: wss:;" },
      { title: "FatureAqui — Sistema de Faturação Empresarial Moçambique | Emitir VD, Recibos e Guias" },
      {
        name: "description",
        content: "Sistema de faturação empresarial completo, online e barato em Moçambique, certificado pela AT. Emita Vendas a Dinheiro (VD), Faturas, Recibos e Guias de Remessa em segundos de forma simples e rápida.",
      },
      { name: "keywords", content: "Sistema de faturacao, vd, Venda a dinheiro, recibos, guias de remessa, sistema empresarial, sistemas de faturacao gratuitas, Notas de credito, Faturacao online, Mocambique, Faturas baratas, software de faturação, faturar online, software certificado AT" },
      { name: "robots", content: "index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" },
      { property: "og:title", content: "FatureAqui — Sistema Empresarial de Faturação em Moçambique" },
      {
        property: "og:description",
        content: "Emita Vendas a Dinheiro (VD), Faturas, Recibos e Guias de Remessa rapidamente. Teste grátis o sistema de faturação mais acessível de Moçambique, certificado pela AT.",
      },
      { property: "og:type", content: "website" },
      { property: "og:url", content: "https://fatureaqui.com" },
      { property: "og:site_name", content: "FatureAqui" },
      { property: "og:locale", content: "pt_MZ" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "FatureAqui — Software de Faturação Moçambique" },
      { name: "twitter:description", content: "Emita faturas em segundos com o sistema mais fácil de Moçambique. Certificado pela AT." },
      { name: "twitter:image", content: "https://fatureaqui.com/og-image.png" },
      { property: "og:image", content: "https://fatureaqui.com/og-image.png" },
      { property: "og:image:width", content: "1200" },
      { property: "og:image:height", content: "630" },
      { name: "google-site-verification", content: "Q-lHKEc1oD3LJQ_cCGI-IYm_qhf7Gz35qIsQlCVdDdA" },
    ],
    links: [
      { rel: "manifest", href: "/manifest.json" },
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/icons/icon-192x192.png", type: "image/png", sizes: "192x192" },
      { rel: "icon", href: "/icons/icon-512x512.png", type: "image/png", sizes: "512x512" },
      { rel: "icon", href: "/favicon.png", type: "image/png" },
      { rel: "apple-touch-icon", href: "/icons/apple-touch-icon-180x180.png", sizes: "180x180" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      {
        rel: "preconnect",
        href: "https://fonts.gstatic.com",
        crossOrigin: "anonymous",
      },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&display=swap",
        crossOrigin: "anonymous",
      },
    ],
    scripts: [
      {
        type: "application/ld+json",
        children: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          "name": "FatureAqui",
          "operatingSystem": "WebBrowser",
          "applicationCategory": "BusinessApplication",
          "aggregateRating": {
            "@type": "AggregateRating",
            "ratingValue": "4.9",
            "ratingCount": "128"
          },
          "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "MZN",
            "description": "Comece grátis, planos acessíveis para pequenas e médias empresas"
          },
          "featureList": [
            "Emissão de Vendas a Dinheiro (VD)",
            "Emissão de Faturas e Recibos",
            "Guias de Remessa e Transporte",
            "Notas de Crédito e Débito",
            "Certificado pela AT Moçambique",
            "Integração com M-Pesa"
          ],
          "description": "O FatureAqui é o sistema empresarial de faturação mais acessível de Moçambique. Ideal para quem procura desde sistemas de faturação gratuitas até soluções profissionais. Permite emitir VD (Vendas a Dinheiro), faturas, recibos, guias de remessa e notas de crédito com certificação da Autoridade Tributária (AT).",
          "url": "https://fatureaqui.com",
          "publisher": {
            "@type": "Organization",
            "name": "FatureAqui Moçambique"
          }
        })
      },
      {
        children: `
          if ('serviceWorker' in navigator) {
            window.addEventListener('load', () => {
              navigator.serviceWorker.register('/sw.js').catch(error => {
                console.log('SW registration failed: ', error);
              });
            });
          }
        `
      }
    ]
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt" suppressHydrationWarning>
      <head>
        <HeadContent />
        {/* Google Analytics Placeholder */}
        {/* <script async src="https://www.googletagmanager.com/gtag/js?id=G-XXXXXXXXXX"></script>
        <script dangerouslySetInnerHTML={{
          __html: \`
            window.dataLayer = window.dataLayer || [];
            function gtag(){dataLayer.push(arguments);}
            gtag('js', new Date());
            gtag('config', 'G-XXXXXXXXXX');
          \`
        }} /> */}
        {/* Meta Pixel Placeholder */}
        {/* <script dangerouslySetInnerHTML={{
          __html: \`
            !function(f,b,e,v,n,t,s)
            {if(f.fbq)return;n=f.fbq=function(){n.callMethod?
            n.callMethod.apply(n,arguments):n.queue.push(arguments)};
            if(!f._fbq)f._fbq=n;n.push=n;n.loaded=!0;n.version='2.0';
            n.queue=[];t=b.createElement(e);t.async=!0;
            t.src=v;s=b.getElementsByTagName(e)[0];
            s.parentNode.insertBefore(t,s)}(window, document,'script',
            'https://connect.facebook.net/en_US/fbevents.js');
            fbq('init', 'XXXXXXXXXXXXXXXX');
            fbq('track', 'PageView');
          \`
        }} /> */}
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

import { Toaster } from "sonner";
import i18n, { applyDetectedClientLanguage } from "@/lib/i18n";
import { I18nextProvider } from "react-i18next";

function RootComponent() {
  const { queryClient } = Route.useRouteContext();

  useEffect(() => {
    applyDetectedClientLanguage();
  }, []);

  return (
    <I18nextProvider i18n={i18n}>
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
          <Outlet />
          <Toaster position="top-right" richColors />
        </AuthProvider>
      </QueryClientProvider>
    </I18nextProvider>
  );
}
