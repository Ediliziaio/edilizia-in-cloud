/**
 * Menu dello studio: gli stessi pezzi, misure e colori di quello del gestionale (CompanyLayout).
 * Chi passa dallo studio all'azienda di un cliente non deve accorgersi di aver cambiato programma.
 */
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ChevronDown, ChevronsUpDown, LogOut, PanelLeft, PanelLeftClose, Search, Settings } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/AuthContext";
import { useAccountantCompanies, type AccountantFirmRow } from "@/hooks/accountant/useAccountantPortalData";
import { contieneParole } from "@/lib/commercialista/clientiStudio";
import { AREE_STUDIO, doveSonoStudio, VOCI_IN_ALTO, type VoceStudio } from "@/lib/commercialista/menuStudio";
import { cn } from "@/lib/utils";
import logo from "@/assets/edilizia-in-cloud-logo.webp";

export type ContiMenu = Record<NonNullable<VoceStudio["conta"]>, number>;
const iniziali = (nome?: string | null) => (nome ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "ST";

function Voce({ voce, attiva, conto }: { voce: VoceStudio; attiva: boolean; conto: number }) {
  const Icona = voce.icon;
  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild tooltip={conto ? `${voce.label}: ${conto}` : voce.label} className="relative h-7 text-[11.5px] [&>svg]:size-3.5">
        <Link to={voce.to} aria-current={attiva ? "page" : undefined} className={cn(
          "flex items-center gap-2.5 rounded-md border-l-2 border-l-transparent px-3 py-1.5 text-[11.5px] text-sidebar-foreground/75 transition-all duration-150 hover:bg-muted hover:text-sidebar-foreground",
          attiva && "border-l-sidebar-primary bg-sidebar-primary/10 font-semibold text-sidebar-primary")}>
          <Icona className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{voce.label}</span>
          {conto > 0 && <>
            <Badge variant="secondary" className="ml-auto h-[18px] min-w-[18px] justify-center px-1.5 text-[10px] font-bold group-data-[collapsible=icon]:hidden">{conto > 99 ? "99+" : conto}</Badge>
            <i aria-hidden="true" className="absolute right-0.5 top-0.5 hidden size-1.5 rounded-full bg-destructive group-data-[collapsible=icon]:block" />
          </>}
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/** Al posto del «cambia azienda»: il nome dello studio e il salto diretto a un cliente. */
function SceltaCliente({ firm, stretto }: { firm: AccountantFirmRow; stretto: boolean }) {
  const { data = [] } = useAccountantCompanies();
  const [aperto, setAperto] = useState(false), [cerca, setCerca] = useState("");
  const clienti = data.filter((a) => a.status === "active").sort((a, b) => (a.company?.name ?? "").localeCompare(b.company?.name ?? "", "it"));
  const visti = clienti.filter((a) => contieneParole(cerca, a.company?.name, a.company?.vat_number, a.company?.legal_city));
  return (
    <Popover open={aperto} onOpenChange={(v) => { setAperto(v); setCerca(""); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" aria-label="Vai a un cliente" title="Vai a un cliente" className={cn(
          "h-11 min-w-0 justify-start gap-2 rounded-xl border border-sidebar-border/70 bg-sidebar-background/70 px-2 text-sidebar-foreground shadow-sm transition-all hover:bg-sidebar-accent/70",
          stretto ? "w-10 justify-center px-0" : "w-full")}>
          <Avatar className="h-8 w-8 rounded-lg border border-sidebar-border bg-sidebar-background"><AvatarFallback className="rounded-lg bg-sidebar-primary/10 text-[11px] font-bold text-sidebar-primary">{iniziali(firm.name)}</AvatarFallback></Avatar>
          {!stretto && <>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-sm font-semibold leading-tight">{firm.name}</span>
              <span className="block truncate text-[11px] leading-tight text-sidebar-foreground/60">{clienti.length === 1 ? "1 cliente" : `${clienti.length} clienti`}</span>
            </span>
            <ChevronsUpDown className="h-3.5 w-3.5 shrink-0 text-sidebar-foreground/50" />
          </>}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side={stretto ? "right" : "bottom"} sideOffset={8} className="w-[20rem] max-w-[calc(100vw-1rem)] p-2">
        <p className="px-2 py-1.5 text-sm font-semibold">Vai a un cliente</p>
        <div className="relative mb-2">
          <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label="Cerca cliente" placeholder="Nome, P.IVA o città" value={cerca} onChange={(e) => setCerca(e.target.value)} className="h-9 pl-8 text-sm" />
        </div>
        <ul className="max-h-72 overflow-y-auto">
          {visti.length === 0 && <li className="p-3 text-sm text-muted-foreground">Nessun cliente trovato.</li>}
          {visti.map((a) => (
            <li key={a.company_id}><Link to={`/commercialista/clienti/${a.company_id}`} onClick={() => setAperto(false)} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-accent">
              <Avatar className="h-7 w-7 rounded-lg border"><AvatarFallback className="rounded-lg bg-primary/10 text-[10px] font-semibold text-primary">{iniziali(a.company?.name)}</AvatarFallback></Avatar>
              <span className="min-w-0"><span className="block truncate text-sm font-medium">{a.company?.name ?? "Azienda"}</span>{a.company?.legal_city && <span className="block truncate text-xs text-muted-foreground">{a.company.legal_city}</span>}</span>
            </Link></li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

export function StudioSidebar({ firm, conti, onEsci }: { firm: AccountantFirmRow; conti: ContiMenu; onEsci: () => void }) {
  const { user, profile } = useAuth();
  const vai = useNavigate();
  const { pathname } = useLocation();
  const { state, isMobile: pannello, toggleSidebar, setOpenMobile } = useSidebar();
  const stretto = state === "collapsed" && !pannello;
  const qui = doveSonoStudio(pathname);
  const [chiuse, setChiuse] = useState<ReadonlySet<string>>(new Set());
  const areaQui = qui?.area?.id;
  // L'area dove si arriva si riapre, anche se era stata richiusa.
  const [vista, setVista] = useState(pathname);
  if (vista !== pathname) {
    setVista(pathname);
    if (areaQui && chiuse.has(areaQui)) setChiuse(new Set([...chiuse].filter((id) => id !== areaQui)));
  }
  useEffect(() => { setOpenMobile(false); }, [pathname, setOpenMobile]);
  const nome = [profile?.first_name, profile?.last_name].filter(Boolean).join(" ") || user?.email || "Il mio account";
  const voci = (elenco: VoceStudio[]) => <SidebarMenu>{elenco.map((v) => <Voce key={v.to} voce={v} attiva={qui?.voce.to === v.to} conto={v.conta ? conti[v.conta] : 0} />)}</SidebarMenu>;

  return (
    <Sidebar className="border-r print:hidden" collapsible="icon">
      <div className={cn("overflow-hidden border-b border-sidebar-border bg-sidebar-accent/40", stretto ? "flex flex-col items-center gap-2.5 px-2 py-3" : "space-y-2 px-3 py-3")}>
        <Link to="/commercialista" aria-label="Edilizia in Cloud, cruscotto dello studio" className={cn("flex min-w-0 items-center rounded-lg transition-colors hover:bg-sidebar-accent/60", stretto ? "h-11 w-11 justify-center p-1.5" : "h-10 w-full justify-start px-1")}>
          {/* Da stretto si vede solo il simbolo, che sta a sinistra della scritta. */}
          <img src={logo} alt="" className={stretto ? "size-8 object-cover object-left" : "h-9 max-w-[190px] object-contain"} />
        </Link>
        <SceltaCliente firm={firm} stretto={stretto} />
      </div>
      <SidebarContent>
        <nav aria-label="Menu dello studio" className="flex flex-col gap-1 print:hidden">
          <SidebarGroup className="py-2"><SidebarGroupContent>{voci(VOCI_IN_ALTO)}</SidebarGroupContent></SidebarGroup>
          <div className="mx-4 mb-1 border-t border-sidebar-border/60" />
          {AREE_STUDIO.map((area) => {
            const Icona = area.icon, accesa = areaQui === area.id, aperta = !chiuse.has(area.id);
            if (stretto) return <SidebarGroup key={area.id} aria-label={area.label} className="py-1">{voci(area.voci)}</SidebarGroup>;
            return (
              <Collapsible key={area.id} open={aperta} onOpenChange={(v) => setChiuse((s) => { const n = new Set(s); if (v) n.delete(area.id); else n.add(area.id); return n; })}>
                <SidebarGroup className={cn("mx-1.5 w-auto rounded-lg py-0 transition-colors", accesa ? "bg-sidebar-accent/50" : "hover:bg-sidebar-accent/40")}>
                  <CollapsibleTrigger className={cn("group flex w-full items-center justify-between px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wide transition-all", accesa ? "text-sidebar-primary/80" : "text-sidebar-foreground/60 hover:text-sidebar-foreground/90")}>
                    <span className="flex min-w-0 items-center gap-2.5"><Icona aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0", accesa && "text-sidebar-primary")} /><span className="truncate">{area.label}</span></span>
                    <ChevronDown aria-hidden="true" className={cn("h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200 group-hover:opacity-100", aperta && "rotate-180")} />
                  </CollapsibleTrigger>
                  <CollapsibleContent><SidebarGroupContent>{voci(area.voci)}</SidebarGroupContent></CollapsibleContent>
                </SidebarGroup>
              </Collapsible>
            );
          })}
        </nav>
        <div className="mt-auto border-t border-sidebar-border">
          {stretto ? (
            <div className="flex flex-col items-center gap-2 p-2">
              {([["Espandi menu", PanelLeft, toggleSidebar], ["Esci", LogOut, onEsci]] as const).map(([testo, Icona, azione]) => (
                <Tooltip key={testo}><TooltipTrigger asChild><Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-foreground" aria-label={testo} onClick={azione}><Icona className="h-4 w-4" /></Button></TooltipTrigger><TooltipContent side="right">{testo}</TooltipContent></Tooltip>
              ))}
            </div>
          ) : (
            <div className="p-3"><div className="rounded-xl border border-sidebar-border bg-sidebar-accent/50 p-3">
              <div className="mb-3 flex items-center gap-3">
                <Avatar className="h-8 w-8 ring-2 ring-sidebar-border"><AvatarImage src={profile?.avatar_url ?? undefined} alt="" /><AvatarFallback className="bg-sidebar-primary/10 text-xs font-semibold text-sidebar-primary">{iniziali(nome)}</AvatarFallback></Avatar>
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{nome}</p><p className="truncate text-xs text-muted-foreground">Commercialista</p></div>
                <button type="button" onClick={toggleSidebar} aria-label={pannello ? "Chiudi menu" : "Comprimi menu a icone"} title={pannello ? "Chiudi menu" : "Comprimi a icone"} className="shrink-0 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground"><PanelLeftClose className="h-4 w-4" /></button>
              </div>
              {([["Impostazioni", Settings, () => vai("/commercialista/profilo")], ["Esci", LogOut, onEsci]] as const).map(([testo, Icona, azione]) => (
                <Button key={testo} variant="ghost" size="sm" onClick={azione} className="h-8 w-full justify-start gap-2.5 px-2.5 text-xs text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"><Icona className="h-3.5 w-3.5" />{testo}</Button>
              ))}
            </div></div>
          )}
        </div>
      </SidebarContent>
    </Sidebar>
  );
}

const IN_BASSO = [
  { to: "/commercialista", label: "Cruscotto" }, { to: "/commercialista/clienti", label: "Clienti" },
  { to: "/commercialista/scadenzario", label: "Scadenze" }, { to: "/commercialista/inbox", label: "Inbox" },
].map((v) => ({ ...v, icon: [...VOCI_IN_ALTO, ...AREE_STUDIO.flatMap((a) => a.voci)].find((x) => x.to === v.to)!.icon }));

/** Sul telefono: la stessa pillola in basso del gestionale. «Menu» apre tutte le voci. */
export function StudioBarraTelefono({ inbox }: { inbox: number }) {
  const { pathname } = useLocation();
  const { openMobile, setOpenMobile } = useSidebar();
  const qui = doveSonoStudio(pathname)?.voce.to;
  const classe = (attiva: boolean) => cn("flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] leading-none", attiva ? "font-semibold text-blue-600 dark:text-blue-300" : "font-medium text-muted-foreground");
  const tondo = (attiva: boolean) => cn("relative flex h-8 w-12 items-center justify-center rounded-2xl", attiva && "bg-blue-100/90 dark:bg-blue-950");
  return (
    <nav aria-label="Navigazione dello studio" className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 md:hidden print:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}>
      <div className="pointer-events-auto flex h-16 items-stretch rounded-[28px] border border-border/40 bg-background/80 shadow-lg shadow-black/10 backdrop-blur-xl">
        {IN_BASSO.map(({ to, label, icon: Icona }) => (
          <Link key={to} to={to} aria-current={qui === to ? "page" : undefined} className={classe(qui === to)}>
            <span className={tondo(qui === to)}><Icona aria-hidden="true" className="h-5 w-5" />{to.endsWith("inbox") && inbox > 0 && <span className="absolute -top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground">{inbox > 9 ? "9+" : inbox}</span>}</span>{label}
          </Link>
        ))}
        <button type="button" onClick={() => setOpenMobile(true)} aria-expanded={openMobile} aria-label="Apri il menu dello studio" className={classe(false)}><span className={tondo(false)}><PanelLeft aria-hidden="true" className="h-5 w-5" /></span>Menu</button>
      </div>
    </nav>
  );
}
