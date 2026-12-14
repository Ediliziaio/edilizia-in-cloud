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
  ripeti: () => void;
  pubblica: () => void;
}) {
  const { giorno, interventi } = p.g;
  const disponibili = p.persone.filter(
    (x) => !x.assenza && x.ruolo !== "altro",
  );
  const assegnati = new Set(interventi.flatMap((i) => i.persone));
  const mezzi = new Set(interventi.flatMap((i) => i.mezzi)).size;
  const cantieri = new Set(
    interventi
      .filter((i) => i.tipo === "commessa")
      .map((i) => i.orderId || i.id),
  ).size;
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
      aria-label="Organizza la giornata"
      className="space-y-3 rounded-2xl border bg-white p-3 text-slate-950 sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label="Data precedente"
            className="h-11 w-11 shrink-0"
            onClick={() => p.cambiaData(spostaGiorno(giorno, -1))}
          >
            <ChevronLeft />
          </Button>
          <h2 className="text-center text-base font-semibold leading-tight sm:text-xl">
            {giorno === domani ? "Domani, " : giorno === p.oggi ? "Oggi, " : ""}
            {data}
          </h2>
          <Button
            size="icon"
            variant="ghost"
            aria-label="Data successiva"
            className="h-11 w-11 shrink-0"
            onClick={() => p.cambiaData(spostaGiorno(giorno, 1))}
          >
            <ChevronRight />
          </Button>
        </div>
        {p.modifica && (
          <Button
            className="hidden min-h-11 gap-2 bg-orange-700 hover:bg-orange-800 sm:flex"
            onClick={p.pubblica}
          >
            <Send size={16} />
            Controlla e pubblica
          </Button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        <button
          className="rounded-xl bg-slate-50 p-3 text-left hover:bg-slate-100"
          onClick={() => p.apri("persone")}
        >
          <strong className="block text-xl">
            {disponibili.filter((x) => assegnati.has(x.id)).length} su{" "}
            {disponibili.length}
          </strong>
          Persone assegnate
        </button>
        <button
          className="rounded-xl bg-slate-50 p-3 text-left hover:bg-slate-100"
          onClick={() => p.apri("lavagna")}
        >
          <strong className="block text-xl">{cantieri}</strong>Cantieri
        </button>
        <div className="rounded-xl bg-slate-50 p-3">
          <strong className="block text-xl">{mezzi}</strong>Mezzi assegnati
        </div>
        <button
          disabled={!p.modifica}
          className={
            "rounded-xl p-3 text-left " +
            (p.problemi ? "bg-amber-50 text-amber-900" : "bg-slate-50")
          }
          onClick={p.pubblica}
        >
          <strong className="block text-xl">{p.problemi}</strong>Da verificare
        </button>
      </div>
      {p.modifica && (
        <>
          <div className="grid grid-cols-3 gap-2 sm:flex">
            <Button
              className="min-h-11 gap-1 px-1 sm:px-4"
              variant={p.vista === "note" ? "default" : "outline"}
              onClick={() => p.apri("scrivi")}
            >
              <PenLine size={16} />
              Scrivi
            </Button>
            <Button
              className="min-h-11 gap-1 px-1 sm:px-4"
              variant="outline"
              onClick={() => p.apri("detta")}
            >
              <Mic size={16} />
              Detta
            </Button>
            <Button
              className="min-h-11 gap-1 px-1 sm:px-4"
              variant={p.vista === "lavagna" ? "default" : "outline"}
              onClick={() => p.apri("lavagna")}
            >
              <LayoutGrid size={16} />
              Organizza
            </Button>
          </div>
          <div className="flex flex-wrap gap-x-4 border-t pt-1 text-sm font-medium text-primary">
            <button
              className="flex min-h-11 items-center gap-1"
              onClick={p.importa}
            >
              <Copy size={15} />
              {giorno === domani
                ? "Copia oggi su domani"
                : "Copia il giorno prima"}
            </button>
            <button
              className="flex min-h-11 items-center gap-1 disabled:opacity-50"
              disabled={!p.pronta}
              onClick={p.settimana}
            >
              <CalendarDays size={15} />
              Ripeti settimana
            </button>
            {!!interventi.length && (
              <button className="min-h-11" onClick={p.ripeti}>
                Ripeti giornata
              </button>
            )}
          </div>
          {!p.selezione && (
            <nav
              aria-label="Azioni rapide della giornata"
              className="fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 grid grid-cols-4 rounded-2xl border bg-white p-1 shadow-lg sm:hidden"
            >
              {azioni.map(({ titolo, Icona, esegui, attivo }) => (
                <button
                  key={titolo}
                  onClick={esegui}
                  className={
                    "flex min-h-14 flex-col items-center justify-center gap-1 rounded-xl text-xs font-medium " +
                    (titolo === "Pubblica"
                      ? "bg-orange-700 text-white"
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
