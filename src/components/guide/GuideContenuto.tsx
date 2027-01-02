import { useGuideSalvate } from "./useGuideSalvate";
import { percorsiPerRuolo } from "@/lib/guide/percorsi";
import { useRicercaGuide } from "./useRicercaGuide";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, Bookmark, BriefcaseBusiness, Calculator, CheckCircle2, HardHat, Landmark, PlayCircle, Ruler, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Guida } from "@/components/guide/RisposteGuide";
import { DentroLeGuide, RisultatiGuide } from "@/components/guide/Risultati";
import { SchedaCorso } from "@/components/guide/SchedaCorso";
import { copertina } from "@/components/guide/copertine";
import { useGuideAmmesse } from "@/components/guide/useGuideAmmesse";
import { useLezioniViste } from "@/components/guide/useLezioniViste";
import type { VoceArchivio } from "@/lib/guide/archivio";
import { raggruppaPerArea } from "@/lib/guide/aree";
import { guideDiTuttiIGiorni } from "@/lib/guide/categorie";
import type { Dove } from "@/lib/guide/passaggi";
import { cn } from "@/lib/utils";

import { tempoCorso } from "@/lib/guide/tempoCorso";
import { normalizza } from "@/lib/guide/ricerca";
import { CatalogoLezioni, type Corso } from "./CatalogoLezioni";

/** I lavori che si fanno più spesso: una scritta breve che apre subito la guida. */
const VELOCI: [string, string][] = [
  ["fatt-crea-invia", "Fare una fattura"], ["comm-nuova", "Aprire una commessa"], ["cant-rapportino", "Fare il rapportino"],
  ["acq-bolla-ricevuta", "Registrare una bolla"], ["fatt-registra-incasso", "Segnare un incasso"], ["fatt-scartata-sdi", "Fattura scartata"],
  ["cli-nuovo", "Aggiungere un cliente"],
];

