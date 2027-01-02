import { tempoCorso } from "@/lib/guide/tempoCorso";
import { AnteprimaLezione } from "./AnteprimaLezione";
import { useState } from "react";
import { ArrowRight, BookOpen, CheckCircle2, PlayCircle, Search, X } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Input } from "@/components/ui/input";
import type { VoceArchivio } from "@/lib/guide/archivio";
import { cn } from "@/lib/utils";

export interface Corso {
  id: string;
  titolo: string;
  testo: string;
  gruppi: { titolo?: string; guide: VoceArchivio[] }[];
  lezioni: VoceArchivio[];
}

const normalizza = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const filtri = ["Tutte", "Da fare", "Completate", "Con video"] as const;

export function CatalogoLezioni({ archivio, corso, viste, apri, cercaOvunque }: {
  archivio?: import("@/lib/guide/archivio").Archivio | null;
  corso: Corso;
  viste: ReadonlySet<string>;
  apri: (g: VoceArchivio) => void;
  cercaOvunque: (q: string) => void;
}) {
  const [testo, scrivi] = useState("");
  const [filtro, seleziona] = useState<typeof filtri[number]>("Tutte");
  const { lezioni } = corso;
  const numeri = new Map(lezioni.map((g, i) => [g.id, i + 1]));
  const fatte = lezioni.filter(g => viste.has(g.id)).length;
  const percento = Math.round(100 * fatte / lezioni.length);
  const prossima = lezioni.find(g => !viste.has(g.id)) ?? lezioni[0];
  const parole = normalizza(testo.trim()).split(/\s+/);
  const gruppi = corso.gruppi.map(({ titolo, guide }) => ({
    titolo, guide: guide.filter(g => {
      if (filtro === "Da fare" && viste.has(g.id)) return false;
      if (filtro === "Completate" && !viste.has(g.id)) return false;
      if (filtro === "Con video" && !g.video) return false;
      const indice = normalizza([titolo, g.titoloBreve, g.titolo].join(" "));
      return parole.every(p => indice.includes(p));
    }),
  })).filter(gruppo => gruppo.guide.length);
  const totale = gruppi.reduce((n, gruppo) => n + gruppo.guide.length, 0);

  return <div className="grid items-start gap-5 lg:grid-cols-[minmax(17rem,0.42fr)_minmax(0,1fr)]">
    <aside className="min-w-0 overflow-hidden rounded-2xl border bg-card shadow-sm">
      <div className="space-y-3 bg-[#173962] p-5 text-white">
        <p className="flex items-center gap-2 text-sm"><BookOpen aria-hidden className="size-4" />Corso · {lezioni.length === 1 ? "1 lezione" : lezioni.length + " lezioni"}{tempoCorso(lezioni)}</p>
        <h2 className="text-2xl font-bold leading-tight">{corso.titolo}</h2>
        <p className="line-clamp-3 text-sm text-blue-100">{corso.testo}</p>
        <div className="flex justify-between gap-2 pt-2 text-sm"><span>{fatte === 1 ? "1 lezione fatta" : fatte + " lezioni fatte"} su {lezioni.length}</span><strong>{percento}%</strong></div>
        <Progress aria-label="Avanzamento nel corso" value={percento} className="h-2 bg-white/20" indicatorClassName="bg-orange-400" />
      </div>
      <div className="space-y-2 p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{fatte === lezioni.length ? "Corso completato" : "Lezione " + numeri.get(prossima.id)}</p>
        {archivio && prossima.video && <AnteprimaLezione key={prossima.id} archivio={archivio} voce={prossima} />}
        <p className="font-semibold">{prossima.titoloBreve ?? prossima.titolo}</p>
        <button type="button" className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-orange-700 px-3 text-sm font-semibold text-white hover:bg-orange-800" onClick={() => apri(prossima)}>
          {fatte === 0 ? "Inizia il corso" : fatte === lezioni.length ? "Rivedi dall’inizio" : "Riprendi il corso"}<ArrowRight aria-hidden className="size-4" />
        </button>
      </div>
    </aside>
    <section aria-label="Lezioni del corso" className="min-w-0 rounded-2xl border bg-card shadow-sm">
      <div className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-lg font-bold">Lezioni <span aria-live="polite" className="text-sm font-normal text-muted-foreground">({totale})</span></h3>
          <div className="relative w-full sm:max-w-xs">
            <Search aria-hidden className="absolute left-3 top-3 size-4 text-muted-foreground"/>
            <Input aria-label="Cerca nel corso" placeholder="Cerca nel corso" className="h-10 px-9" value={testo} onChange={e => scrivi(e.target.value)} />
            {testo && <button type="button" aria-label="Cancella ricerca nel corso" className="absolute right-0 top-0 grid size-10 place-items-center" onClick={() => scrivi("")}><X className="size-4"/></button>}
          </div>
        </div>
        <div className="flex flex-wrap gap-1">{filtri.map(f => <button key={f} type="button" aria-pressed={filtro === f} onClick={() => seleziona(f)}
          className={cn("min-h-10 rounded-lg px-2 text-xs font-medium sm:px-3 sm:text-sm", filtro === f ? "bg-[#173962] text-white" : "text-muted-foreground hover:bg-muted")}>{f}</button>)}</div>
      </div>
      {gruppi.map(({ titolo, guide }) => <div key={titolo ?? corso.id}>
        {titolo && corso.gruppi.length > 1 && <h4 className="border-t bg-muted px-4 py-2 text-sm font-semibold">{titolo}</h4>}
        <ol>{guide.map(g => <li key={g.id} value={numeri.get(g.id)} className="border-t">
          <button type="button" onClick={() => apri(g)} className="group flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-muted">
            {viste.has(g.id) ? <CheckCircle2 aria-label="Fatta" className="size-8 shrink-0 text-emerald-600"/> :
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-muted text-sm font-semibold group-hover:bg-background">{numeri.get(g.id)}</span>}
            <span className="min-w-0 flex-1 text-sm font-semibold">{g.titoloBreve ?? g.titolo}
              {g.titoloBreve && g.titoloBreve !== g.titolo && <span className="mt-0.5 block text-sm font-normal text-muted-foreground">{g.titolo}</span>}
            </span>
            <span className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
              {g.video ? <PlayCircle aria-label="Con video" className="size-5 text-orange-700 dark:text-orange-300"/> : <BookOpen aria-label="Guida scritta" className="size-5"/>}
              <span className="hidden sm:inline">{g.video ? "Video" : "Testo"}</span>
              {g.durata ? <span className="tabular-nums">{Math.floor(g.durata/60)}:{String(g.durata%60).padStart(2,"0")}</span> : g.lettura ? <span>~{Math.ceil(g.lettura/60)} min</span> : null}
            </span>
          </button>
        </li>)}</ol>
      </div>)}
      {!totale && <div role="status" className="border-t p-6 text-center text-sm">Nessuna lezione con questi criteri.
        <button type="button" className="ml-2 underline" onClick={() => { scrivi(""); seleziona("Tutte"); }}>Azzera filtri</button></div>}
      {testo.trim().length >= 3 && <button type="button" className="w-full border-t p-4 text-left text-sm font-medium hover:underline" onClick={() => cercaOvunque(testo.trim())}>Cerca in tutte le guide →</button>}
    </section>
  </div>;
}
