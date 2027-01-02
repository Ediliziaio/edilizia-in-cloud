import { silvioInternoAuthorization } from "@/lib/authorization/chatSilvioAccess";
import { areaAssistita } from "@/lib/silvio/controlliPagina";
import { MousePointerClick } from "lucide-react";
import { useGuideSalvate } from "./useGuideSalvate";
import { useRicercaGuide } from "./useRicercaGuide";
import { useElencoGuide } from "./useGuideAmmesse";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { ArrowLeft, ArrowRight, Bookmark, Check, ChevronRight, Link2, Play } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { apribile, caricaArchivio, type Archivio, type DettaglioGuida, type VoceArchivio } from "@/lib/guide/archivio";
import { guideDiTuttiIGiorni } from "@/lib/guide/categorie";
import { haPuntatore, type Procedura } from "./ancore";
import { guideDellaPagina } from "./dellaPagina";
import { GiudizioGuida } from "./MetricheGuide";
import { useIndirizzoVideo, VideoGuida } from "./VideoGuida";
import { useSchermate } from "./useSchermate";
import { PassiGuida } from "./PassiGuida";
import { DentroLeGuide } from "./Risultati";
import type { Dove } from "@/lib/guide/passaggi";
import { useMetricheGuide } from "./statisticheGuide";

type Props = {
  ricerca: string; vociMenu: string[]; chiudi: () => void; assistenza?: () => void; avvia: (p: Procedura) => void;
  /** Le altre guide: dice loro se qui c'è già una risposta. */
  children: (trovata: boolean) => ReactNode;
};

function Blocco({ titolo, children }: { titolo: string; children?: ReactNode }) {
  return children ? <p><strong>{titolo}</strong> {children}</p> : null;
}

/** Il punto in cui si arriva dalla ricerca. */
const TROVATO = "scroll-mt-24 data-[trovato=si]:ring-2 data-[trovato=si]:ring-orange-500 data-[trovato=si]:ring-offset-2";

/** L'indirizzo della guida, da mandare a un collega. */
function CopiaLink({ id }: { id: string }) {
  const [copiato, segna] = useState(false);
  if (!navigator.clipboard) return null;
  return (
    <button type="button" className="inline-flex min-h-8 shrink-0 items-center gap-1 text-xs font-medium text-foreground hover:underline"
      onClick={() => void navigator.clipboard.writeText(`${window.location.origin}/azienda/guide?guida=${encodeURIComponent(id)}`).then(() => segna(true), () => segna(false))}>
      {copiato ? <Check aria-hidden className="h-3.5 w-3.5" /> : <Link2 aria-hidden className="h-3.5 w-3.5" />}{copiato ? "Link copiato" : "Copia il link"}
    </button>
  );
}

/** Una parte richiusa: si apre solo se serve. */
function Richiusa({ titolo, dove, children }: { titolo: string; dove?: Dove; children: ReactNode }) {
  return <details data-dove={dove} className={"rounded-md border px-3 py-2 " + TROVATO}><summary className="cursor-pointer font-medium">{titolo}</summary><div className="mt-2 space-y-2">{children}</div></details>;
}

/** Largo abbastanza: testo a sinistra e video a destra. Stretto (telefono, pannello «Guide»): video e poi passi. */
const LARGO = {
  griglia: "flex flex-col gap-3 [@container(min-width:56rem)]:grid [@container(min-width:56rem)]:items-start [@container(min-width:56rem)]:gap-6",
  lato: "contents [@container(min-width:56rem)]:sticky [@container(min-width:56rem)]:top-3 [@container(min-width:56rem)]:col-start-2 [@container(min-width:56rem)]:row-start-1 [@container(min-width:56rem)]:flex [@container(min-width:56rem)]:max-h-[calc(100dvh-6rem)] [@container(min-width:56rem)]:flex-col [@container(min-width:56rem)]:gap-3 [@container(min-width:56rem)]:overflow-y-auto",
  testo: "order-2 min-w-0 space-y-4 leading-relaxed rounded-xl border bg-card p-3 [@container(min-width:56rem)]:col-start-1 [@container(min-width:56rem)]:row-start-1 [@container(min-width:56rem)]:p-5",
};