/** Ricerca e corsi: nella lezione aperta il testo sta a sinistra, il video e le altre lezioni a destra. Sta in «Guide e video» e nella formazione. */
export default function GuideContenuto() {
  const { ctx, archivio, guide } = useGuideAmmesse();
  const { viste, vista, ultimoCorso, segnaCorso } = useLezioniViste();
  const { salvate } = useGuideSalvate();
  const preferite = salvate.map(id => guide.find(g => g.id === id)).filter((g): g is VoceArchivio => !!g);
  const [sezione, scegliSezione] = useState("Tutto");
  const [ricerca, setRicerca] = useState("");
  const [punto, segnaPunto] = useState<{ id: string; dove: Dove }>();
  // Corso e guida stanno nell'indirizzo: il tasto Indietro torna ai corsi, e il link si può mandare a un collega.
  const [indirizzo, cambiaIndirizzo] = useSearchParams();
  const corsoAperto = indirizzo.get("corso") ?? undefined, guidaAperta = indirizzo.get("guida");
  const aperta = guidaAperta ? guide.find(g => g.id === guidaAperta) : undefined;

  const ruoli = useMemo<Corso[]>(() => percorsiPerRuolo(guide), [guide]);
  const giorni = useMemo<Corso[]>(() => guideDiTuttiIGiorni(guide).map(c => ({ id: c.id, titolo: c.titolo, testo: c.testo, gruppi: [{ guide: c.guide }], lezioni: c.guide })), [guide]);
  const aree = useMemo<Corso[]>(() => raggruppaPerArea(guide).map(a => ({
    id: "area:" + a.titolo, titolo: a.titolo, testo: a.pagine.map(p => p.titolo).join(", "),
    gruppi: a.pagine.map(p => ({ titolo: p.titolo, guide: p.guide })), lezioni: a.pagine.flatMap(p => p.guide),
  })), [guide]);
  const veloci = VELOCI.flatMap(([id, nome]) => { const voce = guide.find(g => g.id === id); return voce ? [{ voce, nome }] : []; });
  const corso = [...ruoli, ...giorni, ...aree].find(c => c.id === corsoAperto);
  const sezioni = ["Tutto", ...(giorni.length ? ["Argomenti"] : []), ...(ruoli.length ? ["Ruoli"] : []), ...(aree.length ? ["Aree"] : [])];
  const attiva = sezioni.includes(sezione) ? sezione : "Tutto";
  const domanda = ricerca.trim();
  const prefisso = normalizza(domanda);
  const suggerite = useMemo(() => {
    if (prefisso.length < 2 || prefisso.length > 32) return [];
    return guide.filter(g => (" " + normalizza(g.titolo)).includes(" " + prefisso)).slice(0, 4);
  }, [guide, prefisso]);
  const cercando = domanda.length >= 3;
  const { esito, segnaAperta, trovati, inArrivo, incompleto } = useRicercaGuide(archivio, guide, domanda);
  const chiedi = esito?.tipo === "nessuna" ? esito.chiedi : undefined;
  const simili = (!esito ? [] : esito.tipo === "trovata" ? [esito.guida, ...esito.altre]
    : esito.tipo === "nessuna" ? esito.vicine : esito.guide) as VoceArchivio[];
  // Se la domanda è incerta bastano tre guide: subito sotto si leggono le frasi trovate dentro.
  const trovate = trovati.length > 0 && esito?.tipo !== "trovata" && esito?.tipo !== "generica" ? simili.slice(0, 3) : simili;

  function naviga(corsoNuovo?: string, lezione?: VoceArchivio) {
    const p = new URLSearchParams(indirizzo);
    if (corsoNuovo) p.set("corso", corsoNuovo); else p.delete("corso");
    if (lezione) p.set("guida", lezione.id); else p.delete("guida");
    cambiaIndirizzo(p);
    window.scrollTo?.({ top: 0, behavior: "instant" });
  }
  const vai = (v?: VoceArchivio, dove?: Dove) => { segnaPunto(v && dove ? { id: v.id, dove } : undefined); naviga(corsoAperto, v); };
  /** Dai risultati della ricerca: fuori dal corso in cui si era. */
  const apriTrovata = (v: VoceArchivio, dove?: Dove) => { segnaAperta(v.id); segnaPunto(dove ? { id: v.id, dove } : undefined); naviga(undefined, v); };
  const entra = (id: string, lezione?: VoceArchivio) => { segnaCorso(id); naviga(id, lezione); };
  const fatte = (c: Corso) => c.lezioni.filter(g => viste.has(g.id)).length;
  // Da riprendere: il corso aperto per ultimo, se ha già lezioni fatte e non è finito.
  const daRiprendere = [...ruoli, ...giorni, ...aree].find(c => c.id === ultimoCorso && fatte(c) > 0 && fatte(c) < c.lezioni.length);
  const prossima = daRiprendere?.lezioni.find(g => !viste.has(g.id));
  const posto = corso && aperta ? corso.lezioni.findIndex(g => g.id === aperta.id) : -1;
  const dopo = posto >= 0 ? corso?.lezioni[posto + 1] : undefined;
  const indietro = (testo: string, fai: () => void) => (
    <button type="button" className="inline-flex min-h-8 items-center gap-1 text-sm underline" onClick={fai}><ArrowLeft aria-hidden className="h-4 w-4" />{testo}</button>
  );

  const scheda = (c: Corso, n: number) => {
    const fatto = fatte(c);
    const video = c.lezioni.filter(g => g.video).length;
    return (
      <SchedaCorso key={c.id} titolo={c.titolo} testo={c.testo} {...copertina(c.id, n)} onApri={() => entra(c.id)}
        avanzamento={(fatto / c.lezioni.length) * 100} invito={fatto === 0 ? "Inizia" : fatto === c.lezioni.length ? "Rivedi" : "Continua"}
        dettagli={<>{c.lezioni.length === 1 ? "1 lezione" : `${c.lezioni.length} lezioni`}{video > 0 && ` · ${video} video`}{tempoCorso(c.lezioni)}{fatto > 0 && ` · ${fatto} fatte`}</>} />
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
                  <span className="min-w-0 flex-1" title={g.titolo}>{g.titoloBreve ?? g.titolo}</span>
                  {g.video && <PlayCircle aria-label="Con video" className="h-4 w-4 shrink-0 text-orange-700 dark:text-orange-300" />}
                </button>
              </li>
            ))}
          </ol>
        </div>
      ))}
    </div>
  );

  const guida = (voce: VoceArchivio, accanto?: React.ReactNode) => archivio && (
    <Guida key={voce.id} voce={voce} archivio={archivio} vicine={guide} apri={vai} chiudi={() => {}} assistenza={ctx?.assistenza} avvia={p => ctx?.avvia(p)} accanto={accanto} dove={punto?.id === voce.id ? punto.dove : undefined} />
  );

  return (
    <div className="space-y-4">
      {(!corso || aperta) && <div className={cn("space-y-3", !aperta && "rounded-2xl bg-[#173962] p-4 text-white sm:p-6")}>
        {!aperta && <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Cosa vuoi fare?</h2>
          <p className="text-sm text-blue-100">Le domande ci aiutano a migliorare le guide. Evita i dati personali.</p>
        </div>}
        <div className="relative text-foreground">
          <Search aria-hidden className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input className="h-12 rounded-xl bg-card pl-11 pr-11 text-base shadow-sm" aria-label="Cerca nelle guide" placeholder="Come registro le ore?" maxLength={150} autoComplete="off"
            value={ricerca} onChange={e => { setRicerca(e.target.value); if (corsoAperto || guidaAperta) naviga(); }} />
          {ricerca && <button type="button" aria-label="Cancella la ricerca" className="absolute right-1 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-lg hover:bg-muted" onClick={() => { setRicerca(""); if (corsoAperto || guidaAperta) naviga(); }}><X aria-hidden className="h-4 w-4" /></button>}
        </div>
        {!aperta && !chiedi && suggerite.length > 0 && (
          <div className="flex flex-wrap gap-2" role="group" aria-label="Suggerimenti rapidi">
            {suggerite.map(g => <button key={g.id} type="button" className="rounded-lg border border-white/30 px-3 py-2 text-left text-sm hover:bg-white/15"
              onClick={() => apriTrovata(g)}>↗ {g.titoloBreve ?? g.titolo}</button>)}
          </div>
        )}
        {!ricerca && !corso && !aperta && veloci.length > 0 && (
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Scorciatoie">
            {veloci.map(({ voce, nome }) => <button key={voce.id} type="button" onClick={() => apriTrovata(voce)} className="min-h-10 rounded-lg border border-white/25 max-sm:last:odd:col-span-2 bg-white/10 px-3 py-1 text-sm font-medium hover:bg-white/20 focus-visible:ring-2 focus-visible:ring-white">{nome}</button>)}
          </div>
        )}
      </div>}

      {archivio === undefined && <p role="status">Carico le guide…</p>}
      {archivio === null && <p role="alert">Impossibile caricare le guide. Controlla la connessione e ricarica la pagina.</p>}

      {archivio && ((guidaAperta && !aperta) || (corsoAperto && !corso) || (corso && aperta && posto < 0)) ? (
        <div role="status" className="space-y-2">
          <p>Il link non è disponibile per il tuo profilo o il contenuto è cambiato.</p>
          {indietro("Tutte le guide", () => naviga())}
        </div>
      ) : archivio && (corso ? (
        <div className="space-y-3">
          {indietro(aperta ? "Tutte le lezioni del corso" : "Tutti i corsi", () => aperta ? vai(undefined) : naviga())}
          {aperta && <header className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-orange-200 bg-orange-50 px-4 py-3 text-stone-950 dark:border-stone-700 dark:bg-stone-900 dark:text-stone-50">
            <h2 className="text-base font-bold">{corso.titolo}</h2>
            <p className="text-sm">{fatte(corso) === 1 ? "1 lezione fatta" : `${fatte(corso)} lezioni fatte`} su {corso.lezioni.length}</p>
            <Progress value={(fatte(corso) / corso.lezioni.length) * 100} aria-label="Avanzamento nel corso" className="h-2 min-w-32 flex-1 bg-orange-200 dark:bg-stone-700" indicatorClassName="bg-orange-700 dark:bg-orange-400" />
          </header>}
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
          ) : <CatalogoLezioni archivio={archivio} key={corso.id} corso={corso} viste={viste} apri={vai}
            cercaOvunque={q => { setRicerca(q); naviga(); }} />}
        </div>
      ) : aperta ? (
        <div className="space-y-3">{indietro(cercando ? "Torna ai risultati" : "Tutte le guide", () => vai(undefined))}{guida(aperta)}</div>
      ) : cercando ? (
        <div className="space-y-5" aria-live="polite">
          {incompleto && <p role="alert">Alcuni testi non sono disponibili. Riprova tra poco.</p>}
          {chiedi && <p role="status" className="text-sm">{chiedi}</p>}
          {esito?.tipo === "nessuna" && !chiedi && !inArrivo && trovate.length > 0 && <p role="status" className="text-sm">Non ho trovato una risposta precisa. Queste guide trattano argomenti simili.</p>}
          {/* Se nessuna guida risponde da sola, la frase trovata nel testo viene prima delle guide vicine. */}
          {esito?.tipo === "nessuna" && !chiedi && <DentroLeGuide trovati={trovati} domanda={domanda} apri={apriTrovata} inArrivo={inArrivo} />}
          {trovate.length > 0 && <RisultatiGuide titolo={esito?.tipo === "nessuna" ? "Guide vicine" : esito?.tipo === "generica" ? "Cosa ti serve di preciso?" : "Guide"} guide={trovate} domanda={domanda} apri={v => apriTrovata(v)} />}
          {esito?.tipo !== "nessuna" && <DentroLeGuide trovati={trovati} domanda={domanda} apri={apriTrovata} inArrivo={inArrivo} />}
          {!trovate.length && (chiedi || (!trovati.length && !inArrivo)) && (
            <div className="space-y-2 text-sm">
              {!chiedi && !incompleto && <p role="status">Non ho trovato una guida per questa ricerca. Prova con il nome della schermata e il comando che cerchi.</p>}
              {ctx?.assistenza && <Button type="button" variant="outline" onClick={ctx.assistenza}>Chiedi all’assistenza</Button>}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-6">
          {preferite.length > 0 && <section aria-label="Guide salvate" className="rounded-xl border bg-card p-4">
            <h2 className="flex items-center gap-2 font-semibold"><Bookmark aria-hidden className="h-4 w-4 text-orange-600" />Guide salvate</h2>
            <p className="text-sm text-muted-foreground">Le ritrovi in questo browser con lo stesso profilo e la stessa azienda.</p>
            <ul className="mt-2 max-h-60 divide-y overflow-auto">{preferite.map(g => <li key={g.id}>
              <button type="button" className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm hover:underline" onClick={() => apriTrovata(g)}>
                {g.titoloBreve ?? g.titolo}<ArrowRight aria-hidden className="h-4 w-4 shrink-0" />
              </button></li>)}</ul>
          </section>}
          {daRiprendere && prossima && (
            <section aria-label="Riprendi da dove eri" className="space-y-2 rounded-2xl border bg-card p-4 text-card-foreground sm:p-5">
              <p className="text-xs text-stone-600 dark:text-stone-300">Su questo dispositivo · lezione {daRiprendere.lezioni.indexOf(prossima) + 1} di {daRiprendere.lezioni.length}</p>
              <h2 className="text-lg font-bold">{daRiprendere.titolo}</h2>
              <p className="text-sm text-muted-foreground">Prossima lezione · {prossima.titoloBreve ?? prossima.titolo}</p>
              <Progress value={(fatte(daRiprendere) / daRiprendere.lezioni.length) * 100} aria-label="Avanzamento del corso da riprendere" className="h-2 max-w-md bg-stone-200 dark:bg-stone-700" indicatorClassName="bg-orange-700 dark:bg-orange-400" />
              <Button type="button" className="bg-orange-700 text-white hover:bg-orange-800" onClick={() => entra(daRiprendere.id, prossima)}>Riprendi il corso<ArrowRight aria-hidden className="ml-1.5 h-4 w-4" /></Button>
            </section>
          )}
          {!aree.length && <p className="text-sm">Per questo profilo non ci sono ancora guide.</p>}
          {sezioni.length > 2 && <nav aria-label="Sfoglia le guide" className="flex flex-wrap gap-1 border-b">
            {sezioni.map(nome => <button key={nome} type="button" aria-pressed={attiva === nome} onClick={() => scegliSezione(nome)}
              className={cn("min-h-11 border-b-2 px-2 text-sm font-semibold sm:px-3", attiva === nome ? "border-orange-600 text-orange-800 dark:text-orange-300" : "border-transparent text-muted-foreground hover:text-foreground")}>{nome}</button>)}
          </nav>}
          {giorni.length > 0 && (attiva === "Tutto" || attiva === "Argomenti") && (
            <section aria-label="I lavori di tutti i giorni">
              <h2 className="mb-3 text-lg font-bold">I lavori di tutti i giorni</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{giorni.map(scheda)}</div>
            </section>
          )}
          {ruoli.length > 0 && (attiva === "Tutto" || attiva === "Ruoli") && (
            <section aria-label="Percorsi per ruolo" className="space-y-2">
              <h2 className="text-lg font-bold">Parti dal tuo ruolo</h2>
              <p className="text-sm text-muted-foreground">Le lezioni che ti servono per prime, in ordine. Trovi i corsi assegnati dall’azienda in «La mia formazione».</p>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">{ruoli.map(c => {
                const Icona = ({"ruolo-titolare": Landmark, "ruolo-operaio": HardHat, "ruolo-amministrazione": Calculator, "ruolo-tecnico": Ruler} as Record<string, typeof HardHat>)[c.id] ?? BriefcaseBusiness;
                const fatteQui = fatte(c);
                return <button key={c.id} type="button" aria-label={c.titolo + " · " + fatteQui + "/" + c.lezioni.length}
                  className="group flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 text-left shadow-sm hover:border-orange-500 focus-visible:ring-2 focus-visible:ring-primary" onClick={() => entra(c.id)}>
                  <span className="flex w-full items-center justify-between"><Icona className="h-6 w-6 text-orange-700 dark:text-orange-300" aria-hidden /><ArrowRight aria-hidden className="h-4 w-4 text-muted-foreground group-hover:text-orange-700 dark:group-hover:text-orange-300" /></span>
                  <span className="font-semibold [overflow-wrap:anywhere]">{c.titolo}</span>
                  <span className="mb-2 text-sm leading-5 text-muted-foreground">{c.testo}</span>
                  <span className="mt-auto text-xs font-medium">{fatteQui} di {c.lezioni.length} lezioni</span>
                  <span className="h-1.5 w-full overflow-hidden rounded bg-muted" aria-hidden><span className="block h-full bg-orange-600" style={{width: (100*fatteQui/c.lezioni.length)+"%"}} /></span>
                </button>;
              })}</div>
            </section>
          )}
          {aree.length > 0 && (attiva === "Tutto" || attiva === "Aree") && (
            <section aria-label="Pagina per pagina">
              <h2 className="mb-3 text-lg font-bold">Tutte le guide per area</h2>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{aree.map(scheda)}</div>
            </section>
          )}
        </div>
      ))}
    </div>
  );
}
