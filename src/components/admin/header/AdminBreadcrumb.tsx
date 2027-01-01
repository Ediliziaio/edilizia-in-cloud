import { clientListHref } from "@/lib/admin/clientNavigation";
import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ChevronRight, Home } from "lucide-react";
import ediliziaLogoSmall from "@/assets/edilizia-in-cloud-logo-small.webp";
import { cn } from "@/lib/utils";
import { gruppoDi, madreDi, paginaDi } from "@/config/adminNav";
import { ADMIN_SETTINGS_NAV, vociImpostazioni } from "@/config/adminSettingsNav";
import { useIsMobile } from "@/hooks/use-mobile";

interface BreadcrumbSegment {
  label: string;
  href?: string;
}

// Pagine che non stanno nel menu: le altre prendono il nome da lì (`adminNav`, `adminSettingsNav`), così testata e
// menu dicono sempre la stessa cosa.
const FUORI_MENU: Record<string, string> = {
  "/admin/menu": "Menu",
  "/admin/email/ai": "Regole AI",
  "/admin/aziende/nuova": "Nuova azienda",
  "/admin/marketing/preventivi/nuovo": "Nuovo preventivo",
};

/** Il nome del dettaglio, sotto la voce che lo contiene. */
const DETTAGLI: [RegExp, string][] = [
  [/^\/admin\/aziende\/[^/]+$/, "Scheda cliente"],
  [/^\/admin\/companies\/[^/]+\/pacchetto-custom$/, "Pacchetto personalizzato"],
  [/^\/admin\/piani\/[^/]+$/, "Piano"],
  [/^\/admin\/marketing\/contatti\/[^/]+/, "Dettaglio contatto"],
  [/^\/admin\/marketing\/preventivi\/[^/]+\/modifica$/, "Modifica preventivo"],
  [/^\/admin\/marketing\/preventivi\/[^/]+$/, "Dettaglio preventivo"],
];

export function AdminBreadcrumb() {
  const location = useLocation();
  const isMobile = useIsMobile();

  const segments = useMemo(() => {
    const path = location.pathname.replace(/\/+$/, "") || "/";
    const result: BreadcrumbSegment[] = [];
    // L'icona della casa porta già a «Oggi».

    const pagina = paginaDi(path, location.search);
    if (!pagina && path.startsWith("/admin/impostazioni")) {
      result.push({ label: "Impostazioni", href: "/admin/impostazioni/mio-profilo" });
      const voci = vociImpostazioni(ADMIN_SETTINGS_NAV.flatMap((g) => g.items), () => true);
      const voce = voci.find((v) => v.pagine.some((p) => p.url === path));
      if (!voce) return [...result, { label: "Configurazione" }];
      result.push({ label: voce.voce ?? voce.label, href: voce.url });
      const scheda = voce.pagine.find((p) => p.url === path);
      if (scheda?.sotto) result.push({ label: scheda.scheda ?? scheda.label });
      return result;
    }
    if (!pagina) return FUORI_MENU[path] ? [{ label: FUORI_MENU[path] }] : result;

    const madre = madreDi(pagina);
    const gruppo = gruppoDi(pagina);
    if (gruppo) result.push({ label: gruppo.label });
    result.push({ label: madre.title, href: madre.url });
    if (pagina !== madre) result.push({ label: pagina.scheda ?? pagina.title, href: pagina.url });

    const dettaglio = FUORI_MENU[path] ?? DETTAGLI.find(([via]) => via.test(path))?.[1];
    if (dettaglio) {
      // Dalla scheda si torna all'elenco com'era, coi suoi filtri.
      if (madre.url === "/admin/aziende") result[result.length - 1].href = clientListHref(new URLSearchParams(location.search).get("list"));
      result.push({ label: dettaglio });
    }
    return result;
  }, [location.pathname, location.search]);

  if (segments.length === 0) return null;

  // Telefono: come nell'area azienda, freccia indietro nelle pagine interne, logo e sotto il nome della pagina.
  if (isMobile) {
    const lastSeg = segments[segments.length - 1];
    // Dalle impostazioni si esce: le altre pagine sono nella riga sotto (AdminMobileSettingsNav).
    const parentSeg = location.pathname.startsWith("/admin/impostazioni") ? { label: "Oggi", href: "/admin" } : segments.length > 1 ? segments[segments.length - 2] : null;
    return (
      <nav className="flex min-w-0 items-center gap-1" aria-label="Breadcrumb">
        {parentSeg?.href && (
          <Link data-indietro-app to={parentSeg.href} aria-label={`Torna a ${parentSeg.label}`} className="-ml-1 flex size-10 shrink-0 items-center justify-center rounded-md text-foreground">
            <ArrowLeft className="size-5" aria-hidden="true" />
          </Link>
        )}
        <span className="flex min-w-0 flex-col items-start leading-none">
          <Link to="/admin" aria-label="Oggi" className="tap-compact block">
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
      <Link to="/admin" aria-label="Oggi" className="text-muted-foreground hover:text-foreground transition-colors">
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
