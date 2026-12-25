/**
 * I pezzi del menu laterale delle aree fuori dall'azienda (superadmin, studio, agenzia): stesso disegno del gestionale e
 * stesse righe da stretto e da largo, così il menu a scomparsa si apre senza spostare niente (styles/menu-a-scomparsa.css).
 */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, PanelLeftClose, type LucideIcon } from "lucide-react";
// Colori e misure delle voci: studio e agenzia non hanno la classe `eic-azienda` sul <body>, qui la porta il menu.
import "@/styles/area-azienda.css";
import "@/styles/cornice-azienda.css";
import "@/styles/area-azienda-scuro.css";
import { VOCE_MENU, VOCE_MENU_ATTIVA, VOCE_MENU_COMPATTA, VOCE_MENU_CONTEGGIO } from "@/components/layouts/stileMenu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarSpillo, useSidebar } from "@/components/ui/sidebar";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";

/** Attorno al menu di studio e agenzia: le pagine tengono i loro colori, il menu ha quelli del gestionale. */
export function CorniceMenu({ children }: { children: ReactNode }) {
  return <div className="eic-azienda flex min-h-0 flex-1 flex-col">{children}</div>;
}

/** In cima: il logo, lo spillo e sotto la scelta del cliente. */
export function TestataMenu({ a, nome, onClick, children }: { a: string; nome: string; onClick?: () => void; children?: ReactNode }) {
  return (
    <div className="relative shrink-0 space-y-2 overflow-hidden border-b border-sidebar-border bg-sidebar-accent/40 px-3 py-3">
      <Link to={a} onClick={onClick} aria-label={nome} className="flex h-10 w-full min-w-0 items-center rounded-lg px-1 transition-colors hover:bg-sidebar-accent/60">
        <img src={ediliziaLogo} alt="" className="menu-logo h-9 max-w-[180px] object-contain dark:rounded-md dark:bg-white dark:px-1.5 dark:py-1" />
      </Link>
      <SidebarSpillo className="absolute right-2 top-[0.625rem]" />
      {children}
    </div>
  );
}

/** Una voce: una pagina (`a`) o un'azione (`onClick`). Nel pannello di tablet e telefono è alta quanto un dito. */
export function VoceMenu({ a, nome, icona: Icona, attiva = false, conteggio = 0, urgente, dettaglio, disabled, onClick }: {
  a?: string; nome: string; icona: LucideIcon; attiva?: boolean; conteggio?: number;
  /** Conteggio rosso: qualcosa è in ritardo. */
  urgente?: boolean;
  /** Che cosa si sta contando, per chi usa un lettore di schermo. */
  dettaglio?: string; disabled?: boolean; onClick?: () => void;
}) {
  const { isMobile: pannello } = useSidebar();
  const classe = cn(VOCE_MENU, attiva && VOCE_MENU_ATTIVA);
  const misura = cn(VOCE_MENU_COMPATTA, pannello && "h-10 text-sm");
  const dentro = <>
    <Icona aria-hidden="true" /><span>{nome}</span>
    {conteggio > 0 && <span className={cn("ml-auto inline-flex items-center", VOCE_MENU_CONTEGGIO, urgente ? "bg-destructive text-destructive-foreground" : "bg-orange-500 text-white")}>
      {conteggio > 99 ? "99+" : conteggio}{dettaglio && <span className="sr-only"> {dettaglio}</span>}
    </span>}
  </>;
  return (
    <SidebarMenuItem>
      {a !== undefined
        ? <SidebarMenuButton asChild className={misura}><Link to={a} onClick={onClick} aria-current={attiva ? "page" : undefined} className={classe}>{dentro}</Link></SidebarMenuButton>
        : <SidebarMenuButton className={cn(classe, misura)} disabled={disabled} onClick={onClick}>{dentro}</SidebarMenuButton>}
    </SidebarMenuItem>
  );
}

