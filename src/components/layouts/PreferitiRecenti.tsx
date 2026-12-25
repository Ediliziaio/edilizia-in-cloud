/** «Preferiti» e «Aperti di recente» nel menu laterale dell'azienda. Senza niente da mostrare non occupa spazio. */
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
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

export function PreferitiRecenti({ menu }: { menu: MenuPersonale }) {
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
        <p aria-hidden className="menu-sfuma px-3 pb-0.5 pt-1 text-[11px] font-semibold text-muted-foreground">{titolo}</p>
        <SidebarGroupContent>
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
        </SidebarGroupContent>
      </SidebarGroup>
    );
  };
  if (!menu.preferiti.length && !menu.recenti.length) return null;
  return <div className="pb-1">{gruppo(t("Preferiti"), menu.preferiti)}{gruppo(t("Aperti di recente"), menu.recenti)}</div>;
}
