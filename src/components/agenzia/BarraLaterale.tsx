/** La barra dell'area agenzia: stessa barra del gestionale (logo, scelta in alto, gruppi che si aprono, profilo in fondo). Sopra il lavoro dell'agenzia, sotto il menu del cliente scelto. */
import { useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, ChevronDown, Loader2, LogOut, PanelLeft, PanelLeftClose, type LucideIcon } from "lucide-react";
import { SceltaCliente } from "@/components/agenzia/SceltaCliente";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SheetTitle } from "@/components/ui/sheet";
import { Sidebar, SidebarContent, SidebarGroup, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useClienteScelto } from "@/hooks/agenzia/useClienteScelto";
import { GRUPPI, PRIME, sezioneAttiva, type Sezione } from "@/lib/agenzia/sezioni";
import { STRUMENTI } from "@/lib/agenzia/strumenti";
import { cn } from "@/lib/utils";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";

/** Solo il simbolo del marchio, per la barra stretta e il telefono: il logo intero lì diventa illeggibile. */
export const Simbolo = () => <span aria-hidden="true" className="block h-8 w-[30px] shrink-0 overflow-hidden"><img src={ediliziaLogo} alt="" className="h-8 max-w-none" /></span>;

// Stesse misure del menu del gestionale (VOCE_MENU_COMPATTA in CompanyLayout). Nel pannello del telefono le voci sono alte quanto un dito.
const voceMenu = (attiva: boolean, pannello: boolean) => cn("border-l-2 border-l-transparent text-sidebar-foreground/80 hover:bg-muted hover:text-sidebar-foreground", pannello ? "h-10 text-sm [&>svg]:size-4" : "h-7 text-[11.5px] [&>svg]:size-3.5",
  attiva && "border-l-sidebar-primary bg-sidebar-primary/10 font-semibold text-sidebar-primary");

function Gruppo({ nome, icona: Icona, attivo, children }: { nome: string; icona?: LucideIcon; attivo?: boolean; children: ReactNode }) {
  const [aperto, setAperto] = useState(true);
  return (
    <SidebarGroup role="group" aria-label={nome} className={cn("mx-1.5 w-auto rounded-lg py-0.5", aperto && "bg-sidebar-accent/50")}>
      <button type="button" aria-expanded={aperto} onClick={() => setAperto(!aperto)} className={cn("flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring", attivo ? "text-sidebar-primary" : "text-sidebar-foreground/70 hover:text-sidebar-foreground")}>
        {Icona && <Icona aria-hidden="true" className="size-3.5 shrink-0" />}<span className="min-w-0 flex-1 truncate text-left">{nome}</span><ChevronDown aria-hidden="true" className={cn("size-3.5 shrink-0 transition-transform", aperto && "rotate-180")} />
      </button>
      {aperto && children}
    </SidebarGroup>
  );
}