// Un cambio di identità deve smontare anche i lettori delle guide collegate
// e annullare eventuali richieste ancora in volo.
export function Guida(props: Parameters<typeof GuidaProfilo>[0]) {
  const { user, effectiveCompany } = useAuth();
  return <GuidaProfilo key={JSON.stringify([user?.id, effectiveCompany?.id, props.voce.id])} {...props} />;
}

function GuidaProfilo({ voce, archivio, vicine, apri, chiudi, assistenza, avvia, accanto, dove }: {
  /** Dalla ricerca: la guida si apre su quel punto. */
  dove?: Dove;
  voce: VoceArchivio; archivio: Archivio; vicine: VoceArchivio[]; apri: (v: VoceArchivio) => void;
  /** Quello che sta nella colonna del video, sotto i pulsanti: in un corso, le altre lezioni. */
  accanto?: ReactNode;
} & Pick<Props, "chiudi" | "assistenza" | "avvia">) {
  const preferiti = useGuideSalvate();
  const salvata = preferiti.salvate.includes(voce.id);
  const [letta, leggi] = useState<{ id: string; d?: DettaglioGuida }>();
  const [tentativo, riprova] = useState(0);
  const permessi = usePermissions();
  const { isAdmin } = permessi;
  const tour = !permessi.isLoading && !permessi.loadError && silvioInternoAuthorization(permessi).apri
    && apribile(voce.percorso) && voce.percorso.startsWith("/azienda/") && areaAssistita(voce.percorso.split(/[?#]/)[0])
    && !/^\/azienda\/documenti\/nuovo(?:[/?#]|$)/.test(voce.percorso);
  const { isMobile } = useVociImpostazioni();
  useEffect(() => {
    let vivo = true;
    archivio.dettaglio(voce).then(d => vivo && leggi({ id: voce.id, d }), () => vivo && leggi({ id: voce.id }));
    return () => { vivo = false; };
  }, [archivio, voce, tentativo]);
  const d = letta?.id === voce.id ? letta.d : undefined;
  const video = useIndirizzoVideo(d?.video);
  const schermate = useSchermate(video.url, d?.schermate, d?.video);
  const immagini = Object.fromEntries(Object.entries(d?.immagini ?? {}).filter(([, fonte]) =>
    typeof fonte === "string" || vicine.some(g => g.id === fonte[0] && g.verificata && g.video)));
  const { user, effectiveCompany } = useAuth();
  const lettore = useRef<HTMLVideoElement>(null);
  function vaiAlVideo(secondo: number) {
    const v = lettore.current;
    if (!v) return;
    v.currentTime = Math.max(0, secondo - 2); // due secondi prima: si vede arrivare il puntatore
    v.scrollIntoView?.({ block: "nearest", behavior: "smooth" });
    void v.play()?.catch(() => { /* il browser può voler un altro tocco: il video è già al punto */ });
  }
  const foglio = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!d || !dove) return;
    const punto = foglio.current?.querySelector<HTMLElement>(`[data-dove="${dove}"]`);
    if (!punto) return;
    if (punto instanceof HTMLDetailsElement) punto.open = true;
    punto.dataset.trovato = "si";
    // Subito e non «morbido»: le schermate che arrivano allungano la pagina e lo scorrimento animato si perderebbe.
    const vai = () => punto.scrollIntoView?.({ block: "center", behavior: "instant" });
    vai();
    // Finché le schermate si caricano il punto resta in vista; al primo gesto si lascia fare a chi legge.
    const misura = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(vai);
    if (foglio.current) misura?.observe(foglio.current);
    const gesti = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
    const lascia = () => { misura?.disconnect(); gesti.forEach(g => window.removeEventListener(g, lascia)); };
    gesti.forEach(g => window.addEventListener(g, lascia, { passive: true }));
    return () => { lascia(); delete punto.dataset.trovato; };
  }, [d, dove]);
  const correlate = (d?.correlate ?? []).flatMap(id => vicine.filter(v => v.id === id)).slice(0, 4);
  return (
    <article ref={foglio} className="space-y-3 text-sm [container-type:inline-size] [overflow-wrap:anywhere]" aria-label={voce.titolo}>
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h3 className="flex-[1_1_32rem] text-xl font-bold leading-snug">{voce.titolo}</h3>
        <div className="flex flex-wrap items-center gap-x-4">
          {d?.percorsoMenu && <p className="text-xs text-muted-foreground">{d.percorsoMenu}</p>}
          <CopiaLink id={voce.id} />
          {preferiti.disponibile && <button type="button" aria-pressed={salvata} onClick={() => preferiti.cambia(voce.id)}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-muted aria-pressed:bg-orange-100 aria-pressed:text-orange-950">
            <Bookmark aria-hidden className="h-4 w-4" fill={salvata ? "currentColor" : "none"} />
            {salvata ? "Salvata su questo dispositivo" : "Salva guida"}
          </button>}
          {preferiti.errore && <p role="alert">Non riesco ad aggiornare i preferiti. Copia il link per ritrovare la guida.</p>}
        </div>
        {!voce.verificata && <p className="text-xs font-medium text-amber-700">Da verificare nell’app: non visibile ai clienti</p>}
      </header>
      {letta?.id !== voce.id && <p role="status">Apro la guida…</p>}
      {letta?.id === voce.id && !d && <p role="alert">La guida non si è aperta. <button type="button" className="underline" onClick={() => { leggi(undefined); riprova(n => n + 1); }}>Riprova</button></p>}
      {d && <div className={LARGO.griglia + (d.video
        ? " [@container(min-width:56rem)]:grid-cols-[minmax(0,1fr)_minmax(0,1.12fr)]"
        : " [@container(min-width:56rem)]:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]")}>
        <div className={LARGO.lato}>
          <div className="order-1 space-y-3">
            {d.video && d.notaVideo && <p className="rounded-lg border bg-muted/40 p-3 text-sm"><strong>Nel video</strong> {d.notaVideo}</p>}
            {d.video && <VideoGuida key={d.video} {...video} titolo={voce.titolo} lettore={lettore} />}
            {tour && <Link to={voce.percorso} state={{ tourSezione: true }} onClick={chiudi}
              className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-orange-300 bg-orange-50 px-3 py-2 font-semibold text-orange-900 hover:bg-orange-100">
              <MousePointerClick aria-hidden className="size-4" />Guidami nella pagina
            </Link>}
            {apribile(voce.percorso) && (
              <Link to={voce.percorso} onClick={chiudi} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground">
                Apri la pagina<ArrowRight aria-hidden className="h-4 w-4" />
              </Link>
            )}
            {isAdmin && !isMobile && haPuntatore(voce.id) && (
              <button type="button" className="flex min-h-10 w-full items-center justify-center gap-2 rounded-lg border px-3 py-2 font-medium hover:bg-muted" onClick={() => avvia({
                numero: Number(voce.id), percorso: voce.percorso, titolo: voce.titolo, passi: d.passi, attenzione: d.attenzione ?? "", verifica: d.verifica ?? "",
              })}><Play aria-hidden className="h-4 w-4" />Guidami sullo schermo</button>
            )}
          </div>
          <div className="order-3 space-y-3">
            {accanto}
            {correlate.length > 0 && <Scelte titolo="Guide collegate" guide={correlate} apri={apri} />}
            <GiudizioGuida numeroPassi={d.passi.length} key={voce.id} guida={voce.id} assistenza={assistenza} />
          </div>
        </div>
        <div className={LARGO.testo}>
          {!d.risposta && d.verifica && d.passi.length >= 5 && !dove && <div className="rounded-lg border-l-4 border-emerald-600 bg-emerald-50 p-3 text-sm text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100">
            <details><summary className="cursor-pointer font-medium underline">Quale risultato vedrò dopo i {d.passi.length} passaggi?</summary>{d.verifica}</details>
          </div>}
          {d.risposta && <p data-dove="risposta" className={"rounded-md text-base " + TROVATO}>{d.risposta}</p>}
          {d.requisiti && <p data-dove="requisiti" className={"rounded-lg bg-muted px-3 py-2.5 text-foreground " + TROVATO}><strong>Prima di iniziare</strong> {d.requisiti}</p>}
          {d.attenzione && <p data-dove="attenzione" className={"rounded-md border-l-4 border-orange-500 bg-orange-50 px-3 py-2 dark:bg-orange-500/10 " + TROVATO}><strong>Attenzione</strong> {d.attenzione}</p>}
          {schermate.errore && <p role="status" className="text-sm text-muted-foreground">
            Alcune schermate non si sono caricate. <button type="button" className="underline" onClick={video.riprova}>Riprova</button>
          </p>}
          <PassiGuida noteSchermate={d.noteSchermate} immagini={immagini} erroreFoto={!!schermate.errore || video.errore} key={"passi-" + voce.id} passi={d.passi} momenti={d.schermate} foto={schermate.foto}
            chiave={`eic-passi:${user?.id ?? ""}:${effectiveCompany?.id ?? ""}:${voce.id}`} vaiAlVideo={d.video && video.url ? vaiAlVideo : undefined} />
          {d.verifica && <p data-dove="verifica" className={"rounded-lg bg-emerald-50 px-3 py-2.5 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200 " + TROVATO}><strong>Come sai che è riuscito</strong> {d.verifica}</p>}
          <div className="space-y-2">
            {(d.esempio || d.campi || d.effetti || d.correzione || d.dopo) && <Richiusa titolo="Per saperne di più" dove="altro">
              <Blocco titolo="Esempio">{d.esempio}</Blocco>
              <Blocco titolo="Campi e scelte">{d.campi}</Blocco>
              <Blocco titolo="Cosa cambia">{d.effetti}</Blocco>
              <Blocco titolo="Come correggere">{d.correzione}</Blocco>
              <Blocco titolo="E adesso">{d.dopo}</Blocco>
            </Richiusa>}
            {[...d.errori, ...d.faq].map(([q, a], i) => <Richiusa key={q + i} titolo={q} dove={`domanda-${i}`}><p>{a}</p></Richiusa>)}
          </div>
        </div>
      </div>}
    </article>
  );
}

export function Scelte({ titolo, guide, apri }: { titolo: string; guide: VoceArchivio[]; apri: (v: VoceArchivio) => void }) {
  return (
    <section aria-label={titolo}>
      <h3 className="mb-2 text-sm font-semibold">{titolo}</h3>
      <div className="divide-y rounded-xl border">
        {guide.map(g => (
          <button key={g.id} type="button" onClick={() => apri(g)} className="flex w-full items-center gap-2 rounded-lg p-3 text-left text-sm hover:bg-muted">
            <span className="flex-1 font-medium">{g.titolo}</span>{g.video && <Play aria-label="Con video" className="h-3.5 w-3.5 shrink-0 text-primary" />}<ChevronRight aria-hidden className="h-4 w-4" />
          </button>
        ))}
      </div>
    </section>
  );
}

export default function RisposteGuide({ ricerca, vociMenu, chiudi, assistenza, avvia, children }: Props) {
  const metriche = useMetricheGuide();
  const [archivio, imposta] = useState<Archivio | null>();
  const [scelta, scegli] = useState<{ domanda: string; voce: VoceArchivio; dove?: Dove }>();
  useEffect(() => {
    let vivo = true;
    caricaArchivio().then(a => vivo && imposta(a), () => vivo && imposta(null));
    return () => { vivo = false; };
  }, []);

  const guide = useElencoGuide(archivio, vociMenu);
  const domanda = ricerca.trim();
  // L'indice si costruisce alla prima ricerca, non all'apertura del pannello.
  const cercando = domanda.length >= 3;
  const { esito, segnaAperta, trovati, inArrivo, incompleto } = useRicercaGuide(archivio, guide, domanda);

  const { pathname, search } = useLocation();
  // La guida aperta vale per la domanda fatta, o per la pagina in cui si è se non si è chiesto niente.
  const chiave = cercando ? domanda : pathname + search;
  const apri = (voce: VoceArchivio, dove?: Dove) => { metriche?.registra("apertura"); if (cercando) segnaAperta(voce.id); scegli({ domanda: chiave, voce, dove }); };
  const aperta = scelta?.domanda === chiave ? guide.find(g => g.id === scelta.voce.id) : undefined;
  if (!archivio) return <>{archivio === null && <p role="alert">Non riesco a caricare le guide. Chiudi e riapri il pannello.</p>}{children(false)}</>;
  const comuni = { archivio, vicine: guide, apri, chiudi, assistenza, avvia };
  const indietro = (testo: string) => (
    <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={() => scegli(undefined)}><ArrowLeft aria-hidden className="h-4 w-4" />{testo}</button>
  );

  // Prima i lavori di tutti i giorni («come faccio una fattura»), poi le altre guide della pagina.
  const dellaPaginaAperta = () => {
    const principali = new Set(guideDiTuttiIGiorni(guide).flatMap(c => c.guide));
    return guideDellaPagina([...principali, ...guide.filter(g => !principali.has(g))], pathname + search);
  };

  if (!cercando || !esito) {
    const qui = domanda ? [] : dellaPaginaAperta();
    return <>
      {qui.length > 0 && <div className="mb-6 space-y-4">
        {aperta ? <>{indietro("Torna alle guide di questa pagina")}<Guida voce={aperta} {...comuni} /></>
          : <Scelte titolo="Per questa pagina" guide={qui} apri={apri} />}
      </div>}
      {children(false)}
    </>;
  }
  const tutte = (g: unknown[]) => g as VoceArchivio[];
  // Se prima va fatta una domanda, le frasi trovate dentro le guide confonderebbero.
  const chiedi = esito.tipo === "nessuna" ? esito.chiedi : undefined;
  const frasi = !chiedi && trovati.length > 0, cercoDentro = !chiedi && inArrivo;
  // Niente di vicino, o solo «non funziona»: si parte da dove si trova la persona, dicendolo.
  const ripiego = esito.tipo === "nessuna" && !esito.vicine.length && !frasi && !cercoDentro && (!chiedi || chiedi.startsWith("Che cosa stavi facendo")) ? dellaPaginaAperta() : [];

  return <>
    <div className="mb-6 space-y-4" aria-live="polite">
      {aperta ? <>
        {indietro("Torna ai risultati")}
        <Guida key={aperta.id} voce={aperta} dove={scelta?.dove} {...comuni} />
      </> : esito.tipo === "trovata" ? <>
        <Guida voce={esito.guida as VoceArchivio} {...comuni} />
        {esito.altre.length > 0 && <Scelte titolo="Non è questo? Forse cercavi" guide={tutte(esito.altre)} apri={apri} />}
      </> : esito.tipo === "scegli" ? <Scelte titolo="Quale di queste ti serve?" guide={tutte(esito.guide)} apri={apri} />
        : esito.tipo === "generica" ? <Scelte titolo="Cosa ti succede di preciso?" guide={tutte(esito.guide)} apri={apri} />
          : esito.chiedi || (esito.vicine.length === 0 && !frasi) ? <>
            {(esito.chiedi || !cercoDentro) && <p className="text-sm" role="status">{esito.chiedi ?? `Non ho una guida per questa domanda. Prova a dirlo con altre parole${assistenza ? " o apri l’assistenza" : ""}.`}</p>}
            {esito.vicine.length > 0 && <Scelte titolo="Intanto possono servirti" guide={tutte(esito.vicine)} apri={apri} />}
            {ripiego.length > 0 && <Scelte titolo="Intanto, le guide di questa pagina" guide={ripiego} apri={apri} />}
          </> : esito.vicine.length > 0 && <>
            <p className="text-sm" role="status">Non ho una guida precisa per questa domanda. {frasi ? "Guarda le frasi trovate qui sotto" : "Prova a dirlo con altre parole"}{assistenza ? " o apri l’assistenza" : ""}.</p>
            <Scelte titolo="Le più vicine" guide={tutte(esito.vicine)} apri={apri} />
          </>}
      {incompleto && <p role="alert">Alcuni testi non sono disponibili. Riprova tra poco.</p>}
      {!aperta && !chiedi && <DentroLeGuide trovati={trovati} domanda={domanda} apri={apri} inArrivo={inArrivo} />}
    </div>
    {children(esito.tipo !== "nessuna" || esito.vicine.length > 0 || frasi || ripiego.length > 0 || Boolean(esito.chiedi))}
  </>;
}
