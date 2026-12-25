import { clientListHref } from "@/lib/admin/clientNavigation";
import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ChevronRight, Home } from "lucide-react";
import ediliziaLogoSmall from "@/assets/edilizia-in-cloud-logo-small.webp";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";

interface BreadcrumbSegment {
  label: string;
  href?: string;
}

// Una voce per ogni pagina vera (i rimandi non servono: l'indirizzo cambia
// prima che il breadcrumb si veda). Senza voce il titolo restava vuoto.
const ROUTE_MAP: Record<string, string> = {
  "/admin": "Dashboard",
  "/admin/aziende": "Clienti",
  "/admin/utenti": "Utenti",
  "/admin/menu": "Menu",
  "/admin/implementazioni": "Implementazioni",
  "/admin/impostazioni/modelli-cantiere": "Modelli di cantiere",
  "/admin/impostazioni/meta-lead-esclusioni": "Esclusioni lead Meta",
  "/admin/impostazioni/sicurezza": "Sicurezza",
  "/admin/impostazioni/operazioni": "Operazioni",
  "/admin/impostazioni/api-mcp": "API e collegamenti MCP",
  "/admin/attivita": "Attività",
  "/admin/chat": "Chat team",
  "/admin/email": "Email",
  "/admin/email/ai": "AI della casella email",
  "/admin/fatturato": "Fatturato",
  "/admin/insoluti": "Insoluti",
  "/admin/fatturazione-elettronica": "Fatturazione elettronica",
  "/admin/cohort": "Coorti di ricavo",
  "/admin/dunning-templates": "Modelli recupero pagamenti",
  "/admin/referral": "Referral",
  "/admin/produttori": "Produttori",
  "/admin/commercialisti": "Commercialisti",
  "/admin/cs": "Assistenza Clienti",
  "/admin/portale-formazione": "Portale Formazione",
  "/admin/ai": "Intelligenza Artificiale",
  "/admin/silvio": "Silvio",
  "/admin/messaggi-programmati": "Messaggi programmati",
  "/admin/feature-flags": "Funzionalità Azienda",
  "/admin/feature-bundles": "Gruppi di funzionalità",
  "/admin/annunci": "Annunci",
  "/admin/changelog": "Novità",
  "/admin/fv-modulo": "Modulo fotovoltaico",
  "/admin/prezzari-regionali": "Prezzari regionali",
  "/admin/template-articoli": "Libreria listino",
  "/admin/manodopera-tariffe": "Manodopera (costo orario)",
  "/admin/coefficienti-tfr": "Coefficienti TFR (ISTAT)",
  "/admin/salute": "Salute piattaforma",
  "/admin/consumi": "Consumi per azienda",
  "/admin/sito": "Traffico sito",
  "/admin/siti": "Siti e Google",
  "/admin/connessioni": "Connessioni",
  "/admin/sms": "Prezzi e pacchetti SMS",
  "/admin/marketing": "Marketing",
  "/admin/marketing/dashboard": "Dashboard CRM",
  "/admin/marketing/clienti-servizio": "Clienti Servizi",
  "/admin/marketing/contatti": "Contatti",
  "/admin/marketing/lead-scraper": "Lead scraper",
  "/admin/marketing/opportunita": "Opportunità",
  "/admin/marketing/calendario": "Calendario",
  "/admin/marketing/email": "Email Marketing",
  "/admin/marketing/sms": "SMS Marketing",
  "/admin/marketing/whatsapp": "WhatsApp (Meta)",
  "/admin/marketing/whatsapp-locale": "WhatsApp dal telefono",
  "/admin/marketing/whatsapp-locale/campagne": "WhatsApp dal telefono",
  "/admin/marketing/whatsapp-locale/numeri": "WhatsApp dal telefono",
  "/admin/marketing/automazioni": "Automazioni",
  "/admin/marketing/automazioni/nuova": "Nuova automazione",
  "/admin/marketing/agenti-ai": "Agenti AI",
  "/admin/marketing/form-builder": "Form Builder",
  "/admin/marketing/reportistica": "Report",
  "/admin/marketing/sales-os": "Sales OS",
  "/admin/marketing/simulatore-roi": "Simulatore ROI",
  "/admin/marketing/preventivi": "Preventivi",
  "/admin/marketing/preventivi/nuovo": "Nuovo preventivo",
  "/admin/impostazioni": "Impostazioni",
  "/admin/impostazioni/mio-profilo": "Il mio profilo",
  "/admin/impostazioni/super-admin": "Gestione Team",
  "/admin/impostazioni/piattaforma": "Info Piattaforma",
  "/admin/impostazioni/campi-personalizzati": "Campi personalizzati",
  "/admin/impostazioni/prodotti-servizi": "Prodotti & Servizi",
  "/admin/impostazioni/integrazioni": "Integrazioni",
  "/admin/impostazioni/calendari": "Calendari marketing",
  "/admin/impostazioni/sequenze": "Pipeline di vendita",
  "/admin/impostazioni/banking": "Banking",
  "/admin/impostazioni/email": "Email",
  "/admin/impostazioni/preferenze-email": "Mittente e aspetto email",
  "/admin/impostazioni/dominio-email": "Dominio email",
  "/admin/impostazioni/notifiche": "Notifiche",
  "/admin/impostazioni/audit": "Registro Attività",
  "/admin/impostazioni/ip-allowlist": "IP autorizzati",
  "/admin/impostazioni/webhooks": "Webhook in uscita",
  "/admin/impostazioni/webhook-logs": "Registro webhook",
};

