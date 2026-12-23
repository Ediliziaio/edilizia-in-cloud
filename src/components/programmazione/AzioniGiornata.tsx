import { useState,useLayoutEffect,useRef } from "react";
import {
  Building2,
  Users,
  Mic,
  Send,
  PenLine,
  Copy,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
} from "lucide-react";
import {
  spostaGiorno,
  type Giornata,
  type PersonaGiorno,
} from "@/lib/programmazione/giornata";
import { Button } from "@/components/ui/button";

export function AzioniGiornata(p: {
  g: Giornata;
  oggi: string;
  persone: PersonaGiorno[];
  problemi: number;
  modifica: boolean;
  pronta: boolean;
  selezione: boolean;
  vista: string;
  cambiaData: (d: string) => void;
  apri: (v: "lavagna" | "persone" | "scrivi" | "detta") => void;
  importa: () => void;
  settimana: () => void;
  sposta?:()=>void;
  ripeti: () => void;
  pubblica: () => void;
}) {
  const barra=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const nodo=barra.current,area=nodo?.parentElement;
    if(!nodo||!area||typeof ResizeObserver==="undefined")return;
    const misura=()=>area.style.setProperty("--altezza-azioni",nodo.offsetHeight+8+"px");
    misura();
    const observer=new ResizeObserver(misura);
    observer.observe(nodo);
    return ()=>{observer.disconnect();area.style.removeProperty("--altezza-azioni")};
  },[]);
  const [copie,mostraCopie]=useState(false);
  const { giorno, interventi } = p.g;
  const disponibili = p.persone.filter(
    (x) => !x.assenza && x.ruolo !== "altro",
  );
  const assegnati = new Set(interventi.flatMap((i) => i.persone));
  const mezzi = new Set(interventi.flatMap((i) => i.mezzi)).size;
  const domani = spostaGiorno(p.oggi, 1);
  const data = new Date(giorno + "T12:00:00Z").toLocaleDateString("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
  const azioni = [
    {
      titolo: "Cantieri",
      Icona: Building2,
      esegui: () => p.apri("lavagna"),
      attivo: p.vista === "lavagna",
    },
    {
      titolo: "Operai",
      Icona: Users,
      esegui: () => p.apri("persone"),
      attivo: p.vista === "persone",
    },
    { titolo: "Detta", Icona: Mic, esegui: () => p.apri("detta") },
    { titolo: "Pubblica", Icona: Send, esegui: p.pubblica },
  ];
  return (
    <section
      ref={barra} aria-label="Organizza la giornata"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border bg-white px-3 py-1 text-slate-950 lg:sticky lg:top-0 lg:z-20"
    >
      <div className="flex w-full flex-wrap items-center justify-between gap-1 sm:border-b sm:pb-1">
        <div className="flex items-center gap-1 max-sm:w-full max-sm:justify-between">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Data precedente"
            className="h-9 w-9 shrink-0"
            onClick={() => p.cambiaData(spostaGiorno(giorno, -1))}
          >
            <ChevronLeft />
          </Button>
          <h2 className="text-center text-sm font-semibold leading-tight sm:text-lg">
            {giorno === domani ? "Domani, " : giorno === p.oggi ? "Oggi, " : ""}
            {data}
          </h2>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Data successiva"
            className="h-9 w-9 shrink-0"
            onClick={() => p.cambiaData(spostaGiorno(giorno, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        {p.modifica && (
          <div className="hidden gap-1 sm:flex">
            <Button
              className="h-8 gap-1.5 px-2.5"
              variant="ghost"
              onClick={() => p.apri("scrivi")}
            >
              <PenLine size={16} />
              Scrivi
            </Button>
            <Button
              className="h-8 gap-1.5 px-2.5"
              variant="ghost"
              onClick={() => p.apri("detta")}
            >
              <Mic size={16} />
              Detta
            </Button>
            <Button
              className="h-8 gap-1.5 px-2.5"
              variant="ghost"
              onClick={() => p.apri("lavagna")}
            >
              <LayoutGrid size={16} />
              Organizza
            </Button>
          </div>
        )}
        {p.modifica && (
          <Button
            className="hidden h-9 gap-2 sm:flex"
            onClick={p.pubblica}
          >
            <Send size={16} />
            Controlla e pubblica
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 items-center gap-x-1 sm:gap-x-3 text-xs text-slate-600 sm:flex sm:flex-wrap">
        <button
          className="rounded-md py-1.5 text-left hover:bg-slate-100"
          onClick={() => p.apri("persone")}
        >
          <strong className="mr-1 text-sm font-semibold text-slate-900">
            {disponibili.filter((x) => assegnati.has(x.id)).length} su{" "}
            {disponibili.length}
          </strong>
          Persone<span className="max-sm:sr-only"> assegnate</span>
        </button>
        <button
          className="rounded-md py-1.5 text-left hover:bg-slate-100"
          onClick={() => p.apri("lavagna")}
        >
          <strong className="mr-1 text-sm font-semibold text-slate-900">{interventi.length}</strong>{interventi.length === 1 ? "Lavoro" : "Lavori"}
        </button>
        <div className="rounded-md py-1.5">
          <strong className="mr-1 text-sm font-semibold text-slate-900">{mezzi}</strong>Mezzi<span className="max-sm:sr-only"> assegnati</span>
        </div>
        <button
          disabled={!p.modifica}
          className={
            "rounded-md px-1 py-1.5 text-left " +
            (p.problemi ? "bg-amber-50 text-amber-900" : "")
          }
          onClick={p.pubblica}
        >
          <strong className="mr-1 text-sm font-semibold text-slate-900">{p.problemi}</strong>Da verificare
        </button>
      </div>
      {p.modifica && (
        <>
          <div className="sm:hidden rounded-md bg-slate-50 text-xs font-medium text-slate-700">
            <button type="button" className="flex min-h-9 items-center gap-1 px-2" aria-expanded={copie} onClick={()=>mostraCopie(!copie)}><Copy size={14}/>Azioni</button>
          </div>
          <div className={(copie?"flex":"hidden")+" sm:flex flex-wrap gap-x-4 text-xs font-medium text-blue-700"}>
            <button
              className="flex min-h-8 items-center gap-1"
              onClick={p.importa}
            >
              <Copy size={15} />
              {giorno === domani
                ? "Copia oggi su domani"
                : "Copia il giorno prima"}
            </button>
            <button
              className="flex min-h-8 items-center gap-1 disabled:opacity-50"
              disabled={!p.pronta}
              onClick={p.settimana}
            >
              <CalendarDays size={15} />
              Ripeti settimana
            </button>
            {!!interventi.length && p.sposta && <button className="min-h-8" onClick={p.sposta}>Sposta lavori</button>}
            {!!interventi.length && (
              <button className="min-h-8" onClick={p.ripeti}>
                Ripeti giornata
              </button>
            )}
          </div>
          {!p.selezione && (
            <nav
              aria-label="Azioni rapide della giornata"
              className="grid w-full grid-cols-4 gap-1 border-t pt-1 sm:hidden"
            >
              {azioni.map(({ titolo, Icona, esegui, attivo }) => (
                <button
                  key={titolo}
                  onClick={esegui}
                  className={
                    "flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg text-xs font-medium " +
                    (titolo === "Pubblica"
                      ? "bg-orange-50 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300 font-semibold"
                      : attivo
                        ? "bg-blue-50 text-blue-800"
                        : "text-slate-700")
                  }
                >
                  <Icona size={19} />
                  {titolo}
                </button>
              ))}
            </nav>
          )}
        </>
      )}
    </section>
  );
}
