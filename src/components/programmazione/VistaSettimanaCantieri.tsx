import { useState } from "react";
import { Building2, Clock3, Truck, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { oggiRoma } from "@/lib/opportunitaAgenda";
import type { Giornata, MezzoGiorno, PersonaGiorno } from "@/lib/programmazione/giornata";
import { gruppiCantieriSettimana, RIGHE_PER_PAGINA } from "@/lib/programmazione/periodo";

export default function VistaSettimanaCantieri({ settimana, persone, mezzi = [], onApriGiorno, onApriIntervento, giornoSelezionato }: {
  settimana: Array<{ giorno: string; giornata: Giornata | null; caricamento: boolean; errore?: unknown }>;
  mezzi?: MezzoGiorno[];
  onApriIntervento?: (giorno: string, id: string, apritore?: HTMLButtonElement) => void;
  persone: PersonaGiorno[]; onApriGiorno: (giorno: string) => void; giornoSelezionato?: string;
}) {
  const [pagina, setPagina] = useState(0);
  const oggi = oggiRoma();
  // A stale programme attached to a failed/loading read is not a verified row.
  const cantieri = gruppiCantieriSettimana(settimana.map(g => g.caricamento || g.errore ? { ...g, giornata: null } : g));
  const numeroPagine = Math.max(1, Math.ceil(cantieri.length / RIGHE_PER_PAGINA));
  const paginaSicura = Math.min(pagina, numeroPagine - 1);
  const visibili = cantieri.slice(paginaSicura * RIGHE_PER_PAGINA, (paginaSicura + 1) * RIGHE_PER_PAGINA);
  const scopeCelle = JSON.stringify([giornoSelezionato, settimana.map(g => [g.giorno, !!g.caricamento, !!g.errore]), paginaSicura]);
  const [celleEstese, setCelleEstese] = useState<{ scope: string; chiavi: string[] }>({ scope: scopeCelle, chiavi: [] });
  if (celleEstese.scope !== scopeCelle) setCelleEstese({ scope: scopeCelle, chiavi: [] });
  const celleAperte = celleEstese.scope === scopeCelle ? celleEstese.chiavi : [];
  const alternaCella = (chiave: string) => setCelleEstese(attuale => {
    const chiavi = attuale.scope === scopeCelle ? attuale.chiavi : [];
    return { scope: scopeCelle, chiavi: chiavi.includes(chiave) ? chiavi.filter(c => c !== chiave) : [...chiavi, chiave] };
  });
  const nomi = new Map(persone.map(p => [p.id, `${p.nome} ${p.cognome}`.trim()]));
  const nomiMezzi = new Map(mezzi.map(m => [m.id, m.nome]));
  const incompleta = settimana.some(g => g.caricamento || g.errore);
  return <div className="max-h-[70vh] overflow-auto rounded-xl border border-slate-200 bg-white" aria-label="Settimana per cantiere">
    <div className="grid" style={{ gridTemplateColumns: `10.5rem repeat(${settimana.length}, minmax(9.5rem, 1fr))` }}>
      <div className="sticky left-0 top-0 z-30 flex min-h-14 items-center border-b border-slate-200 bg-slate-50 px-3 py-2 text-sm font-semibold text-slate-700">Cantiere</div>
      {settimana.map(g => <button key={g.giorno} type="button" aria-pressed={g.giorno === giornoSelezionato} aria-current={g.giorno === oggi ? "date" : undefined}
        className={cn("sticky top-0 z-20 min-h-14 min-w-0 border-b border-l border-slate-200 px-2 py-2 text-left text-sm hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-400", g.giorno === giornoSelezionato ? "bg-orange-50/70 shadow-[inset_0_-2px_0_0_#f97316]" : "bg-slate-50")} onClick={() => onApriGiorno(g.giorno)}>
        <span className="flex items-center justify-between gap-2 font-semibold capitalize text-slate-900">{new Date(`${g.giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}{g.giorno === oggi && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] text-orange-800">Oggi</span>}</span>
        <span className={cn("mt-1 block text-xs", g.errore ? "text-rose-700" : "text-slate-500")}>{g.caricamento ? "Caricamento…" : g.errore ? "Lettura non riuscita" : g.giornata ? (g.giornata.parziale ? "Programma parziale" : `${g.giornata.interventi.length} ${g.giornata.interventi.length === 1 ? "intervento" : "interventi"}`) : "Da preparare"}</span>
      </button>)}
      {visibili.map(c => <div key={c.id} className="contents"><div className="sticky left-0 z-10 min-h-20 min-w-0 border-b border-slate-200 bg-white px-3 py-2.5"><span className="mb-1 flex items-center gap-1.5 text-xs font-medium text-slate-500"><Building2 className="h-3.5 w-3.5" aria-hidden="true" />Cantiere</span><span className="block break-words text-sm font-semibold leading-snug text-slate-900">{c.nome}</span></div>{settimana.map(g => {
        const attività = c.perGiorno.get(g.giorno) ?? [];
        const chiaveCella = `${c.id}:${g.giorno}`;
        const estesa = celleAperte.includes(chiaveCella);
        return <div key={g.giorno} role="group"
          aria-label={`${c.nome}: ${g.giorno}, ${g.caricamento ? "caricamento in corso" : g.errore ? "lettura non riuscita" : `${attività.length} attività`}`}
          className={cn("flex min-h-20 min-w-0 flex-col items-stretch justify-start space-y-1 border-b border-l border-slate-100 p-2 text-left", g.giorno === giornoSelezionato && "bg-slate-50/60")}>
          {g.caricamento ? <span className="block p-2 text-sm text-slate-500">Caricamento…</span> : g.errore ? <span className="block p-2 text-sm text-rose-700">Lettura non riuscita</span> : attività.length ? attività.slice(0, estesa ? undefined : 3).map(i => <button key={i.id} type="button" aria-label={`Dettagli ${i.titolo}, ${g.giorno}`}
            onClick={e => onApriIntervento ? onApriIntervento(g.giorno, i.id, e.currentTarget) : onApriGiorno(g.giorno)}
            className="block min-w-0 rounded-r-md border-l-[3px] border-slate-300 bg-slate-50/60 px-2 py-1.5 text-left text-sm hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">
            <span className="mb-0.5 flex items-center gap-1 text-xs font-medium tabular-nums text-slate-600"><Clock3 className="h-3 w-3" aria-hidden="true" />{i.inizio ?? "In giornata"}{i.fine ? `–${i.fine}` : ""}</span>
            <span className="block break-words font-medium leading-snug text-slate-800">{i.titolo}</span>
            <span className="mt-0.5 flex min-w-0 items-start gap-1 text-xs leading-snug text-slate-600"><Users className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{i.persone.map(p => nomi.get(p) ?? "Persona non disponibile").join(", ") || "Da assegnare"}</span></span>
            {i.mezzi.length > 0 && <span className="mt-0.5 flex min-w-0 items-start gap-1 text-xs leading-snug text-slate-600"><Truck className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" /><span className="min-w-0 break-words">{i.mezzi.map(id => nomiMezzi.get(id) ?? "Mezzo non disponibile").join(", ")}</span></span>}
          </button>) : <button type="button" onClick={() => onApriGiorno(g.giorno)} className="min-h-10 rounded-md p-2 text-left text-xs leading-relaxed text-slate-500 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">{g.giornata ? "Nessuna attività per questo cantiere" : "Giorno da preparare"}</button>}
          {attività.length > 3 && <button type="button" aria-expanded={estesa}
            aria-label={`${estesa ? "Mostra meno interventi" : `Mostra ${attività.length - 3} ${attività.length - 3 === 1 ? "altro intervento" : "altri interventi"}`} per ${c.nome}, ${g.giorno}`}
            onClick={() => alternaCella(chiaveCella)} className="min-h-9 rounded-md px-2 text-left text-xs font-medium text-slate-600 hover:bg-orange-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-400">{estesa ? "Mostra meno" : `Mostra ${attività.length - 3} ${attività.length - 3 === 1 ? "altro intervento" : "altri interventi"}`}</button>}
        </div>;
      })}</div>)}
    </div>
    {!cantieri.length && <p role="status" className="p-6 text-center text-sm text-slate-500">{incompleta ? "La settimana non è ancora verificata. Nessun elenco completo dei cantieri è disponibile." : "Nessun cantiere programmato nei giorni caricati."}</p>}
    <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"><span>{cantieri.length} cantieri{incompleta ? " nei giorni verificati" : ""} · pagina {paginaSicura + 1}/{numeroPagine}</span><div className="flex gap-2"><Button size="sm" variant="ghost" className="min-h-10" disabled={paginaSicura === 0} onClick={() => setPagina(paginaSicura - 1)}>Cantieri precedenti</Button><Button size="sm" variant="ghost" className="min-h-10" disabled={paginaSicura + 1 >= numeroPagine} onClick={() => setPagina(paginaSicura + 1)}>Altri cantieri</Button></div></div>
  </div>;
}