export function AdminBreadcrumb() {
  const location = useLocation();
  const isMobile = useIsMobile();

  const segments = useMemo(() => {
    const path = location.pathname.replace(/\/+$/, "") || "/";
    const result: BreadcrumbSegment[] = [];

    // The named home icon already links to the dashboard.

    // Marketing section
    if (path.startsWith("/admin/marketing")) {
      if (path !== "/admin/marketing") {
        result.push({ label: "Marketing", href: "/admin/marketing" });
      }
      // Contact detail
      if (path.match(/\/admin\/marketing\/contatti\/[^/]+/)) {
        result.push({ label: "Contatti", href: "/admin/marketing/contatti" });
        result.push({ label: "Dettaglio Contatto" });
        return result;
      }
    }

    // Settings section
    if (path.startsWith("/admin/impostazioni")) {
      result.push({ label: "Impostazioni", href: "/admin/impostazioni/mio-profilo" });
      const settingsPage = ROUTE_MAP[path] ?? "Configurazione";
      if (settingsPage && path !== "/admin/impostazioni") {
        result.push({ label: settingsPage });
      }
      return result;
    }

    // Nuova azienda e dettaglio piano: sotto la loro pagina madre
    if (path === "/admin/aziende/nuova") {
      result.push({ label: "Clienti", href: "/admin/aziende" });
      result.push({ label: "Nuova Azienda" });
      return result;
    }
    if (path.match(/\/admin\/piani\/[^/]+/)) {
      result.push({ label: "Fatturato", href: "/admin/fatturato?tab=piani" });
      result.push({ label: "Piano" });
      return result;
    }

    // Company detail
    if (path.match(/\/admin\/aziende\/[^/]+/) && !path.endsWith("/nuova")) {
      result.push({ label: "Clienti", href: "/admin/aziende" });
      result[result.length - 1].href = clientListHref(new URLSearchParams(location.search).get("list"));
      result.push({ label: "Scheda cliente" });
      return result;
    }

    if (/^\/admin\/marketing\/preventivi\/[^/]+(?:\/modifica)?$/.test(path) && !path.endsWith("/nuovo")) {
      result.push({ label: "Preventivi", href: "/admin/marketing/preventivi" });
      result.push({ label: path.endsWith("/modifica") ? "Modifica preventivo" : "Dettaglio preventivo" });
      return result;
    }
    if (/^\/admin\/companies\/[^/]+\/pacchetto-custom$/.test(path)) {
      result.push({ label: "Clienti", href: "/admin/aziende" });
      result.push({ label: "Pacchetto personalizzato" });
      return result;
    }

    // Direct route match
    const label = ROUTE_MAP[path];
    if (label) {
      result.push({ label });
    }

    return result;
  }, [location.pathname, location.search]);

  if (segments.length === 0) return null;

  // Telefono: come nell'area azienda, freccia indietro nelle pagine interne, logo e sotto il nome della pagina.
  if (isMobile) {
    const lastSeg = segments[segments.length - 1];
    // Dalle impostazioni si esce: le altre pagine sono nella riga sotto (AdminMobileSettingsNav).
    const parentSeg = location.pathname.startsWith("/admin/impostazioni") ? { label: "Dashboard", href: "/admin" } : segments.length > 1 ? segments[segments.length - 2] : null;
    return (
      <nav className="flex min-w-0 items-center gap-1" aria-label="Breadcrumb">
        {parentSeg?.href && (
          <Link to={parentSeg.href} aria-label={`Torna a ${parentSeg.label}`} className="-ml-1 flex size-10 shrink-0 items-center justify-center rounded-md text-foreground">
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
        )}
        <span className="flex min-w-0 flex-col items-start leading-none">
          <Link to="/admin" aria-label="Dashboard" className="tap-compact block">
            <img src={ediliziaLogoSmall} alt="" className="block h-8 w-auto select-none" loading="eager" />
          </Link>
          <span aria-current="page" className="mt-1 block w-full truncate text-left text-[11px] font-semibold leading-none text-foreground">
            {lastSeg.label}
          </span>
        </span>
      </nav>
    );
  }

  // Desktop: full breadcrumb trail
  return (
    <nav className="flex items-center gap-1 text-sm" aria-label="Breadcrumb">
      <Link to="/admin" aria-label="Dashboard" className="text-muted-foreground hover:text-foreground transition-colors">
        <Home className="h-3.5 w-3.5" />
      </Link>
      {segments.map((seg, i) => {
        const isLast = i === segments.length - 1;
        return (
          <div key={i} className="flex items-center gap-1">
            <ChevronRight className="h-3 w-3 text-muted-foreground/60" />
            {seg.href && !isLast ? (
              <Link
                to={seg.href}
                className="text-muted-foreground hover:text-foreground transition-colors text-xs font-medium"
              >
                {seg.label}
              </Link>
            ) : (
              <span aria-current={isLast ? "page" : undefined} className={cn("text-xs font-medium", isLast ? "text-foreground" : "text-muted-foreground")}>
                {seg.label}
              </span>
            )}
          </div>
        );
      })}
    </nav>
  );
}
