/** Area agenzia: barra laterale su computer, menu a scomparsa su telefono. Sopra il lavoro su tutti i clienti, sotto gli strumenti di uno. */
import { useState } from "react";
import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { ArrowLeft, BriefcaseBusiness, Building2, FileText, ListChecks, LogOut, Megaphone, Menu, Plug, Target, UsersRound } from "lucide-react";
import { QuickLoginReturnBanner } from "@/components/admin/QuickLoginReturnBanner";
import { GestisciCliente } from "@/components/agenzia/GestisciCliente";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { useAuth } from "@/contexts/AuthContext";
import { useAttivitaAgenzia } from "@/hooks/agenzia/useLavoroAgenzia";
import { giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";
import ediliziaLogo from "@/assets/edilizia-in-cloud-logo.webp";

const SEZIONI = [
  { a: "/agenzia", nome: "Clienti", icona: Building2 }, { a: "/agenzia/lead", nome: "Lead", icona: UsersRound }, { a: "/agenzia/campagne", nome: "Campagne", icona: Megaphone },
  { a: "/agenzia/commerciale", nome: "Commerciale", icona: BriefcaseBusiness },
  { a: "/agenzia/obiettivi", nome: "Obiettivi", icona: Target }, { a: "/agenzia/report", nome: "Report", icona: FileText }, { a: "/agenzia/attivita", nome: "Attività", icona: ListChecks },
  { a: "/agenzia/collegamenti", nome: "Collegamenti", icona: Plug },
] as const;
const VOCE = "flex min-h-10 w-full items-center gap-3 rounded-lg px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white/70 lg:min-h-9";
const SPENTA = "text-white/70 hover:bg-white/10 hover:text-white";

export default function AgenziaLayout() {
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const { data: attivita } = useAttivitaAgenzia();
  const oggi = giornoIso(new Date());
  const daFare = Array.isArray(attivita) ? attivita.filter((a) => a.scadenza && a.scadenza <= oggi).length : 0;

  const contenuto = (chiudi?: () => void) => <>
    <nav aria-label="Area agenzia" className="space-y-0.5 p-3">
      {SEZIONI.map(({ a, nome, icona: Icona }) => (
        <NavLink key={a} to={a} end={a === "/agenzia"} onClick={chiudi} className={({ isActive }) => cn(VOCE, isActive ? "bg-white text-[#07111f]" : SPENTA)}>
          <Icona aria-hidden="true" className="size-4 shrink-0" /><span className="flex-1">{nome}</span>
          {a === "/agenzia/attivita" && daFare > 0 && <span className="rounded-full bg-red-600 px-1.5 text-xs tabular-nums text-white">{daFare}<span className="sr-only"> da fare oggi o in ritardo</span></span>}
        </NavLink>
      ))}
    </nav>
    <GestisciCliente onAperto={chiudi} />
    <div className="mt-auto border-t border-white/10 p-3">
      <p className="truncate px-3 pb-1 text-xs text-white/60">{user?.email}</p>
      <Link to="/azienda" onClick={chiudi} className={cn(VOCE, SPENTA)}><ArrowLeft aria-hidden="true" className="size-4" /> Torna al gestionale</Link>
      <button type="button" className={cn(VOCE, SPENTA)} onClick={async () => { await signOut(); navigate("/login"); }}><LogOut aria-hidden="true" className="size-4" /> Esci</button>
    </div>
  </>;

  return (
    <div className="flex min-h-dvh bg-slate-50 dark:bg-background print:block print:bg-white">
      {/* Un avviso ancora aperto non deve finire sul report stampato. */}
      <style>{"@media print{[data-sonner-toaster]{display:none!important}}"}</style>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col self-start overflow-y-auto bg-[#07111f] lg:flex print:hidden">
        <Link to="/agenzia" className="block border-b border-white/10 px-5 py-4">
          <img src={ediliziaLogo} alt="Edilizia in Cloud" className="h-6 w-auto brightness-0 invert" />
          <span className="mt-2 block text-sm font-semibold text-white">Area agenzia</span>
        </Link>
        {contenuto()}
      </aside>
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-20 print:hidden">
          <header className="flex items-center gap-2 border-b bg-[#07111f] px-2 py-1.5 text-white lg:hidden">
            <Sheet open={menu} onOpenChange={setMenu}>
              <SheetTrigger asChild><Button size="icon" variant="ghost" aria-label="Apri il menu" className="size-11 text-white hover:bg-white/10 hover:text-white"><Menu aria-hidden="true" className="size-5" /></Button></SheetTrigger>
              <SheetContent side="left" className="flex w-72 flex-col gap-0 overflow-y-auto border-0 bg-[#07111f] p-0 text-white">
                <SheetTitle className="border-b border-white/10 px-5 py-4 text-sm text-white">Area agenzia</SheetTitle>
                <SheetDescription className="sr-only">Sezioni dell’area e strumenti dei clienti.</SheetDescription>
                {contenuto(() => setMenu(false))}
              </SheetContent>
            </Sheet>
            <Link to="/agenzia" className="flex min-w-0 items-center gap-2.5"><img src={ediliziaLogo} alt="Edilizia in Cloud" className="h-5 w-auto shrink-0 brightness-0 invert" /><span className="truncate text-sm font-semibold">Area agenzia</span></Link>
          </header>
          <QuickLoginReturnBanner />
        </div>
        <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 lg:px-8 lg:py-7 print:p-0"><Outlet /></main>
      </div>
    </div>
  );
}
