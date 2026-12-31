/** Area agenzia, sulla struttura del gestionale: barra con logo e scelta del cliente in alto, testata col percorso, pagina a tutta larghezza; su telefono la barra in basso. */
import { BarreTabelle } from "@/components/common/BarreTabelle";
import { useTemaPortale } from "@/components/layouts/useTemaPortale";
import { useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { ChevronRight, LayoutGrid, Megaphone } from "lucide-react";
import { QuickLoginReturnBanner } from "@/components/admin/QuickLoginReturnBanner";
import { BarraLaterale, Simbolo } from "@/components/agenzia/BarraLaterale";
import { CreaMenu } from "@/components/agenzia/CreaMenu";
import { SceltaCliente } from "@/components/agenzia/SceltaCliente";
import { LARGHEZZA_MENU } from "@/components/layouts/stileMenu";
import { SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar";
import { useAuth } from "@/contexts/AuthContext";
import { useAttivitaAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { useClienteScelto } from "@/hooks/agenzia/useClienteScelto";
import { GRUPPI, PRIME, sezioneAttiva } from "@/lib/agenzia/sezioni";
import { giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const TUTTE = [...PRIME, ...GRUPPI.flatMap((g) => g.voci)];
const IN_BASSO = ["/agenzia", "/agenzia/lead", "/agenzia/campagne", "/agenzia/commerciale"].map((a) => TUTTE.find((s) => s.a === a)!);

function BarraInBasso() {
  const { pathname } = useLocation();
  const { verso } = useClienteScelto();
  const { openMobile, setOpenMobile } = useSidebar();
  const voce = "flex min-w-0 flex-1 flex-col items-center justify-center gap-1 text-[10px] leading-none";
  return (
    <nav aria-label="Sezioni principali" className="studio-mobile pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[calc(env(safe-area-inset-bottom)+12px)] md:hidden print:hidden">
      <div className="pointer-events-auto flex h-16 rounded-[28px] border border-border/40 bg-background/85 shadow-lg shadow-black/10 backdrop-blur-xl">
        {IN_BASSO.map(({ a, nome, icona: Icona }) => { const attiva = sezioneAttiva(pathname, a); return (
          <Link key={a} to={verso(a)} aria-current={attiva ? "page" : undefined} className={cn(voce, attiva ? "font-semibold text-[var(--testo-titolo)]" : "font-medium text-muted-foreground")}>
            <span className={cn("grid h-8 w-12 place-items-center rounded-2xl transition-colors", attiva && "bg-[var(--scelta-fondo)] text-[var(--scelta-testo)]")}><Icona aria-hidden="true" className="size-5" /></span>{nome}</Link>); })}
        <button type="button" aria-expanded={openMobile} aria-label="Apri il menu dell’agenzia" className={cn(voce, "font-medium text-muted-foreground")} onClick={() => setOpenMobile(true)}><span className="grid h-8 w-12 place-items-center"><LayoutGrid aria-hidden="true" className="size-5" /></span>Menu</button>
      </div>
    </nav>
  );
}

function Guscio() {
  const { pathname } = useLocation();
  const { isMobile: pannello } = useSidebar();
  const { scelto, verso } = useClienteScelto();
  const [scelta, setScelta] = useState(false), [sceltaSopra, setSceltaSopra] = useState(false);
  const { data: attivita } = useAttivitaAgenzia();
  const oggi = giornoIso(new Date());
  const daFare = Array.isArray(attivita) ? attivita.filter((a) => a.scadenza && a.scadenza <= oggi && (!scelto || a.company_id === scelto.id)).length : 0;
  const sezione = TUTTE.find((s) => sezioneAttiva(pathname, s.a));
  return (
    <div className="flex min-h-dvh w-full print:block">
      {/* Un avviso ancora aperto non deve finire sul report stampato. */}
      <style>{"@media print{[data-sonner-toaster]{display:none!important}}"}</style>
      <BarraLaterale daFare={daFare} scelta={scelta} onScelta={setScelta} />
      <div className="flex min-w-0 flex-1 flex-col">
        <a href="#main-content" onClick={(e) => { e.preventDefault(); document.getElementById("main-content")?.focus(); }} className="sr-only focus:not-sr-only focus:absolute focus:z-50 focus:m-2 focus:rounded focus:border focus:bg-background focus:px-4 focus:py-2 focus:text-sm">Vai al contenuto</a>
        <div className="sticky top-0 z-20 print:hidden">
          <QuickLoginReturnBanner />
          <header data-app-header className="flex h-14 items-center gap-2 border-b bg-background px-2 md:px-3">
            <SidebarTrigger className="hidden md:flex" />
            {pannello ? <>
              <Link to={verso("/agenzia")} aria-label="Area agenzia" className="shrink-0 md:hidden"><Simbolo /></Link>
              <SceltaCliente aperta={sceltaSopra} onAperta={setSceltaSopra} className="w-auto flex-1 sm:max-w-72" />
            </> : <nav aria-label="Percorso della pagina" className="flex min-w-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <Megaphone aria-hidden="true" className="size-3.5 shrink-0" /><Link to="/agenzia" className="shrink-0 hover:text-foreground">Area agenzia</Link>
              {scelto && <><ChevronRight aria-hidden="true" className="size-3 shrink-0" /><Link to={verso("/agenzia")} className="truncate hover:text-foreground">{scelto.nome}</Link></>}
              {sezione && <><ChevronRight aria-hidden="true" className="size-3 shrink-0" /><span aria-current="page" className="truncate text-foreground">{sezione.nome}</span></>}
            </nav>}
            <div className="ml-auto flex shrink-0 items-center gap-2"><CreaMenu /></div>
          </header>
        </div>
        <main id="main-content" aria-label="Contenuto principale" tabIndex={-1} className="min-w-0 flex-1 bg-muted/30 p-3 pb-[calc(6.5rem+env(safe-area-inset-bottom))] focus:outline-none md:p-4 xl:p-6 print:bg-white print:p-0"><Outlet /><BarreTabelle /></main>
      </div>
      <BarraInBasso />
    </div>
  );
}

export default function AgenziaLayout() {
  useTemaPortale("eic-agenzia");
  const { user } = useAuth();
  return <SidebarProvider pannelloSotto={1280} aScomparsa chi={user?.id} style={LARGHEZZA_MENU}><Guscio /></SidebarProvider>;
}
