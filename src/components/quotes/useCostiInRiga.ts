import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { toast } from "sonner";
import type { AnalisiCosti, RisorsaCosto } from "@/lib/preventivi/analisiCosti";
import { ErroreSalvataggioCosti, motivoMancato, type MotivoMancato } from "@/lib/preventivi/erroreSalvataggioCosti";
import type { useT } from "@/lib/campo/lingua/LinguaCampo";

/** Un costo scritto nella tabella e non ancora al sicuro. */
export type CostoInSospeso = {
  valore: RisorsaCosto[];
  /** Cosa c'era quando si è iniziato a scrivere: se nel frattempo è cambiato, l'ha cambiato qualcun altro. */
  partenza: RisorsaCosto[];
  /** In coda si salva da solo; fallito aspetta «Riprova»; conteso aspetta una scelta fra i due costi. */
  stato: "coda" | "fallito" | "conteso";
  motivo?: MotivoMancato;
  ritentato?: boolean;
};

const firma = (righe: readonly RisorsaCosto[] = []) => JSON.stringify(righe.map(r => [r.tipo, r.nome, r.prezzo, r.base, r.quantita, r.fattore, r.fonte]));
const diversi = (a: readonly RisorsaCosto[] | undefined, b: readonly RisorsaCosto[] | undefined) => firma(a) !== firma(b);
/** Il dato riletto o salvato arriva nella pagina al giro dopo. */
const giroDopo = () => new Promise<void>(fatto => setTimeout(fatto, 0));

/**
 * I costi scritti in riga si salvano uno dopo l'altro senza bloccare i campi.
 * Regola unica: prima di scrivere una riga si guarda se è ancora com'era quando la persona ha iniziato;
 * se un collega l'ha cambiata, si chiede. Vale per il primo invio, per «Riprova» e per il ritorno della rete.
 */