/** Un gruppo che si apre: icona, nome e freccia, col fondo tinto quando è aperto. Lo stesso disegno dell'area azienda. */
export function GruppoMenu({ nome, icona: Icona, badge, aperto, accesa, onToggle, children }: {
  nome: string;
  icona: LucideIcon;
  badge?: number;
  aperto: boolean;
  /** Dentro c'è la pagina aperta. */
  accesa: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  return (
    <SidebarGroup role="group" aria-label={nome} className={cn("mx-1.5 w-auto rounded-lg px-1.5 py-0 transition-colors duration-200", aperto ? "bg-sidebar-accent/70 pb-1" : "hover:bg-sidebar-accent/40")}>
      <button type="button" onClick={onToggle} aria-expanded={aperto} data-accesa={aperto || accesa ? "" : undefined} data-qui={accesa && !aperto ? "" : undefined}
        className="menu-area-titolo group flex w-full items-center justify-between rounded-lg px-3 py-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring">
        <span className="flex min-w-0 items-center gap-3">
          <Icona className="h-4 w-4 shrink-0" />
          <span className="truncate">{nome}</span>
        </span>
        <span className="flex shrink-0 items-center gap-1.5">
          {!!badge && badge > 0 && <span className={cn("inline-flex items-center bg-orange-500 text-white", VOCE_MENU_CONTEGGIO)}>{badge > 99 ? "99+" : badge}</span>}
          <ChevronDown className={cn("h-4 w-4 shrink-0 opacity-60 transition-transform duration-200 group-hover:opacity-100", aperto && "rotate-180")} />
        </span>
      </button>
      {aperto && <SidebarGroupContent><SidebarMenu>{children}</SidebarMenu></SidebarGroupContent>}
    </SidebarGroup>
  );
}

export interface AzioneProfilo { nome: string; icona: LucideIcon; a?: string; onClick?: () => void }

/** In fondo al menu: chi sei e le uscite, nello stesso riquadro dell'area azienda. */
export function RiquadroProfilo({ nome, ruolo, iniziali, foto, azioni }: { nome: string; ruolo: string; iniziali: string; foto?: string | null; azioni: AzioneProfilo[] }) {
  const t = useT();
  const { toggleSidebar, isMobile: aPannello } = useSidebar();
  const bottone = "h-8 w-full justify-start gap-3 px-3 text-[13px] font-normal text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-foreground";
  return (
    <div className="mt-auto shrink-0 border-t border-sidebar-border px-1.5 py-3">
      <div className="menu-profilo rounded-xl border border-sidebar-border bg-sidebar-accent/50 px-[5px] py-2">
        <div className="mb-2 flex items-center gap-3 px-1">
          <Avatar className="h-8 w-8 ring-2 ring-sidebar-border">
            <AvatarImage src={foto ?? undefined} alt="" />
            <AvatarFallback className="bg-sidebar-primary/10 text-xs font-semibold text-sidebar-primary">{iniziali}</AvatarFallback>
          </Avatar>
          <div className="menu-sfuma min-w-0 flex-1">
            <p dir="auto" className="truncate text-sm font-medium">{nome}</p>
            <p className="truncate text-xs text-muted-foreground">{ruolo}</p>
          </div>
          {aPannello && (
            <button type="button" onClick={toggleSidebar} aria-label={t("Chiudi menu")} title={t("Chiudi menu")}
              className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground">
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>
        <div className="flex flex-col gap-0.5">
          {azioni.map(({ nome: testo, icona: Icona, a, onClick }) => a
            ? <Button key={testo} asChild variant="ghost" size="sm" className={bottone}><Link to={a} onClick={onClick}><Icona className="h-4 w-4" /><span className="menu-sfuma">{testo}</span></Link></Button>
            : <Button key={testo} variant="ghost" size="sm" className={bottone} onClick={onClick}><Icona className="h-4 w-4" /><span className="menu-sfuma">{testo}</span></Button>)}
        </div>
      </div>
    </div>
  );
}
