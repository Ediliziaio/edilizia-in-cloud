/**
 * «Sul file c'è scritto questo: lo metto?»
 *
 * Il caricamento in blocco ha riempito l'archivio, ma le date restavano da
 * battere a mano una per una. Qui i file appena caricati si leggono e la
 * scadenza **si propone**: si vede nel campo, si può correggere, si conferma. Chi
 * trascina venti PDF conferma venti date senza digitare niente.
 *
 * Perché una finestra e non il campo che si riempie da solo: una scadenza
 * sbagliata su un DURC è peggio di una scadenza mancante. Quella mancante si
 * vede vuota; quella sbagliata ti fa credere di essere a posto e te ne accorgi
 * in gara. Quindi niente si scrive prima che qualcuno l'abbia guardato — e le
 * carte che hanno già una data non arrivano nemmeno qui.
 *
 * La stessa finestra serve tutti i punti in cui un file entra: il caricamento in
 * blocco, il bottone «Carica il file» sulla riga, il salvataggio dal modulo.
 *
 * I rinnovi si registrano qui, non prima: finché la data non è confermata la carta resta com'era,
 * col suo file. Quelli lasciati senza data non si registrano, e lo si dice.
 */
import { useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { CalendarCheck, Loader2, RotateCw, Sparkles } from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/checkbox';
import { Progress } from '@/components/ui/progress';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useEffectiveCompanyId } from '@/hooks/useEffectiveCompanyId';
import { rimuoviFileDocumento, useApplicaLettureDocumenti, type LetturaConfermata } from '@/hooks/useDocumentiAzienda';
import {
  campiDaScrivere, leggiCartaConAI, qualcosaDaProporre, siPuoLeggere,
  LETTURA_VUOTA, type LetturaCarta,
} from '@/lib/documentiAzienda/letturaAI';
import { dataISO, esitoRinnovo } from '@/lib/documentiAzienda/regole';
import { ETICHETTA_CATEGORIA, type CartaDaLeggere, type DatiDocumento } from '@/types/documentiAzienda';
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Due alla volta: leggere un PDF costa qualche secondo, venti in fila sono due minuti. */
const INSIEME = 2;

type Esito =
  | { stato: 'attesa' }
  | { stato: 'leggo' }
  | { stato: 'letto'; lettura: LetturaCarta }
  | { stato: 'nonLeggibile' }
  | { stato: 'errore'; motivo: string };

/** Cosa cambierà sulla carta, detto in italiano e senza nomi di campi. */
function descrivi(dati: Partial<DatiDocumento>, t: (testo: string, valori?: Record<string, string | number>) => string): string[] {
  const righe: string[] = [];
  if (dati.titolo) righe.push(t("si chiamerà «{titolo}»", { titolo: dati.titolo }));
  if (dati.categoria) righe.push(t("va in {categoria}", { categoria: t(ETICHETTA_CATEGORIA[dati.categoria]) }));
  if (dati.ente) righe.push(t("rilasciato da {ente}", { ente: dati.ente }));
  if (dati.numero) righe.push(t("numero {numero}", { numero: dati.numero }));
  if (dati.data_documento) righe.push(t("del {data}", { data: dati.data_documento.split('-').reverse().join('/') }));
  return righe;
}

/** Di questo file il modello legge il contenuto; di un .doc o di un .heic no. */
function leggibile(carta: CartaDaLeggere): boolean {
  return siPuoLeggere(carta.nomeFile) || siPuoLeggere(carta.mime ?? '');
}

/** Un campo piccolo, con l'etichetta sopra e, se serve, da dove viene il valore. */
function Campo({ etichetta, nota, children }: { etichetta: string; nota?: string | null; children: ReactNode }) {
  return (
    <div className="space-y-1">
      <p className="text-xs text-muted-foreground" aria-hidden>{etichetta}</p>
      {children}
      {nota && <p className="text-xs text-amber-700 dark:text-amber-400">{nota}</p>}
    </div>
  );
}

const inItaliano = (iso: string) => iso.split('-').reverse().join('/');

