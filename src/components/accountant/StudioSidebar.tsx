/**
 * Menu dello studio: gli stessi pezzi, misure e colori di quello del gestionale (CompanyLayout).
 * Chi passa dallo studio all'azienda di un cliente non deve accorgersi di aver cambiato programma.
 */
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChevronsUpDown, LogOut, PanelLeft, Search, Settings, X } from "lucide-react";
import { CorniceMenu, GruppoMenu, RiquadroProfilo, TestataMenu, VoceMenu } from "@/components/layouts/MenuArea";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { SheetDescription } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu, useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useAccountantCompanies, type AccountantFirmRow } from "@/hooks/accountant/useAccountantPortalData";
import { contieneParole } from "@/lib/commercialista/clientiStudio";
import { AREE_STUDIO, doveSonoStudio, VOCI_IN_ALTO, type VoceStudio } from "@/lib/commercialista/menuStudio";
import { cn } from "@/lib/utils";

export type ContiMenu = Record<NonNullable<VoceStudio["conta"]>, number>;
const iniziali = (nome?: string | null) => (nome ?? "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("") || "ST";

/** Al posto del «cambia azienda»: il nome dello studio e il salto diretto a un cliente. */
function SceltaCliente({ firm }: { firm: AccountantFirmRow }) {
  const { data = [] } = useAccountantCompanies();
  const [aperto, setAperto] = useState(false), [cerca, setCerca] = useState("");
  const clienti = data.filter((a) => a.status === "active").sort((a, b) => (a.company?.name ?? "").localeCompare(b.company?.name ?? "", "it"));
  const visti = clienti.filter((a) => contieneParole(cerca, a.company?.name, a.company?.vat_number, a.company?.legal_city));
  return (
    <Popover open={aperto} onOpenChange={(v) => { setAperto(v); setCerca(""); }}>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" aria-label="Vai a un cliente" title="Vai a un cliente" className="h-11 w-full min-w-0 justify-start gap-2 rounded-xl border border-sidebar-border/70 bg-sidebar-background/70 overflow-hidden px-[3px] text-sidebar-foreground shadow-sm transition-colors hover:bg-sidebar-accent/70">
          <Avatar className="h-8 w-8 shrink-0 rounded-lg border border-sidebar-border bg-sidebar-background"><AvatarFallback className="rounded-lg bg-sidebar-primary/10 text-[11px] font-bold text-sidebar-primary">{iniziali(firm.name)}</AvatarFallback></Avatar>
          <span className="menu-sfuma min-w-0 flex-1 text-left">
            <span className="block truncate text-sm font-semibold leading-tight">{firm.name}</span>
            <span className="block truncate text-[11px] leading-tight text-sidebar-foreground/60">{clienti.length === 1 ? "1 cliente" : `${clienti.length} clienti`}</span>
          </span>
          <ChevronsUpDown className="menu-sfuma h-3.5 w-3.5 shrink-0 text-sidebar-foreground/50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" side="bottom" sideOffset={8} className="w-[20rem] max-w-[calc(100vw-1rem)] p-2">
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
  const { pathname } = useLocation();
  const { isMobile, setOpenMobile } = useSidebar();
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
  const voci = (elenco: VoceStudio[]) => elenco.map((v) => <VoceMenu key={v.to} a={v.to} nome={v.label} icona={v.icon} attiva={qui?.voce.to === v.to} conteggio={v.conta ? conti[v.conta] : 0} />);
  const apriChiudi = (id: string) => setChiuse((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  return (
    <Sidebar className="border-r print:hidden" pagina={pathname}>
      <CorniceMenu>
        <TestataMenu a="/commercialista" nome="Edilizia in Cloud, cruscotto dello studio" onClick={() => setOpenMobile(false)}>
          {isMobile && <>
            <SheetDescription className="sr-only">Scegli un cliente o apri una sezione dello studio.</SheetDescription>
            <Button type="button" aria-label="Chiudi il menu dello studio" variant="ghost" size="icon"
              className="absolute right-2 top-1 size-11" onClick={() => setOpenMobile(false)}>
              <X aria-hidden="true" className="size-5" />
            </Button>
          </>}
          <SceltaCliente firm={firm} />
        </TestataMenu>
        <SidebarContent>
          <nav aria-label="Menu dello studio" className="print:hidden flex shrink-0 flex-col gap-1">
            <SidebarGroup className="px-3 py-2"><SidebarGroupContent><SidebarMenu>{voci(VOCI_IN_ALTO)}</SidebarMenu></SidebarGroupContent></SidebarGroup>
            <div className="mx-4 mb-1 border-t border-sidebar-border/60" />
            {AREE_STUDIO.map((area) => (
              <GruppoMenu key={area.id} nome={area.label} icona={area.icon} aperto={!chiuse.has(area.id)} accesa={areaQui === area.id} onToggle={() => apriChiudi(area.id)}>{voci(area.voci)}</GruppoMenu>
            ))}
          </nav>
          <RiquadroProfilo nome={nome} ruolo="Commercialista" iniziali={iniziali(nome)} foto={profile?.avatar_url}
            azioni={[{ nome: "Impostazioni", icona: Settings, a: "/commercialista/profilo" }, { nome: "Esci", icona: LogOut, onClick: onEsci }]} />
        </SidebarContent>
      </CorniceMenu>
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
  const classe = (attiva: boolean) => cn("flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] leading-none", attiva ? "font-semibold text-[var(--testo-titolo)]" : "font-medium text-muted-foreground");
  const tondo = (attiva: boolean) => cn("relative flex h-8 w-12 items-center justify-center rounded-2xl transition-colors", attiva && "bg-[var(--scelta-fondo)] text-[var(--scelta-testo)]");
  return (
    <nav aria-label="Navigazione dello studio" className="studio-mobile pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 md:hidden print:hidden" style={{ paddingBottom: "calc(env(safe-area-inset-bottom) + 12px)" }}>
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
