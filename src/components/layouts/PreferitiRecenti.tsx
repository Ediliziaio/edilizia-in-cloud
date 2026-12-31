/** «Preferiti» e «Aperti di recente» nel menu laterale dell'azienda. Senza niente da mostrare non occupa spazio. */
import { useId, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowDownUp, ChevronDown, Star } from "lucide-react";
import { SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { VOCE_MENU, VOCE_MENU_ATTIVA, VOCE_MENU_COMPATTA } from "@/components/layouts/stileMenu";
import { ICONA_SCHEDA, NOME_TIPO_SCHEDA, useNomiSchede, type MenuPersonale } from "@/hooks/useMenuPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { paginaDelMenu, schedaDaIndirizzo } from "@/lib/menu/menuPersonale";
import type { NavItem } from "@/lib/sidebarConfig";
import { cn } from "@/lib/utils";

interface Riga { k: string; Icona: NavItem["icon"]; nome: string | undefined; dettaglio?: string }

/** La stella a destra di una voce. `data-sidebar="menu-action"` fa lasciare alla voce il posto per lei. */
export function StellaPreferito({ nome, preferito, onClick }: { nome: string; preferito: boolean; onClick: () => void }) {
  const t = useT();
  return (
    <button type="button" data-sidebar="menu-action" aria-pressed={preferito} onClick={onClick}
      aria-label={t("Aggiungi {nome} ai preferiti", { nome })}
      title={preferito ? t("Rimuovi dai preferiti") : t("Aggiungi ai preferiti")}
      className="menu-stella absolute end-0 top-0 flex h-8 w-8 items-center justify-center rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
      <Star className="size-3.5" />
    </button>
  );
}

/** Accanto al titolo. Quando il titolo è generico, esplicita il nome della vista. */
export function StellaPaginaInterna({ menu, pagine }: { menu: MenuPersonale; pagine: NavItem[] }) {
  const t = useT();
  const { pathname, search } = useLocation();
  const commesse = pathname === "/azienda/ordini";
  const tab = new URLSearchParams(search).get("tab");
  const url = commesse && (!tab || tab === "ordini")
    ? pathname : paginaDelMenu(pathname, search, pagine.map((v) => v.url));
  const voce = url && menu.voce(url);
  if (!url || !voce) return null;
  const preferito = menu.ePreferito(url);
  const nome = t(voce.title);
  const azione = preferito ? t("Rimuovi dai preferiti") + " · " + nome : t("Aggiungi {nome} ai preferiti", { nome });
  return (
    <button type="button" aria-label={azione} title={azione} aria-pressed={preferito}
      onClick={() => menu.alterna(url)}
      className="inline-flex h-8 min-w-8 shrink-0 items-center justify-center gap-1.5 rounded-lg px-1 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-pressed:text-orange-600">
      {!commesse && <span className="text-foreground">{nome}</span>}
      <Star aria-hidden className={cn("size-[18px]", preferito && "fill-current")} />
    </button>
  );
}

/* «Aperti di recente» è chiuso di partenza: il menu resta corto. Chi lo lascia aperto lo ritrova aperto. */
const CHIAVE_RECENTI = "eic-menu:recenti-aperti";
function leggiAperti() { try { return localStorage.getItem(CHIAVE_RECENTI) === "1"; } catch { return false; } }

const TITOLO = "menu-sfuma flex w-full items-center justify-between px-3 pb-0.5 pt-1 text-[11px] font-semibold text-muted-foreground";

export function PreferitiRecenti({ menu, onOrdina }: { menu: MenuPersonale; onOrdina?: () => void }) {
  const t = useT();
  const idRecenti = useId();
  const [aperti, setAperti] = useState(leggiAperti);
  const apri = () => {
    setAperti(!aperti);
    try { localStorage.setItem(CHIAVE_RECENTI, aperti ? "0" : "1"); } catch { /* vale finché la pagina resta aperta */ }
  };
  const nomeDi = useNomiSchede([...menu.preferiti, ...menu.recenti]);
  const gruppo = (titolo: string, voci: string[], tendina = false) => {
    const righe = voci.map((k): Riga | null => {
      const scheda = schedaDaIndirizzo(k);
      const pagina = menu.voce(k)!;
      if (!scheda) return { k, Icona: pagina.icon, nome: t(pagina.title) };
      const letto = nomeDi(k);
      if (letto === null) return null;
      return { k, Icona: ICONA_SCHEDA[scheda.tipo], nome: letto && (letto.nome || t(NOME_TIPO_SCHEDA[scheda.tipo])), dettaglio: letto?.dettaglio };
    }).filter((r) => r !== null);
    if (!righe.length) return null;
    return (
      <SidebarGroup role="group" aria-label={titolo} className="px-3 py-1">
        {tendina ? (
          <button type="button" aria-expanded={aperti} aria-controls={idRecenti} onClick={apri}
            className={cn(TITOLO, "rounded-md py-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring")}>
            {titolo}
            <ChevronDown aria-hidden className={cn("size-3.5 opacity-60 transition-transform duration-200", aperti && "rotate-180")} />
          </button>
        ) : (
          <div className={TITOLO}>
            <span aria-hidden>{titolo}</span>
            {onOrdina && (
              <button type="button" onClick={onOrdina} aria-label={t("Ordina il menu")} title={t("Ordina il menu")}
                className="-my-1 rounded-md p-1 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring">
                <ArrowDownUp className="size-3.5" />
              </button>
            )}
          </div>
        )}
        {(!tendina || aperti) && <SidebarGroupContent id={tendina ? idRecenti : undefined}>
          <SidebarMenu className="gap-0">
            {righe.map(({ k, Icona, nome, dettaglio }) => (
              <SidebarMenuItem key={k}>
                <SidebarMenuButton asChild className={VOCE_MENU_COMPATTA}>
                  <Link to={k} title={[dettaglio, nome].filter(Boolean).join(" · ") || undefined}
                    aria-current={menu.accesa === k ? "page" : undefined}
                    className={cn(VOCE_MENU, menu.accesa === k && VOCE_MENU_ATTIVA)}>
                    <Icona />
                    {nome ? <span dir="auto">{nome}</span> : <Skeleton className="h-3 w-28" />}
                  </Link>
                </SidebarMenuButton>
                {nome && <StellaPreferito nome={nome} preferito={menu.ePreferito(k)} onClick={() => menu.alterna(k)} />}
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroupContent>}
      </SidebarGroup>
    );
  };
  if (!menu.preferiti.length && !menu.recenti.length) return null;
  return <div className="pb-1">{gruppo(t("Preferiti"), menu.preferiti)}{gruppo(t("Aperti di recente"), menu.recenti, true)}</div>;
}
