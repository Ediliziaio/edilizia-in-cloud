import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Giornata, PersonaGiorno } from "@/lib/programmazione/giornata";
import { gruppiCantieriSettimana, RIGHE_PER_PAGINA } from "@/lib/programmazione/periodo";

export default function VistaSettimanaCantieri({ settimana, persone, onApriGiorno }: {
  settimana: Array<{ giorno: string; giornata: Giornata | null; caricamento: boolean; errore?: unknown }>;
  persone: PersonaGiorno[]; onApriGiorno: (giorno: string) => void;
}) {
  const [pagina, setPagina] = useState(0);
  const cantieri = gruppiCantieriSettimana(settimana);
  const numeroPagine = Math.max(1, Math.ceil(cantieri.length / RIGHE_PER_PAGINA));
  const paginaSicura = Math.min(pagina, numeroPagine - 1);
  const visibili = cantieri.slice(paginaSicura * RIGHE_PER_PAGINA, (paginaSicura + 1) * RIGHE_PER_PAGINA);
  const nomi = new Map(persone.map(p => [p.id, `${p.nome} ${p.cognome}`.trim()]));
  return <div className="overflow-x-auto rounded-xl border bg-white shadow-sm" aria-label="Settimana per cantiere">
    <div className="grid min-w-[50rem]" style={{ gridTemplateColumns: `12rem repeat(${settimana.length}, minmax(0, 1fr))` }}>
      <div className="border-b bg-slate-50 p-2 text-xs font-semibold">Cantiere</div>
      {settimana.map(g => <button key={g.giorno} type="button" className="border-b border-l bg-slate-50 p-2 text-left text-xs" onClick={() => onApriGiorno(g.giorno)}>{new Date(`${g.giorno}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })}</button>)}
      {visibili.map(c => <div key={c.id} className="contents"><div className="border-b p-2 text-sm font-medium">{c.nome}</div>{settimana.map(g => {
        const attività = c.perGiorno.get(g.giorno) ?? [];
        return <button key={g.giorno} type="button" onClick={() => onApriGiorno(g.giorno)}
          aria-label={`${c.nome}: ${g.giorno}, ${attività.length} attività`}
          className="min-h-14 space-y-1 border-b border-l p-2 text-left hover:bg-orange-50 focus-visible:ring-2 focus-visible:ring-orange-400">
          {g.caricamento ? <span className="text-xs text-muted-foreground">Caricamento…</span> : g.errore ? <span className="text-xs text-rose-700">Lettura non riuscita</span> : attività.length ? attività.slice(0, 3).map(i => <span key={i.id} className="block rounded-md bg-slate-50 px-1 text-xs">
            <span className="block font-medium">{i.inizio ?? "In giornata"}{i.fine ? `–${i.fine}` : ""} · {i.titolo}</span>
            <span className="block text-muted-foreground">{i.persone.map(p => nomi.get(p) ?? "Persona non disponibile").join(", ") || "Da assegnare"}</span>
          </span>) : <span className="text-xs text-muted-foreground">{g.giornata ? "Nessuna attività" : "Giorno da preparare"}</span>}
          {attività.length > 3 && <span className="block text-xs text-muted-foreground">Altre {attività.length - 3} attività: apri il giorno</span>}
        </button>;
      })}</div>)}
    </div>
    {!cantieri.length && <p className="p-6 text-center text-sm text-muted-foreground">Nessun cantiere programmato nei giorni caricati.</p>}
    <div className="flex items-center justify-between gap-2 border-t p-2 text-xs"><span>{cantieri.length} cantieri · pagina {paginaSicura + 1}/{numeroPagine}</span><div className="flex gap-2"><Button size="sm" variant="ghost" disabled={paginaSicura === 0} onClick={() => setPagina(paginaSicura - 1)}>Cantieri precedenti</Button><Button size="sm" variant="ghost" disabled={paginaSicura + 1 >= numeroPagine} onClick={() => setPagina(paginaSicura + 1)}>Altri cantieri</Button></div></div>
  </div>;
}
