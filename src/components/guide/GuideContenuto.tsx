import { useMemo, useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, PlayCircle, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Guida, Scelte } from "@/components/guide/RisposteGuide";
import { SchedaCorso } from "@/components/guide/SchedaCorso";
import { copertina } from "@/components/guide/copertine";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";
import { useLezioniViste } from "@/components/guide/useLezioniViste";
import { creaRicerca, type VoceArchivio } from "@/lib/guide/archivio";
import { raggruppaPerArea } from "@/lib/guide/aree";
import { guideDiTuttiIGiorni } from "@/lib/guide/categorie";
import { cn } from "@/lib/utils";

interface Corso { id: string; titolo: string; testo: string; gruppi: { titolo?: string; guide: VoceArchivio[] }[]; lezioni: VoceArchivio[] }

/** Ricerca e corsi: nella lezione aperta il testo sta a sinistra, il video e le altre lezioni a destra. Sta in «Guide e video» e nella formazione. */
export default function GuideContenuto() {
  const { ctx, archivio, guide } = useGuideAmmesse();
  const { viste, vista, ultimoCorso, segnaCorso } = useLezioniViste();
  const [ricerca, setRicerca] = useState("");
  const [aperta, apri] = useState<VoceArchivio>();
  const [corsoAperto, apriCorso] = useState<string>();

  const giorni = useMemo<Corso[]>(() => guideDiTuttiIGiorni(guide).map(c => ({ id: c.id, titolo: c.titolo, testo: c.testo, gruppi: [{ guide: c.guide }], lezioni: c.guide })), [guide]);
  const aree = useMemo<Corso[]>(() => raggruppaPerArea(guide).map(a => ({
    id: "area:" + a.titolo, titolo: a.titolo, testo: a.pagine.map(p => p.titolo).join(", "),
    gruppi: a.pagine.map(p => ({ titolo: p.titolo, guide: p.guide })), lezioni: a.pagine.flatMap(p => p.guide),
  })), [guide]);
  const corso = [...giorni, ...aree].find(c => c.id === corsoAperto);
  const domanda = ricerca.trim();
  const cercando = domanda.length >= 3;
  const motore = useMemo(() => cercando ? creaRicerca(guide) : undefined, [guide, cercando]);
  const esito = motore?.cerca(domanda);
  const trovate = (!esito ? [] : esito.tipo === "trovata" ? [esito.guida, ...esito.altre]
    : esito.tipo === "nessuna" ? esito.vicine : esito.guide) as VoceArchivio[];

  const vai = (v?: VoceArchivio) => { apri(v); window.scrollTo?.(0, 0); };
  const entra = (id: string, lezione?: VoceArchivio) => { segnaCorso(id); apriCorso(id); vai(lezione); };
  const fatte = (c: Corso) => c.lezioni.filter(g => viste.has(g.id)).length;
  // Da riprendere: il corso aperto per ultimo, se ha già lezioni fatte e non è finito.
  const daRiprendere = [...giorni, ...aree].find(c => c.id === ultimoCorso && fatte(c) > 0 && fatte(c) < c.lezioni.length);
  const prossima = daRiprendere?.lezioni.find(g => !viste.has(g.id));
  const posto = corso && aperta ? corso.lezioni.findIndex(g => g.id === aperta.id) : -1;
  const dopo = posto >= 0 ? corso?.lezioni[posto + 1] : undefined;
  const indietro = (testo: string, fai: () => void) => (
    <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={fai}><ArrowLeft aria-hidden className="h-4 w-4" />{testo}</button>
  );

  const scheda = (c: Corso, n: number) => {
    const fatto = fatte(c);
    const video = c.lezioni.filter(g => g.video).length;
    return (
      <SchedaCorso key={c.id} titolo={c.titolo} testo={c.testo} {...copertina(c.id, n)} onApri={() => entra(c.id)}
        avanzamento={(fatto / c.lezioni.length) * 100} invito={fatto === 0 ? "Inizia" : fatto === c.lezioni.length ? "Rivedi" : "Continua"}
        dettagli={<>{c.lezioni.length === 1 ? "1 lezione" : `${c.lezioni.length} lezioni`}{video > 0 && ` · ${video} video`}{fatto > 0 && ` · ${fatto} fatte`}</>} />
    );
  };

  const elenco = (c: Corso) => (
    <div className="space-y-3">
      {c.gruppi.map((gruppo, n) => (
        <div key={gruppo.titolo ?? n}>
          {gruppo.titolo && c.gruppi.length > 1 && <h3 className="mb-1 text-sm font-semibold">{gruppo.titolo}</h3>}
          <ol className="divide-y overflow-hidden rounded-xl border bg-card">
            {gruppo.guide.map(g => (
              <li key={g.id}>
                <button type="button" onClick={() => vai(g)} aria-current={aperta?.id === g.id ? "true" : undefined}
                  className={cn("flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left text-sm hover:bg-muted", aperta?.id === g.id && "bg-primary/10 font-semibold")}>
                  {viste.has(g.id) ? <CheckCircle2 aria-label="Fatta" className="h-5 w-5 shrink-0 text-emerald-600" />
                    : <span aria-hidden className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] text-muted-foreground">{c.lezioni.indexOf(g) + 1}</span>}
                  <span className="min-w-0 flex-1">{g.titolo}</span>
                  {g.video && <PlayCircle aria-label="Con video" className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );

  const guida = (voce: VoceArchivio, accanto?: React.ReactNode) => archivio && (
    <Guida key={voce.id} voce={voce} archivio={archivio} vicine={guide} apri={vai} chiudi={() => {}} assistenza={ctx?.assistenza} avvia={p => ctx?.avvia(p)} accanto={accanto} />
  );

  return (
    <div className="space-y-4">
      {!corso && <div className="relative">
        <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" aria-label="Cerca nelle guide" placeholder="Scrivi cosa devi fare o cosa non va" maxLength={150} autoComplete="off"
          value={ricerca} onChange={e => { setRicerca(e.target.value); apri(undefined); }} />
      </div>}

      {archivio === undefined && <p role="status">Carico le guide…</p>}
      {archivio === null && <p role="alert">Le guide non si sono caricate. Ricarica la pagina.</p>}

      {archivio && (corso ? (
        <div className="space-y-3">
          {indietro(aperta ? "Tutte le lezioni del corso" : "Tutti i corsi", () => aperta ? vai(undefined) : apriCorso(undefined))}
          <header className={cn("flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-xl px-4 py-2.5 text-white", copertina(corso.id, aree.findIndex(a => a.id === corso.id)).tinta)}>
            <h2 className="text-base font-bold">{corso.titolo}</h2>
            <p className="text-sm">{fatte(corso) === 1 ? "1 lezione fatta" : `${fatte(corso)} lezioni fatte`} su {corso.lezioni.length}</p>
            <Progress value={(fatte(corso) / corso.lezioni.length) * 100} aria-label="Avanzamento nel corso" className="h-2 min-w-32 flex-1 bg-white/30 [&>div]:bg-white" />
          </header>
          {aperta ? (
            <div className="space-y-3">
              {guida(aperta, <section aria-label="Lezioni del corso"><h3 className="mb-2 text-sm font-semibold">Lezioni del corso</h3><div className="max-h-80 overflow-y-auto">{elenco(corso)}</div></section>)}
              <div className="flex flex-wrap gap-2">
                {posto > 0 && <Button type="button" variant="outline" onClick={() => vai(corso.lezioni[posto - 1])}>Lezione precedente</Button>}
                <Button type="button" className="ml-auto" onClick={() => { vista(aperta.id); vai(dopo); }}>
                  {dopo ? "Fatta, vai avanti" : "Fatta, finisci"}<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : elenco(corso)}
        </div>
      ) : aperta ? (
        <div className="space-y-3">{indietro("Torna ai risultati", () => vai(undefined))}{guida(aperta)}</div>
      ) : cercando ? (
        trovate.length ? <Scelte titolo="Risultati" guide={trovate} apri={vai} />
          : <p role="status" className="text-sm">Nessuna guida trovata. Prova a dirlo con altre parole.</p>
      ) : (
        <div className="space-y-6">
          {daRiprendere && prossima && (
            <section aria-label="Riprendi da dove eri" className="space-y-2 rounded-2xl bg-slate-900 p-4 text-white sm:p-5 dark:bg-slate-800">
              <p className="text-xs text-slate-300">Riprendi da dove eri · lezione {daRiprendere.lezioni.indexOf(prossima) + 1} di {daRiprendere.lezioni.length}</p>
              <h2 className="text-lg font-bold">{daRiprendere.titolo}</h2>
              <p className="text-sm text-slate-200">Prossima: {prossima.titolo}</p>
              <Progress value={(fatte(daRiprendere) / daRiprendere.lezioni.length) * 100} aria-label="Avanzamento del corso da riprendere" className="h-2 max-w-md bg-white/20 [&>div]:bg-orange-500" />
              <Button type="button" onClick={() => entra(daRiprendere.id, prossima)}>Riprendi il corso<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" /></Button>
            </section>
          )}
          {!aree.length && <p className="text-sm">Per questo profilo non ci sono ancora guide.</p>}
          {giorni.length > 0 && (
            <section aria-label="I lavori di tutti i giorni">
              <h2 className="mb-2 font-semibold">I lavori di tutti i giorni</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{giorni.map(scheda)}</div>
            </section>
          )}
          {aree.length > 0 && (
            <section aria-label="Pagina per pagina">
              <h2 className="mb-2 font-semibold">Pagina per pagina, come nel menu</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{aree.map(scheda)}</div>
            </section>
          )}
        </div>
      ))}
    </div>
  );
}
