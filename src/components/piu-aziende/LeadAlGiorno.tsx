import { formatCount } from "@/lib/formatters";
import { dataBreve } from "@/lib/periodoReport";

/** Colonne dei lead: al giorno, o alla settimana quando i giorni sono troppi per leggerli. */
export function LeadAlGiorno({ serie, note }: { note?: ReadonlyMap<string,string[]>; serie: { giorno: string; lead: number }[] }) {
  const passo = serie.length > 45 ? 7 : 1;
  const colonne = Array.from({ length: Math.ceil(serie.length / passo) }, (_, i) => {
    const gruppo = serie.slice(i * passo, (i + 1) * passo);
    const primo = dataBreve(gruppo[0].giorno), ultimo = dataBreve(gruppo[gruppo.length - 1].giorno);
    return { interventi: gruppo.flatMap(g=>note?.get(g.giorno) ?? []), chiave: gruppo[0].giorno, etichetta: primo === ultimo ? primo : `${primo} – ${ultimo}`, lead: gruppo.reduce((t, g) => t + g.lead, 0) };
  });
  const massimo = Math.max(0, ...colonne.map((c) => c.lead));
  return (
    <section aria-labelledby="lead-nel-tempo" className="min-w-0 break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
      <h2 id="lead-nel-tempo" className="text-sm font-semibold">{passo === 1 ? "Lead al giorno" : "Lead alla settimana"}</h2>
      {massimo === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nessun lead nel periodo.</p> : <>
        <p className="mt-3 border-b border-dashed pb-0.5 text-xs tabular-nums text-muted-foreground">{formatCount(massimo)}</p>
        <ul className="flex h-36 items-end gap-0.5 border-b" aria-label="Lead nel tempo">
          {colonne.map((c) => (
            <li key={c.chiave} tabIndex={0} aria-label={`${c.etichetta}: ${c.lead} lead ${c.interventi.join(" · ")}`} className="group relative flex h-full min-w-0 flex-1 items-end justify-center focus-visible:outline-none">
              {c.interventi.length>0&&<span aria-hidden="true" className="absolute top-0 size-2 rounded-full bg-orange-600 ring-2 ring-background" />}
              <span className="w-full max-w-6 rounded-t bg-[#2a78d6] [print-color-adjust:exact] group-hover:opacity-75 group-focus-visible:ring-2 group-focus-visible:ring-ring" style={{ height: `${(c.lead / massimo) * 100}%` }} />
              <span aria-hidden="true" className="pointer-events-none absolute top-0 z-10 hidden whitespace-nowrap rounded-md border bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm group-first:left-0 group-last:right-0 group-hover:block group-focus-visible:block">{c.etichetta}: <b>{c.lead}</b></span>
            </li>
          ))}
        </ul>
        <div className="mt-1 flex justify-between text-xs tabular-nums text-muted-foreground"><span>{dataBreve(serie[0].giorno)}</span><span>{dataBreve(serie[serie.length - 1].giorno)}</span></div>
      </>}
      {note && note.size>0 && <ul className="mt-2 space-y-1 text-xs">{serie.filter(g=>note.has(g.giorno)).map(g=><li className="break-words" key={g.giorno}><span className="text-orange-700 dark:text-orange-300">● {dataBreve(g.giorno)}</span> {note.get(g.giorno)?.join(" · ")}</li>)}</ul>}
    </section>
  );
}
