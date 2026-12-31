import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, PlayCircle } from "lucide-react";
import type { Archivio, VoceArchivio } from "@/lib/guide/archivio";
import { guideDiTuttiIGiorni } from "@/lib/guide/categorie";
import { evidenzia, preparaPassaggi, type Dove, type Trovato } from "@/lib/guide/passaggi";
import { cn } from "@/lib/utils";
import { copertina } from "./copertine";

type Motore = Awaited<ReturnType<typeof preparaPassaggi>>;
/** I testi si preparano una volta sola, anche se si passa dal pannello alla pagina. */
let pronto: { archivio: Archivio; firma: string; motore: Motore } | undefined;

/** Le frasi trovate dentro le guide. I testi si scaricano alla prima ricerca, non all'apertura della pagina. */
export function usePassaggi(archivio: Archivio | null | undefined, guide: VoceArchivio[], domanda: string) {
  const [preparato, segna] = useState<{ archivio: Archivio; firma: string; motore: Motore }>();
  // Le guide ammesse, non l'elenco: un elenco rifatto uguale non fa ricominciare da capo.
  const firma = useMemo(() => JSON.stringify(guide.map(g => g.id)), [guide]);
  const elenco = useRef(guide);
  useEffect(() => { elenco.current = guide; }, [guide]);
  const motore = (pronto?.firma === firma && pronto.archivio === archivio) ? pronto.motore : preparato?.firma === firma && preparato.archivio === archivio ? preparato.motore : undefined;
  const serve = domanda.length >= 3;
  useEffect(() => {
    if (!archivio || !serve || !firma || (pronto?.firma === firma && pronto.archivio === archivio)) return;
    let vivo = true;
    // Chi sta ancora scrivendo non deve sentire il lavoro in sottofondo.
    const attesa = setTimeout(() => { void preparaPassaggi(archivio, elenco.current, () => vivo).then(m => {
      if (!vivo) return;
      if (m.completo) pronto = { archivio, firma, motore: m };
      segna({ archivio, firma, motore: m });
    }); }, 300);
    return () => { vivo = false; clearTimeout(attesa); };
  }, [archivio, firma, serve]);
  const trovati = useMemo(() => serve && motore ? motore.cerca(domanda) : [], [motore, serve, domanda]);
  return { trovati, incompleto: serve && motore?.completo === false, inArrivo: serve && !!archivio && !!firma && !motore };
}

function Evidenziato({ testo, domanda, massimo }: { testo: string; domanda: string; massimo?: number }) {
  return <>{evidenzia(testo, domanda, massimo).map((p, i) => p.trovata
    ? <mark key={i} className="rounded-sm bg-orange-100 font-semibold text-foreground dark:bg-orange-500/30">{p.testo}</mark> : <span key={i}>{p.testo}</span>)}</>;
}

/** Le guide trovate: titolo, di cosa parla, a quale corso appartiene. */
export function RisultatiGuide({ titolo, guide, domanda, apri }: { titolo: string; guide: VoceArchivio[]; domanda: string; apri: (v: VoceArchivio) => void }) {
  const corsi = useMemo(() => new Map(guideDiTuttiIGiorni(guide).flatMap(c => c.guide.map(g => [g.id, c] as const))), [guide]);
  return (
    <section aria-label={titolo}>
      <h2 className="mb-2 text-sm font-semibold">{titolo}</h2>
      <ol className="divide-y overflow-hidden rounded-xl border bg-card">
        {guide.map((g, i) => {
          const corso = corsi.get(g.id);
          const { tinta, icona: Icona } = copertina(corso?.id ?? "impostazioni", 4);
          return (
            <li key={g.id}>
              <button type="button" onClick={() => apri(g)} className={cn("flex w-full items-start gap-3 px-3 py-3 text-left hover:bg-muted", i === 0 && "bg-orange-50/60 dark:bg-stone-800/40")}>
                <span aria-hidden className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white", tinta)}><Icona className="h-4 w-4" /></span>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-sm font-semibold">{g.titolo}</span>
                  {g.testo && <span className="line-clamp-2 block text-sm text-foreground/75"><Evidenziato testo={g.testo.startsWith(g.titolo) ? g.testo.slice(g.titolo.length).replace(/^[. ·–-]+/, "") : g.testo} domanda={domanda} massimo={170} /></span>}
                  {corso && <span className="block text-xs text-foreground/70">{corso.titolo}</span>}
                </span>
                {g.video ? <PlayCircle aria-label="Con video" className="mt-2 h-5 w-5 shrink-0 text-primary" /> : <ChevronRight aria-hidden className="mt-2 h-4 w-4 shrink-0" />}
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** La frase che risponde, già leggibile qui: si preme per aprire la guida in quel punto. */
export function DentroLeGuide({ trovati, domanda, apri, inArrivo }: { trovati: Trovato[]; domanda: string; apri: (v: VoceArchivio, dove: Dove) => void; inArrivo?: boolean }) {
  if (inArrivo) return <p role="status" className="text-sm text-muted-foreground">Cerco anche dentro le guide…</p>;
  if (!trovati.length) return null;
  return (
    <section aria-label="Trovato dentro le guide">
      <h2 className="mb-2 text-sm font-semibold">Trovato dentro le guide</h2>
      <ul className="divide-y overflow-hidden rounded-xl border bg-card">
        {trovati.map(t => (
          <li key={t.voce.id + t.dove + t.nome}>
            <button type="button" onClick={() => apri(t.voce, t.dove)} className="block w-full space-y-1 px-3 py-3 text-left text-sm hover:bg-muted">
              {t.domanda && <span className="block font-semibold"><Evidenziato testo={t.domanda} domanda={domanda} /></span>}
              <span className="block"><Evidenziato testo={t.testo} domanda={domanda} /></span>
              <span className="block text-xs text-muted-foreground">{t.nome} · {t.voce.titolo}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