export default function ConfermaDateLette({ carte, onChiudi }: {
  carte: CartaDaLeggere[];
  onChiudi: () => void;
}) {
  const t = useT();
  const companyId = useEffectiveCompanyId();
  const applica = useApplicaLettureDocumenti();
  // Un .doc o un .heic il modello non li legge: si sa subito, senza chiedere.
  const [esiti, setEsiti] = useState<Esito[]>(() =>
    carte.map((c) => (leggibile(c) ? { stato: 'attesa' } : { stato: 'nonLeggibile' })),
  );
  const [scadenze, setScadenze] = useState<string[]>(() => carte.map(() => ''));
  // Data di emissione e numero si vedono e si correggono. In un rinnovo non letto partono da oggi
  // e dal numero di prima, e lo si dice sotto: prima finivano sulla carta senza che nessuno li vedesse.
  const [OGGI] = useState(() => dataISO(new Date()));
  const [emissioni, setEmissioni] = useState<string[]>(() => carte.map((c) => (c.rinnovo ? OGGI : '')));
  const [numeri, setNumeri] = useState<string[]>(() => carte.map((c) => c.rinnovo?.numeroAttuale ?? ''));
  const [scelti, setScelti] = useState<boolean[]>(() => carte.map(() => false));

  useEffect(() => {
    if (!companyId) return;
    const coda = carte.map((_, i) => i).filter((i) => leggibile(carte[i]));
    // Bandiera di QUESTO giro, non un ref condiviso: in sviluppo React monta due
    // volte, e con un ref solo il secondo giro riaccenderebbe anche il primo —
    // due letture per ogni file.
    let vivo = true;

    const scrivi = (i: number, e: Esito) =>
      setEsiti((prima) => prima.map((x, k) => (k === i ? e : x)));

    const lavora = async () => {
      for (;;) {
        const i = coda.shift();
        if (i === undefined || !vivo) return;
        scrivi(i, { stato: 'leggo' });
        try {
          const lettura = await leggiCartaConAI({
            companyId,
            path: carte[i].path,
            nomeFile: carte[i].nomeFile,
            mime: carte[i].mime,
          });
          if (!vivo) return;
          scrivi(i, { stato: 'letto', lettura });
          if (lettura.data_scadenza) {
            setScadenze((prima) => prima.map((s, k) => (k === i ? lettura.data_scadenza! : s)));
          }
          const { data_documento: emissione, numero } = lettura;
          if (emissione) setEmissioni((prima) => prima.map((s, k) => (k === i ? emissione : s)));
          if (numero) setNumeri((prima) => prima.map((s, k) => (k === i ? numero : s)));
          const rinnovo = carte[i].rinnovo;
          const pronta = rinnovo
            ? ['rinnova', 'allega'].includes(esitoRinnovo(rinnovo, lettura.data_scadenza ?? ''))
            : qualcosaDaProporre(carte[i], lettura);
          if (pronta) {
            setScelti((prima) => prima.map((s, k) => (k === i ? true : s)));
          }
        } catch (e) {
          if (!vivo) return;
          scrivi(i, { stato: 'errore', motivo: e instanceof Error ? e.message : 'non letto' });
        }
      }
    };
    for (let n = 0; n < INSIEME; n++) void lavora();
    return () => { vivo = false; };
    // Le carte arrivano una volta all'apertura: rileggere a ogni render costerebbe
    // una chiamata AI per ogni battuta nel campo della data.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [companyId]);

  const finite = esiti.filter((e) => e.stato !== 'attesa' && e.stato !== 'leggo').length;
  const leggendo = finite < carte.length;

  const daScrivere: LetturaConfermata[] = carte.flatMap((carta, i) => {
    const e = esiti[i];
    if (!scelti[i] || e.stato === 'attesa' || e.stato === 'leggo') return [];
    // Vale quello che si vede nei campi, non quello che ha letto il modello.
    const dati = campiDaScrivere(carta, {
      ...(e.stato === 'letto' ? e.lettura : LETTURA_VUOTA),
      data_documento: emissioni[i] || null, numero: numeri[i].trim() || null,
    }, scadenze[i]);
    if (carta.rinnovo) {
      const modo = esitoRinnovo(carta.rinnovo, scadenze[i]);
      if (modo !== 'rinnova' && modo !== 'allega') return [];
      return [{
        documentoId: carta.documentoId,
        // Numero cancellato apposta → vuoto: assente vorrebbe dire «tieni quello di prima».
        dati: carta.rinnovo.numeroAttuale ? { ...dati, numero: dati.numero ?? '' } : dati,
        file: { modo, path: carta.path, name: carta.nomeFile, fileAttuale: carta.rinnovo.fileAttuale, vistaIl: carta.rinnovo.vistaIl },
      }];
    }
    return Object.keys(dati).length > 0 ? [{ documentoId: carta.documentoId, dati }] : [];
  });

  const rinnovi = carte.filter((c) => c.rinnovo).length;

  /** Scrivere in un campo è già dire di sì; togliere la scadenza a un rinnovo è dire di no. */
  const cambia = (scrivi: Dispatch<SetStateAction<string[]>>, i: number, valore: string, decide = false) => {
    scrivi((prima) => prima.map((s, k) => (k === i ? valore : s)));
    if (valore || decide) setScelti((prima) => prima.map((s, k) => (k === i ? !!valore : s)));
  };

  /** Chiude, e i file dei rinnovi non confermati escono dall'archivio: non sono di nessuna carta. */
  const chiudi = (registrati: LetturaConfermata[]) => {
    const presi = new Set(registrati.map((r) => r.file?.path));
    const lasciati = carte.filter((c) => c.rinnovo && !presi.has(c.path));
    for (const c of lasciati) void rimuoviFileDocumento(c.path).catch(() => {});
    if (lasciati.length > 0) {
      toast.warning(lasciati.length === 1
        ? t("Un rinnovo non è registrato: la carta è rimasta com’era.")
        : t("{n} rinnovi non sono registrati: le carte sono rimaste com’erano.", { n: lasciati.length }));
    }
    onChiudi();
  };

  const salva = () => {
    if (daScrivere.length === 0) return;
    applica.mutate(daScrivere, { onSuccess: () => chiudi(daScrivere) });
  };

  return (
    <Dialog open onOpenChange={(v) => { if (!v && !applica.isPending) chiudi([]); }}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-primary" />
            {carte.length === 1 ? t("Ho letto il file") : t("Ho letto i file")}
          </DialogTitle>
          <DialogDescription>
            {t("Le scadenze che ho trovato sul documento. Controllale: le metto solo quelle che spunti, e quelle che correggi le scrivo come le hai corrette.")}
            {rinnovi > 0 && ` ${t("Nei rinnovi la versione di prima resta nello storico.")}`}
          </DialogDescription>
        </DialogHeader>

        {leggendo && (
          <div className="space-y-2">
            <Progress value={carte.length > 0 ? (finite / carte.length) * 100 : 0} />
            <p className="text-xs text-muted-foreground tabular-nums">{t("Leggo: {finite} di {n}", { finite: String(finite ?? ""), n: carte.length })}</p>
          </div>
        )}

        <ScrollArea className="max-h-[52vh] pr-3">
          <div className="divide-y">
            {carte.map((carta, i) => {
              const e = esiti[i];
              const dati = e.stato === 'letto' ? campiDaScrivere(carta, e.lettura, scadenze[i]) : {};
              const proponibile = e.stato === 'letto' && qualcosaDaProporre(carta, e.lettura);
              const altro = descrivi({ ...dati, data_scadenza: undefined, data_documento: undefined, numero: undefined }, t);
              const finita = e.stato !== 'attesa' && e.stato !== 'leggo';
              const letta = e.stato === 'letto' ? e.lettura : null;
              const modo = carta.rinnovo ? esitoRinnovo(carta.rinnovo, scadenze[i]) : null;
              return (
                <div key={carta.documentoId} className="space-y-2 py-3">
                  <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {dati.titolo || carta.titolo}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{carta.nomeFile}</p>
                    {carta.rinnovo && (
                      <p className="mt-1 flex items-center gap-1 text-xs font-medium">
                        <RotateCw className="h-3 w-3" aria-hidden />
                        {carta.rinnovo.scadenzaAttuale
                          ? t("Rinnovo · adesso scade il {data}", { data: inItaliano(carta.rinnovo.scadenzaAttuale) })
                          : t("Rinnovo")}
                      </p>
                    )}
                    {e.stato === 'leggo' && (
                      <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                        <Loader2 className="h-3 w-3 animate-spin" /> {t("Leggo il documento…")}
                      </p>
                    )}
                    {e.stato === 'attesa' && <p className="mt-1 text-xs text-muted-foreground">{t("In coda")}</p>}
                    {e.stato === 'nonLeggibile' && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {t("Questo non so leggerlo: la data va messa a mano.")}
                      </p>
                    )}
                    {e.stato === 'errore' && (
                      <p className="mt-1 text-xs text-destructive">{t("Non sono riuscito a leggerlo.")}</p>
                    )}
                    {e.stato === 'letto' && !proponibile && !carta.rinnovo && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        {e.lettura.senza_scadenza
                          ? t("Il documento dice di non scadere: lascio vuota la scadenza.")
                          : t("Sul documento non ho trovato una scadenza.")}
                      </p>
                    )}
                    {e.stato === 'letto' && proponibile && altro.length > 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">{altro.join(' · ')}</p>
                    )}
                    {finita && modo === 'manca_data' && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("Scrivi la nuova scadenza: senza, il rinnovo non si registra.")}</p>
                    )}
                    {finita && modo === 'stessa_data' && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("Non va oltre la scadenza di adesso: non sembra il rinnovo. Correggi la data o lascia tutto com’è.")}</p>
                    )}
                    {finita && modo === 'allega' && (
                      <p className="mt-1 text-xs text-muted-foreground">{t("È la carta di adesso, non il rinnovo: le attacco il file e basta.")}</p>
                    )}
                    {finita && emissioni[i] && scadenze[i] && scadenze[i] < emissioni[i] && (
                      <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t("Scade prima della data del documento: controlla.")}</p>
                    )}
                  </div>
                  {finita && (
                    <Checkbox
                      checked={scelti[i]}
                      className="mt-0.5"
                      aria-label={t("Metti quello che ho letto su {titolo}", { titolo: String(carta.titolo ?? "") })}
                      onCheckedChange={(v) =>
                        setScelti((prima) => prima.map((s, k) => (k === i ? v === true : s)))
                      }
                    />
                  )}
                  </div>

                  {finita && (
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Campo etichetta={t("Scade il")}>
                        <Input
                          type="date" value={scadenze[i]} aria-label={t("Scadenza di {titolo}", { titolo: carta.titolo })}
                          onChange={(ev) => cambia(setScadenze, i, ev.target.value, !!carta.rinnovo)}
                        />
                      </Campo>
                      {(carta.rinnovo ? modo === 'rinnova' || modo === 'manca_data' : !carta.data_documento) && (
                        <Campo etichetta={t("Emesso il")} nota={carta.rinnovo && !letta?.data_documento && emissioni[i] === OGGI ? t("Non letta: ho messo oggi.") : null}>
                          <Input
                            type="date" value={emissioni[i]} aria-label={t("Data di emissione di {titolo}", { titolo: carta.titolo })}
                            onChange={(ev) => cambia(setEmissioni, i, ev.target.value)}
                          />
                        </Campo>
                      )}
                      {(carta.rinnovo ? modo === 'rinnova' || modo === 'manca_data' : !carta.numero) && (
                        <Campo etichetta={t("Numero")} nota={carta.rinnovo?.numeroAttuale && !letta?.numero && numeri[i] === carta.rinnovo.numeroAttuale ? t("Non letto: è quello di prima.") : null}>
                          <Input
                            value={numeri[i]} maxLength={60} aria-label={t("Numero di {titolo}", { titolo: carta.titolo })}
                            onChange={(ev) => cambia(setNumeri, i, ev.target.value)}
                          />
                        </Campo>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </ScrollArea>

        <DialogFooter>
          <Button variant="outline" onClick={() => chiudi([])} disabled={applica.isPending}>
            {t("Lascia stare")}
          </Button>
          <Button onClick={salva} disabled={applica.isPending || daScrivere.length === 0}>
            <CalendarCheck className="mr-2 h-4 w-4" />
            {applica.isPending
              ? t("Metto…")
              : rinnovi > 0 ? t("Conferma ({n})", { n: daScrivere.length })
              : daScrivere.length === 1 ? t("Metti la data") : t("Metti {n} date", { n: daScrivere.length })}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