export function BarraLaterale({ daFare, scelta, onScelta }: { daFare: number; scelta: boolean; onScelta: (a: boolean) => void }) {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const { state, isMobile: pannello, setOpenMobile, toggleSidebar } = useSidebar();
  const stretta = state === "collapsed" && !pannello;
  const { scelto, aziende, verso } = useClienteScelto();
  const { apri, inApertura } = useApriCliente();
  const chiudi = () => { if (pannello) setOpenMobile(false); };
  const esci = async () => { await signOut(); navigate("/login"); };
  const nome = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ");

  const sezione = ({ a, nome: n, icona: Icona }: Sezione) => {
    const attiva = sezioneAttiva(pathname, a), avviso = a === "/agenzia/attivita" && daFare > 0;
    return (
      <SidebarMenuItem key={a}><SidebarMenuButton asChild tooltip={n} className={voceMenu(attiva, pannello)}>
        <Link to={verso(a)} onClick={chiudi} aria-current={attiva ? "page" : undefined}><Icona aria-hidden="true" className={cn(avviso && stretta && "text-destructive")} /><span className="flex-1">{n}</span>
          {avviso && !stretta && <span className="rounded-full bg-destructive px-1.5 text-[10px] font-bold leading-4 tabular-nums text-destructive-foreground">{daFare}<span className="sr-only"> da fare oggi o in ritardo</span></span>}</Link>
      </SidebarMenuButton></SidebarMenuItem>
    );
  };
  const strumenti = (voci: (typeof STRUMENTI)[number]["voci"]) => <SidebarMenu>{voci.map(({ nome: n, pagina, icona: Icona }) => (
    <SidebarMenuItem key={n}><SidebarMenuButton tooltip={n} className={voceMenu(false, pannello)} disabled={inApertura !== null} onClick={() => { if (scelto) void apri(scelto.id, pagina).then(chiudi); }}><Icona aria-hidden="true" /><span>{n}</span></SidebarMenuButton></SidebarMenuItem>
  ))}</SidebarMenu>;

  return (
    <div className="print:hidden">
      <Sidebar className="border-r" collapsible="icon">
        {pannello && <SheetTitle className="sr-only">Menu dell’area agenzia</SheetTitle>}
        <div className={cn("shrink-0 border-b border-sidebar-border bg-sidebar-accent/40", stretta ? "flex flex-col items-center gap-2.5 px-1 py-3" : "space-y-2 p-3")}>
          <Link to="/agenzia" onClick={chiudi} aria-label="Edilizia in Cloud, area agenzia" className={cn("flex items-center rounded-lg hover:bg-sidebar-accent/60", stretta ? "size-10 justify-center" : "h-10 px-1")}>
            {stretta ? <Simbolo /> : <img src={ediliziaLogo} alt="" className="h-9 max-w-[190px] object-contain" />}
          </Link>
          <SceltaCliente stretta={stretta} aperta={scelta} onAperta={onScelta} onScelto={chiudi} />
        </div>
        <SidebarContent className="gap-1 pt-2">
          <nav aria-label="Area agenzia" className="space-y-1">
            <SidebarGroup className="py-0"><SidebarMenu>{PRIME.map(sezione)}</SidebarMenu></SidebarGroup>
            <div className="mx-4 border-t border-sidebar-border/60" />
            {GRUPPI.map((g) => stretta ? <SidebarGroup key={g.nome} className="py-0"><SidebarMenu>{g.voci.map(sezione)}</SidebarMenu></SidebarGroup>
              : <Gruppo key={g.nome} nome={g.nome} icona={g.icona} attivo={g.voci.some((v) => sezioneAttiva(pathname, v.a))}><SidebarMenu>{g.voci.map(sezione)}</SidebarMenu></Gruppo>)}
          </nav>
          {aziende.length > 0 && <section aria-label="Menu del cliente" className="space-y-1 pb-2">
            <div className="mx-4 border-t border-sidebar-border/60" />
            {scelto ? <>
              {!stretta && <p className="flex items-center gap-2 px-4 pt-1.5 text-xs text-sidebar-foreground/70"><span className="min-w-0 truncate">Dentro <b className="font-semibold text-sidebar-foreground">{scelto.nome}</b></span>{inApertura && <Loader2 role="status" aria-label={`Apro ${scelto.nome}`} className="size-3.5 shrink-0 animate-spin" />}</p>}
              {STRUMENTI.map((g) => stretta ? <SidebarGroup key={g.gruppo} className="py-0">{strumenti(g.voci)}</SidebarGroup> : <Gruppo key={g.gruppo} nome={g.gruppo}>{strumenti(g.voci)}</Gruppo>)}
            </> : !stretta && <div className="px-4 pt-1.5 text-xs text-sidebar-foreground/70"><p>Scegli un cliente per aprire contatti, opportunità, campagne ed email nella sua azienda.</p>
              <button type="button" className="mt-1 min-h-8 font-semibold text-sidebar-primary underline-offset-2 hover:underline" onClick={() => onScelta(true)}>Scegli il cliente</button></div>}
          </section>}
        </SidebarContent>
        <div className={cn("shrink-0 border-t border-sidebar-border", stretta ? "flex flex-col items-center gap-1 p-2" : "p-3")}>
          {stretta ? <>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Espandi menu" title="Espandi menu" onClick={toggleSidebar}><PanelLeft aria-hidden="true" className="size-4" /></Button>
            <Button asChild variant="ghost" size="icon" className="size-8 text-muted-foreground"><Link to="/azienda" aria-label="Torna al gestionale" title="Torna al gestionale"><ArrowLeft aria-hidden="true" className="size-4" /></Link></Button>
            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" aria-label="Esci" title="Esci" onClick={() => void esci()}><LogOut aria-hidden="true" className="size-4" /></Button>
          </> : <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/50 p-2.5">
            <div className="mb-1.5 flex items-center gap-2.5">
              <Avatar className="size-8 ring-2 ring-sidebar-border"><AvatarImage src={profile?.avatar_url ?? undefined} alt="" /><AvatarFallback className="bg-sidebar-primary/10 text-xs font-semibold text-sidebar-primary">{(nome || user?.email || "?").split(" ").map((p) => p[0]).join("").slice(0, 2).toUpperCase()}</AvatarFallback></Avatar>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{nome || user?.email}</p><p className="text-xs text-muted-foreground">Area agenzia</p></div>
              <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground" aria-label={pannello ? "Chiudi menu" : "Comprimi menu a icone"} title={pannello ? "Chiudi menu" : "Comprimi a icone"} onClick={toggleSidebar}><PanelLeftClose aria-hidden="true" className="size-4" /></Button>
            </div>
            <Button asChild variant="ghost" size="sm" className="h-8 w-full justify-start gap-2.5 px-2 text-xs text-muted-foreground"><Link to="/azienda" onClick={chiudi}><ArrowLeft aria-hidden="true" className="size-3.5" /> Torna al gestionale</Link></Button>
            <Button variant="ghost" size="sm" className="h-8 w-full justify-start gap-2.5 px-2 text-xs text-muted-foreground" onClick={() => void esci()}><LogOut aria-hidden="true" className="size-3.5" /> Esci</Button>
          </div>}
        </div>
      </Sidebar>
    </div>
  );
}
