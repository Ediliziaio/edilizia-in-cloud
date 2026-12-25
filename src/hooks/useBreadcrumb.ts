import { useLocation } from "react-router-dom";
import { useMemo } from "react";
import { nelCruscotto, SCHEDE } from "@/lib/cruscotto/schede";
import { macroAreas } from "@/lib/sidebarConfig";
import { Settings, Euro, Gauge } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { currentGareSection,gareMacroArea,gareRoot,gareSections,sectionHref } from "@/modules/gare-appalti/navigation";

interface BreadcrumbResult {
  area: string | null;
  areaIcon: LucideIcon | null;
  page: string | null;
  pageUrl: string | null;
}

const tipoLabels: Record<string, string> = {
  fattura: "Fatture",
  proforma: "Pro forma",
  nota_credito: "Note di Credito",
  ddt: "Bolle / DDT",
  preventivo: "Preventivi",
  cestino: "Cestino",
};

/** Pagine degli acquisti senza una voce di menu: la testata restava vuota e la scheda del browser diceva solo l'azienda. */
const PAGINE_ACQUISTI: [string, string][] = [
  ["/azienda/fabbisogno-materiali", "Fabbisogno materiali"],
  ["/azienda/ordini-acquisto", "Ordini e Acquisti"],
  ["/azienda/richieste-offerta", "Richieste d'offerta"],
  ["/azienda/ddt", "Bolle / DDT fornitori"],
];

export function breadcrumbFor(pathname:string,search=''):BreadcrumbResult {
  if (pathname === gareRoot || pathname.startsWith(gareRoot + "/")) {
    const section=currentGareSection(pathname,search);
    return {area:gareMacroArea.title,areaIcon:gareMacroArea.icon,page:gareSections.find(item=>item.id===section)!.title,pageUrl:sectionHref(section)};
  }
    // Il Cruscotto: quattro indirizzi in tre rami diversi, più le dashboard create.
    if (nelCruscotto(pathname)) {
      const scheda = SCHEDE.find((s) => s.url === pathname);
      return { area: "Cruscotto", areaIcon: Gauge, page: scheda?.label ?? null, pageUrl: scheda?.url ?? null };
    }
    // Settings pages — special case
    if (pathname.startsWith("/azienda/impostazioni")) {
      return {
        area: "Impostazioni",
        areaIcon: Settings,
        page: null,
        pageUrl: null,
      };
    }

    // Documenti page with ?tipo= query param
    if (pathname === "/azienda/documenti") {
      const params = new URLSearchParams(search);
      const tipo = params.get("tipo");
      return {
        area: "Finanza",
        areaIcon: Euro,
        page: tipo ? tipoLabels[tipo] ?? "Fatture" : "Fatture",
        pageUrl: "/azienda/documenti",
      };
    }

    // /azienda/marketing/firma-elettronica è solo un redirect legacy (Navigate replace
    // in companyRoutes): la firma vive unicamente in Cantieri & Lavori.
    if (pathname === "/azienda/firma-elettronica" || pathname.startsWith("/azienda/firma-elettronica/")) {
      return {
        area: "Cantieri & Lavori",
        areaIcon: macroAreas.find((macroArea) => macroArea.id === "area_cantieri")?.icon ?? null,
        page: "Firma Elettronica",
        pageUrl: "/azienda/firma-elettronica",
      };
    }

    // La scheda di un mezzo, i pedaggi e l'inventario stanno sotto «Manodopera e Mezzi», ma hanno un indirizzo loro.
    if (pathname.startsWith("/azienda/mezzi")) {
      const area = macroAreas.find((macroArea) => macroArea.id === "area_cantieri");
      const voce = area?.items.find((item) => item.url === "/azienda/manodopera");
      if (area && voce) return { area: area.title, areaIcon: area.icon, page: voce.title, pageUrl: voce.url };
    }

    const acquisti = PAGINE_ACQUISTI.find(([inizio]) => pathname === inizio || pathname.startsWith(inizio + "/"));
    if (acquisti) {
      const area = macroAreas.find((macroArea) => macroArea.id === "area_cantieri");
      return { area: area?.title ?? null, areaIcon: area?.icon ?? null, page: acquisti[1], pageUrl: null };
    }

    // Programmazione ha una voce sua nel menu, ma vive dentro l'elenco commesse: senza questo il percorso diceva «Commesse».
    if (pathname === "/azienda/ordini" && new URLSearchParams(search).get("tab") === "programmazione") {
      const area = macroAreas.find((macroArea) => macroArea.id === "area_cantieri");
      return { area: area?.title ?? null, areaIcon: area?.icon ?? null, page: "Programmazione", pageUrl: "/azienda/ordini" };
    }

    // Flatten all items across all areas, sort globally by URL length descending
    // so more specific routes always win (e.g. /azienda/prima-nota beats /azienda)
    const allCandidates = macroAreas.flatMap((area) =>
      area.items.map((item) => ({ area, item }))
    ).sort((a, b) => b.item.url.length - a.item.url.length);

    for (const { area, item } of allCandidates) {
      if (pathname === item.url || pathname.startsWith(item.url + "/")) {
        return {
          area: area.title,
          areaIcon: area.icon,
          page: item.title,
          pageUrl: item.url,
        };
      }
    }

    return { area: null, areaIcon: null, page: null, pageUrl: null };
}

export function useBreadcrumb(): BreadcrumbResult {
 const {pathname,search}=useLocation();
 return useMemo(()=>breadcrumbFor(pathname,search),[pathname,search]);
}
