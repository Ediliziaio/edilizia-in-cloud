/** «Preferiti» e «Aperti di recente» nel menu laterale dell'azienda. Senza niente da mostrare non occupa spazio. */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { Skeleton } from "@/components/ui/skeleton";
import { VOCE_MENU, VOCE_MENU_ATTIVA, VOCE_MENU_COMPATTA } from "@/components/layouts/stileMenu";
import { ICONA_SCHEDA, NOME_TIPO_SCHEDA, useNomiSchede, type MenuPersonale } from "@/hooks/useMenuPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { schedaDaIndirizzo } from "@/lib/menu/menuPersonale";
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

function Elenchi({ menu, onScelta }: { menu: MenuPersonale; onScelta?: () => void }) {
  const t = useT();
  const nomeDi = useNomiSchede([...menu.preferiti, ...menu.recenti]);
  const gruppo = (titolo: string, voci: string[]) => {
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
        <p aria-hidden className="px-3 pb-0.5 pt-1 text-[11px] font-semibold text-muted-foreground">{titolo}</p>
        <SidebarGroupContent>
          <SidebarMenu className="gap-0">
            {righe.map(({ k, Icona, nome, dettaglio }) => (
              <SidebarMenuItem key={k}>
                <SidebarMenuButton asChild className={VOCE_MENU_COMPATTA}>
                  <Link to={k} onClick={onScelta} title={[dettaglio, nome].filter(Boolean).join(" · ") || undefined}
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
        </SidebarGroupContent>
      </SidebarGroup>
    );
  };
  return <>{gruppo(t("Preferiti"), menu.preferiti)}{gruppo(t("Aperti di recente"), menu.recenti)}</>;
}

export function PreferitiRecenti({ menu, soloIcone }: { menu: MenuPersonale; soloIcone: boolean }) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  if (!menu.preferiti.length && !menu.recenti.length) return null;
  if (!soloIcone) return <div className="pb-1"><Elenchi menu={menu} /></div>;
  // Menu a icone: un pulsante solo, che apre gli stessi elenchi di fianco.
  return (
    <SidebarGroup className="py-0">
      <SidebarMenu>
        <SidebarMenuItem>
          <Popover open={aperto} onOpenChange={setAperto}>
            <PopoverTrigger asChild>
              <SidebarMenuButton aria-label={t("Preferiti e recenti")} title={t("Preferiti e recenti")}
                className={cn("flex items-center justify-center", menu.accesa ? "bg-sidebar-primary/10 text-sidebar-primary" : "text-sidebar-foreground/60 hover:text-sidebar-foreground/90")}>
                <Star className="h-4 w-4" />
              </SidebarMenuButton>
            </PopoverTrigger>
            <PopoverContent side="right" align="start" sideOffset={8} aria-label={t("Preferiti e recenti")}
              onOpenAutoFocus={(e) => {
                // Di suo il fuoco salta i collegamenti e finisce sulla prima stella: Invio toglierebbe un preferito.
                e.preventDefault();
                (e.currentTarget as HTMLElement).querySelector("a")?.focus();
              }}
              className="w-64 rounded-xl border border-sidebar-border bg-sidebar p-0 py-1 shadow-lg">
              <Elenchi menu={menu} onScelta={() => setAperto(false)} />
            </PopoverContent>
          </Popover>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroup>
  );
}