export function useCostiInRiga({ analisi, onSave, onRicarica, onCompleta, inViaggioRef, partenzaDettaglioRef, nomi, tr }: {
  analisi: AnalisiCosti; onSave?: (valore: AnalisiCosti) => Promise<void>; onRicarica?: () => Promise<AnalisiCosti>;
  /** Finisce di salvare a finestra chiusa, quando la pagina non riceve più i dati nuovi. */
  onCompleta?: (unisci: (salvata: AnalisiCosti) => AnalisiCosti) => Promise<void>;
  inViaggioRef: MutableRefObject<boolean>;
  /** Da cosa è partita la modifica nel dettaglio: un costo proprio appena salvato non è opera di un collega. */
  partenzaDettaglioRef: MutableRefObject<AnalisiCosti | null>;
  nomi: ReadonlyMap<string, string>; tr: ReturnType<typeof useT>;
}) {
  const [sospesi, imposta] = useState<Record<string, CostoInSospeso>>({});
  const invioRef = useRef(false);
  const apertaRef = useRef(true);
  const inizioRef = useRef<{ id: string; righe: RisorsaCosto[] } | null>(null);
  const onSaveRef = useRef(onSave);
  const sospesiRef = useRef(sospesi);
  const elenco = Object.values(sospesi);
  const inViaggio = elenco.some(c => c.stato === "coda");

  useEffect(() => { onSaveRef.current = onSave; }, [onSave]);
  useEffect(() => { sospesiRef.current = sospesi; }, [sospesi]);
  useEffect(() => {
    apertaRef.current = true;
    return () => { apertaRef.current = false; };
  }, []);
  useEffect(() => {
    const lotto = Object.entries(sospesi).filter(([, c]) => c.stato === "coda");
    if (!lotto.length || invioRef.current || !onSave) return;
    invioRef.current = true;
    void (async () => {
      const contesi = new Set(lotto.filter(([id, c]) => diversi(analisi.voci[id], c.partenza) && diversi(analisi.voci[id], c.valore)).map(([id]) => id));
      // Quelli arrivati lo stesso, magari senza conferma dalla rete, non si riscrivono.
      const daScrivere = lotto.filter(([id, c]) => !contesi.has(id) && diversi(analisi.voci[id], c.valore));
      let esito: "scritto" | "ritenta" | MotivoMancato = "scritto";
      if (daScrivere.length) {
        try {
          await onSave({ ...analisi, voci: { ...analisi.voci, ...Object.fromEntries(daScrivere.map(([id, c]) => [id, c.valore])) } });
          toast.success(tr("Costo salvato"), { id: "costo-in-riga" });
          await giroDopo();
        } catch (e) {
          esito = motivoMancato(e);
          // Un collega ha salvato: si riparte dai suoi dati e si aggiungono i propri, senza disturbare nessuno.
          if (esito === "collega" && onRicarica && daScrivere.some(([, c]) => !c.ritentato)) {
            try { await onRicarica(); await giroDopo(); esito = "ritenta"; } catch { esito = "rete"; }
          }
        }
      }
      invioRef.current = false;
      if (!apertaRef.current) {
        // La finestra si è chiusa: si finisce lo stesso con quello che manca, e se non ci si riesce lo si dice.
        const mancano = Object.entries(sospesiRef.current).filter(([, c]) => c.stato === "coda").flatMap(([id, ora]) => {
          const inviato = esito === "scritto" && !contesi.has(id) ? lotto.find(([x]) => x === id)?.[1] : undefined;
          return inviato === ora ? [] : [{ id, valore: ora.valore, partenza: inviato?.valore ?? ora.partenza }];
        });
        if (!mancano.length) return;
        let persi = mancano.map(m => m.id);
        let motivo: MotivoMancato = "rete";
        try {
          await onCompleta?.(salvata => {
            const liberi = mancano.filter(m => !diversi(salvata.voci[m.id], m.partenza) && diversi(salvata.voci[m.id], m.valore));
            persi = mancano.filter(m => diversi(salvata.voci[m.id], m.partenza) && diversi(salvata.voci[m.id], m.valore)).map(m => m.id);
            motivo = "collega";
            return liberi.length ? { ...salvata, voci: { ...salvata.voci, ...Object.fromEntries(liberi.map(m => [m.id, m.valore])) } } : salvata;
          });
        } catch (e) {
          persi = mancano.map(m => m.id);
          motivo = motivoMancato(e);
        }
        const voci = persi.map(id => `«${nomi.get(id) ?? id}»`).join(", ");
        if (persi.length) toast.error(motivo === "collega" ? tr("Costo non salvato per {voci}: intanto l’ha cambiato un collega. Riapri l’analisi per controllare.", { voci })
          : motivo === "permesso" ? tr("Costo non salvato per {voci}: non puoi più modificare questo preventivo.", { voci })
            : tr("Costo non salvato per {voci}: controlla la connessione, poi riapri l’analisi e scrivilo di nuovo.", { voci }), { duration: 12_000 });
        else toast.success(tr("Costo salvato"), { id: "costo-in-riga" });
        return;
      }
      const inizio = inizioRef.current;
      if (esito === "scritto" && inizio) {
        const suo = daScrivere.find(([id]) => id === inizio.id);
        if (suo) inizioRef.current = { id: inizio.id, righe: suo[1].valore };
      }
      const partenza = partenzaDettaglioRef.current;
      if (esito === "scritto" && partenza) {
        partenzaDettaglioRef.current = { ...partenza, voci: { ...partenza.voci, ...Object.fromEntries(daScrivere.map(([id, c]) => [id, c.valore])) } };
      }
      imposta(attuali => {
        const nuovi = { ...attuali };
        for (const [id, c] of lotto) {
          const ora = attuali[id];
          // Intanto la persona ha riscritto la riga: il costo nuovo parte da quello appena salvato.
          if (ora !== c) { if (ora && esito === "scritto" && !contesi.has(id)) nuovi[id] = { ...ora, partenza: c.valore }; }
          else if (contesi.has(id)) nuovi[id] = { ...c, stato: "conteso" };
          else if (esito === "scritto") delete nuovi[id];
          else nuovi[id] = esito === "ritenta" ? { ...c, ritentato: true } : { ...c, stato: "fallito", motivo: esito };
        }
        return nuovi;
      });
    })();
  }, [sospesi, analisi, onSave, onRicarica, onCompleta, partenzaDettaglioRef, nomi, tr]);

  /** Salva tutta l'analisi; le righe riscritte da qui non sono più in sospeso. */
  async function scrivi(valore: AnalisiCosti, base = analisi) {
    if (!onSaveRef.current) return;
    await onSaveRef.current(valore);
    imposta(attuali => Object.fromEntries(Object.entries(attuali).filter(([id]) => valore.voci[id] === base.voci[id])));
  }
  /**
   * Salva una modifica anche se intanto un collega ha lavorato su altro: la si ripete sui suoi dati.
   * Se dalla `partenza` è cambiata proprio la stessa parte non scrive niente e risponde `false`: deve scegliere la persona.
   */
  async function scriviUnendo(modifica: (base: AnalisiCosti) => AnalisiCosti, parte: (a: AnalisiCosti) => unknown, partenza = analisi) {
    const cambiata = (a: AnalisiCosti) => JSON.stringify(parte(a)) !== JSON.stringify(parte(partenza));
    if (cambiata(analisi)) return false;
    try { await scrivi(modifica(analisi)); }
    catch (e) {
      if (motivoMancato(e) !== "collega" || !onRicarica) throw e;
      const nuova = await onRicarica();
      await giroDopo();
      if (cambiata(nuova)) return false;
      await scrivi(modifica(nuova), nuova);
    }
    return true;
  }
  /** Salva un'operazione su più righe: se un collega ha cambiato qualcosa si caricano i suoi dati e si chiede di ripetere. */
  async function scriviTutto(valore: AnalisiCosti) {
    try { await scrivi(valore); }
    catch (e) {
      if (motivoMancato(e) !== "collega" || !onRicarica) throw e;
      await onRicarica();
      throw new ErroreSalvataggioCosti("collega", tr("Un collega ha appena modificato l’analisi. Ho caricato i suoi dati: ripeti l’operazione."));
    }
  }
  /** La persona entra nel campo: da qui si misura se qualcun altro cambia la riga. */
  function inizia(id: string) {
    inizioRef.current = { id, righe: analisi.voci[id] ?? [] };
  }
  /** `null` vuol dire «rimesso com'era»: niente da scrivere, salvo annullare un costo già partito. */
  function conferma(id: string, valore: RisorsaCosto[] | null) {
    const prima = sospesi[id];
    if (!valore && prima?.stato !== "coda") {
      imposta(({ [id]: _, ...altri }) => altri);
      return;
    }
    const salvate = analisi.voci[id] ?? [];
    // Davanti alla domanda «quale tieni?» chi riscrive il costo ha già visto quello del collega.
    const partenza = prima ? prima.stato === "conteso" ? salvate : prima.partenza
      : inizioRef.current?.id === id ? inizioRef.current.righe : salvate;
    inViaggioRef.current = true;
    imposta(attuali => ({ ...attuali, [id]: { valore: valore ?? salvate, partenza, stato: "coda" } }));
  }
  async function riprova() {
    if (onRicarica) {
      try { await onRicarica(); }
      catch { throw new Error(tr("Non ci sono ancora riuscito. Il costo resta qui: riprova tra poco.")); }
      await giroDopo();
    }
    inViaggioRef.current = true;
    imposta(attuali => Object.fromEntries(Object.entries(attuali).map(([id, c]) => [id, c.stato === "fallito" ? { ...c, stato: "coda", ritentato: false } : c])));
  }
  function decidi(id: string, tieniIlMio: boolean) {
    if (!tieniIlMio) { imposta(({ [id]: _, ...altri }) => altri); return; }
    inViaggioRef.current = true;
    imposta(attuali => attuali[id] ? { ...attuali, [id]: { ...attuali[id], partenza: analisi.voci[id] ?? [], stato: "coda", ritentato: false } } : attuali);
  }

  return {
    sospesi, inViaggio, nonSalvati: elenco.filter(c => c.stato !== "coda").length,
    motivo: elenco.find(c => c.stato === "fallito")?.motivo ?? "rete",
    scriviUnendo, scriviTutto, inizia, conferma, riprova, decidi,
  };
}
