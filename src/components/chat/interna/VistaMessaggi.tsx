/**
 * La colonna dei messaggi. Si apre sul primo non letto, o in fondo; mentre si legge più su i messaggi nuovi si contano senza
 * spostare la pagina; «letto» si dice solo quando il fondo è davvero sotto gli occhi.
 */
import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { format, isToday, isYesterday } from "date-fns";
import { ArrowDown, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { componiFlusso, dopoDi, primoNonLetto, PAUSA_GRUPPO_MS } from "@/lib/chat/flussoMessaggi";
import type { MessaggioInUscita } from "@/lib/chat/postaInUscita";
import { dateFnsCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { Messaggio, MessaggioInViaggio, type AzioniMessaggio } from "./Messaggio";
import { profileName, type Message, type Profile } from "./tipi";

/** Entro questa distanza dal fondo si è «in fondo». */
const VICINO_AL_FONDO = 80;

export interface VistaMessaggiProps {
  messaggi: Message[];
  /** La prima lettura fresca è arrivata: prima non si sa quali siano i nuovi. */
  pronti: boolean;
  errore: boolean;
  onRiprova: () => void;
  altriPrima: boolean;
  caricaPrima: () => void;
  caricandoPrima: boolean;
  inUscita: MessaggioInUscita[];
  onRiprovaInvio: (id: string) => void;
  onEliminaInvio: (id: string) => void;
  io?: string;
  profili: Map<string, Profile>;
  nomi: string[];
  aDue: boolean;
  /** L'ultima lettura di chi guarda, com'è adesso. */
  ultimaLettura: string | null | undefined;
  /** La conversazione è sullo schermo e la persona la sta usando (non l'ha aperta il programma). */
  siLegge: boolean;
  onLetto: (finoA: string) => void;
  citati: Map<string, Message>;
  evidenziato: string | null;
  puoSegnareTutti: boolean;
  mostraCosti: boolean;
  azioni: AzioniMessaggio;
  vuota: ReactNode;
  coda?: ReactNode;
}

export const VistaMessaggi = memo(function VistaMessaggi(p: VistaMessaggiProps) {
  const t = useT();
  const { messaggi, inUscita, io, siLegge, onLetto, ultimaLettura } = p;
  const contenitore = useRef<HTMLDivElement>(null);
  const [aperta, setAperta] = useState(false);
  const [inFondo, setInFondo] = useState(true);
  const inFondoRef = useRef(true);
  /** L'ultimo messaggio passato sotto gli occhi: quelli dopo sono «nuovi». */
  const [vistoFino, setVistoFino] = useState<string | null>(null);
  /** Il segno «Nuovi messaggi» si decide aprendo e non si muove più. */
  const [segno, setSegno] = useState<string | null>(null);
  const ancora = useRef<{ id: string; alto: number } | null>(null);
  const visibileDocumento = useDocumentoVisibile();

  const segnaPosizione = useCallback(() => {
    const el = contenitore.current;
    if (!el) return;
    const fondo = el.scrollHeight - el.scrollTop - el.clientHeight <= VICINO_AL_FONDO;
    inFondoRef.current = fondo;
    setInFondo(fondo);
  }, []);
  const vaiInFondo = useCallback((dolce = false) => {
    const el = contenitore.current;
    if (!el) return;
    if (dolce && typeof el.scrollTo === "function") el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    else el.scrollTop = el.scrollHeight;
    inFondoRef.current = true;
    setInFondo(true);
  }, []);

  const primo = messaggi[0]?.id ?? null;
  const ultimo = messaggi[messaggi.length - 1]?.id ?? null;
  const ultimoInUscita = inUscita[inUscita.length - 1]?.id ?? null;
  const inUscitaPrima = useRef(ultimoInUscita);

  useLayoutEffect(() => {
    const el = contenitore.current;
    if (!el || !p.pronti) return;
    const ricordaAncora = () => {
      const nodo = primo ? document.getElementById(`msg-${primo}`) : null;
      ancora.current = nodo && primo ? { id: primo, alto: nodo.offsetTop } : null;
    };
    if (!aperta) {
      const nuovo = primoNonLetto(messaggi, ultimaLettura, io);
      // eslint-disable-next-line react-hooks/set-state-in-effect -- la posizione si decide sui messaggi già disegnati
      setSegno(nuovo);
      setAperta(true);
      const nodo = nuovo ? document.getElementById(`msg-${nuovo}`) : null;
      if (nodo) {
        const i = messaggi.findIndex((m) => m.id === nuovo);
        setVistoFino(messaggi[i - 1]?.id ?? null);
        el.scrollTop = Math.max(0, nodo.offsetTop - 72);
        segnaPosizione();
      } else vaiInFondo();
      ricordaAncora();
      return;
    }
    if (ultimoInUscita && ultimoInUscita !== inUscitaPrima.current) vaiInFondo();
    else if (ancora.current && ancora.current.id !== primo) {
      // Sono arrivati i messaggi precedenti: quello che si leggeva resta dov'era.
      const nodo = document.getElementById(`msg-${ancora.current.id}`);
      if (nodo) el.scrollTop += nodo.offsetTop - ancora.current.alto;
    } else if (inFondoRef.current) vaiInFondo();
    inUscitaPrima.current = ultimoInUscita;
    ricordaAncora();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo quando cambia l'elenco, non a ogni lettura segnata
  }, [p.pronti, primo, ultimo, messaggi.length, ultimoInUscita, inUscita.length, aperta, p.coda]);

  // Tastiera del telefono, campo che cresce, colonna che si apre: chi era in fondo ci resta.
  useEffect(() => {
    const el = contenitore.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const osserva = new ResizeObserver(() => { if (inFondoRef.current) el.scrollTop = el.scrollHeight; });
    osserva.observe(el);
    if (el.firstElementChild) osserva.observe(el.firstElementChild);
    return () => osserva.disconnect();
  }, [aperta]);

  const sottoGliOcchi = aperta && inFondo && siLegge && visibileDocumento;
  useEffect(() => {
    if (!aperta || !inFondo || !ultimo || !visibileDocumento) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- segue lo scorrimento, che non è di React
    setVistoFino(ultimo);
  }, [aperta, inFondo, ultimo, visibileDocumento]);
  useEffect(() => {
    if (!sottoGliOcchi || messaggi.length === 0) return;
    // Si scrive solo se c'è qualcosa di un collega dopo l'ultima lettura.
    if (!messaggi.some((m) => m.sender_id !== io && dopoDi(m.created_at, ultimaLettura))) return;
    onLetto(messaggi[messaggi.length - 1].created_at);
  }, [sottoGliOcchi, messaggi, io, ultimaLettura, onLetto]);

  const { altriPrima, caricaPrima, caricandoPrima } = p;
  const scorri = useCallback(() => {
    segnaPosizione();
    const el = contenitore.current;
    if (el && el.scrollTop < 200 && altriPrima && !caricandoPrima) caricaPrima();
  }, [segnaPosizione, altriPrima, caricaPrima, caricandoPrima]);

  const righe = useMemo(() => componiFlusso(messaggi, segno), [messaggi, segno]);
  const daVedere = useMemo(() => {
    if (inFondo) return 0;
    const da = vistoFino ? messaggi.findIndex((m) => m.id === vistoFino) + 1 : 0;
    return messaggi.slice(da).filter((m) => m.sender_id !== io).length;
  }, [inFondo, vistoFino, messaggi, io]);

  const giorno = (iso: string) => {
    const d = new Date(iso);
    return isToday(d) ? t("Oggi") : isYesterday(d) ? t("Ieri") : format(d, d.getFullYear() === new Date().getFullYear() ? "EEEE d MMMM" : "d MMMM yyyy", { locale: dateFnsCampo() });
  };

  return (
    <div className="relative min-h-0 flex-1">
      <div ref={contenitore} onScroll={scorri} role="log" aria-label={t("Messaggi")} aria-live="polite" tabIndex={-1}
        className="h-full overflow-y-auto overscroll-contain bg-slate-50 px-3 outline-none [overflow-anchor:none] md:px-5">
        <div className="mx-auto flex min-h-full max-w-4xl flex-col justify-end py-3">
          {p.errore && messaggi.length === 0 ? (
            <div role="alert" className="m-auto text-center">
              <p className="mb-3 text-sm">{t("Errore nel caricamento.")}</p>
              <Button variant="outline" size="sm" onClick={p.onRiprova}>{t("Riprova")}</Button>
            </div>
          ) : !p.pronti ? (
            <Loader2 role="status" aria-label={t("Caricamento…")} className="m-auto h-6 w-6 animate-spin text-muted-foreground" />
          ) : messaggi.length === 0 && inUscita.length === 0 ? (
            <>{p.vuota}{p.coda}</>
          ) : (
            <>
              {altriPrima && (
                <div className="flex h-10 shrink-0 items-center justify-center">
                  <Button type="button" variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={caricaPrima} disabled={caricandoPrima}>
                    {caricandoPrima && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />}{t("Carica messaggi precedenti")}
                  </Button>
                </div>
              )}
              {righe.map(({ msg, nuovoGiorno, primoNonLetto: nuovi, primoDelGruppo }) => {
                const mio = msg.sender_id === io;
                const citato = msg.reply_to_id ? p.citati.get(msg.reply_to_id) ?? null : null;
                return (
                  <Fragment key={msg.id}>
                    {nuovoGiorno && <Riga testo={giorno(msg.created_at)} />}
                    {nuovi && <Riga testo={t("Nuovi messaggi")} nuovi />}
                    <Messaggio msg={msg} mio={mio} mittente={p.profili.get(msg.sender_id)} primoDelGruppo={primoDelGruppo} aDue={p.aDue}
                      citato={citato} nomeCitato={citato ? (citato.sender_id === io ? t("Tu") : t(profileName(p.profili.get(citato.sender_id)))) : ""}
                      nomi={p.nomi} io={io} puoSegnare={mio || p.puoSegnareTutti} evidenziato={p.evidenziato === msg.id} mostraCosti={p.mostraCosti} azioni={p.azioni} />
                  </Fragment>
                );
              })}
              {inUscita.map((m, i) => {
                const prima = i > 0 ? null : messaggi[messaggi.length - 1];
                const vicino = i > 0 || (!!prima && prima.sender_id === io && Date.parse(m.creato) - Date.parse(prima.created_at) <= PAUSA_GRUPPO_MS);
                return <MessaggioInViaggio key={m.id} m={m} primoDelGruppo={!vicino} onRiprova={() => p.onRiprovaInvio(m.id)} onElimina={() => p.onEliminaInvio(m.id)} />;
              })}
              {p.coda}
            </>
          )}
        </div>
      </div>
      {aperta && !inFondo && (
        <Button type="button" variant="outline" size="sm" onClick={() => vaiInFondo(true)}
          className={daVedere > 0
            ? "absolute bottom-3 left-1/2 h-9 -translate-x-1/2 gap-1.5 border-orange-200 bg-orange-50 text-orange-700 hover:bg-orange-100 dark:bg-card"
            : "absolute bottom-3 right-4 h-9 w-9 bg-card p-0"}
          aria-label={daVedere > 0 ? undefined : t("Vai in fondo")}>
          <ArrowDown className="h-4 w-4" />
          {daVedere > 0 && (daVedere === 1 ? t("1 nuovo messaggio") : t("{n} nuovi messaggi", { n: daVedere }))}
        </Button>
      )}
    </div>
  );
});

function Riga({ testo, nuovi }: { testo: string; nuovi?: boolean }) {
  return (
    <div role="separator" aria-label={testo} className={nuovi ? "my-3 flex items-center gap-3 text-xs font-semibold text-orange-700" : "my-3 flex items-center gap-3 text-xs font-medium text-muted-foreground"}>
      <span className={nuovi ? "h-px flex-1 bg-orange-300" : "h-px flex-1 bg-border"} /><span className="first-letter:uppercase">{testo}</span><span className={nuovi ? "h-px flex-1 bg-orange-300" : "h-px flex-1 bg-border"} />
    </div>
  );
}

function useDocumentoVisibile() {
  const [visibile, setVisibile] = useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
  useEffect(() => {
    const aggiorna = () => setVisibile(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", aggiorna);
    return () => document.removeEventListener("visibilitychange", aggiorna);
  }, []);
  return visibile;
}
