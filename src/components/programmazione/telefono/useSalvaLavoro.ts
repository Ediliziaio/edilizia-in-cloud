/**
 * Salvare un lavoro programmato dal telefono, su un giorno o su più giorni, e poterci ripensare.
 * Un giorno solo passa dalla bozza della giornata: se la rete manca resta sul telefono e parte da sé. Più giorni si scrivono
 * tutti insieme sul server, o nessuno (`salvaAltriGiorni`), come fanno già «Ripeti» e «Copia la settimana».
 */
import { useCallback, useLayoutEffect, useRef } from "react";
import { toast } from "sonner";
import type { useBozzaGiornata } from "@/hooks/useProgrammazioneGiornata";
import type { useCopiaConEsclusi } from "@/components/programmazione/ChiRestaFuori";
import { giornoBreve, senzaCollegamento, stessiInterventi, type Giornata, type Intervento } from "@/lib/programmazione/giornata";
import { mettiLavoro } from "@/lib/programmazione/telefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";

type Dati = Pick<ReturnType<typeof useBozzaGiornata>, "giornata" | "annulla" | "leggiGiorno" | "salvaAltriGiorni" | "verificaAltriGiorni">;
/** Il tempo per ripensarci: sul telefono, con i guanti, quattro secondi non bastano. */
const TEMPO_ANNULLA = 10_000;

export function useSalvaLavoro({ dati, giorno, cambia, copia }: {
  dati: Dati;
  giorno: string;
  cambia: (f: (g: Giornata) => Giornata) => void;
  copia: ReturnType<typeof useCopiaConEsclusi>["copia"];
}) {
  const t = useT();
  // «Annulla» arriva dopo, quando la pagina è già un'altra: deve usare le letture di allora, non di quando si è salvato.
  const adesso = useRef({ dati, giorno });
  useLayoutEffect(() => { adesso.current = { dati, giorno }; });

  const annullaGiorni = useCallback(async (prima: Record<string, Giornata>, scritte: Giornata[]) => {
    const d = adesso.current.dati;
    try {
      const versioni: Record<string, number> = {};
      for (const g of scritte) {
        const { versione = 0, ...ora } = (await d.leggiGiorno(g.giorno)) ?? { giorno: g.giorno, interventi: [] };
        if (!stessiInterventi(ora.interventi, g.interventi)) throw new Error(t("Intanto {giorno} è stato cambiato: correggilo da lì.", { giorno: giornoBreve(g.giorno) }));
        versioni[g.giorno] = versione;
      }
      await d.salvaAltriGiorni(scritte.map((g) => prima[g.giorno]), { versioni });
      toast.success(t("Annullato: è tutto come prima."));
    } catch (e) { toast.error(t("Non riesco ad annullare"), { description: messaggioErrore(e) }); }
  }, [t]);

  /** Dice cos'è successo, con «Annulla» accanto. Vale per l'ultima modifica della giornata aperta. */
  const avvisa = useCallback((testo: string, description?: string, annulla?: () => void) => {
    const del = adesso.current.giorno;
    toast.success(testo, { description, duration: TEMPO_ANNULLA, action: { label: t("Annulla"), onClick: annulla ?? (() => {
      if (adesso.current.giorno !== del) { toast.info(t("Torna a {giorno} per annullare.", { giorno: giornoBreve(del) })); return; }
      adesso.current.dati.annulla();
    }) } });
  }, [t]);

  /** Il codice della scheda nella giornata aperta, o null se si è rinunciato. Se non riesce lancia, e non è stato scritto niente. */
  const salva = async (nuovo: Intervento, sposta: string[], giorni: string[]): Promise<string | null> => {
    const altri = giorni.filter((g) => g !== giorno);
    const aperta = dati.giornata;
    if (!aperta) throw new Error(t("La giornata non è ancora stata letta. Riprova tra un attimo."));
    if (!altri.length) {
      const messo = mettiLavoro(aperta, nuovo, sposta);
      cambia((g) => g === aperta ? messo.giornata : mettiLavoro(g, nuovo, sposta).giornata);
      avvisa(t("Lavoro programmato"), [nuovo.titolo, giornoBreve(giorno)].join(" · "));
      return messo.id;
    }
    // Manda prima quello che è ancora solo sul telefono, così le versioni lette dopo sono quelle vere.
    await dati.verificaAltriGiorni([aperta]);
    const prima: Record<string, Giornata> = {}, versioni: Record<string, number> = {};
    const giornate: Giornata[] = [];
    let id: string | null = null;
    for (const g of [...giorni].sort()) {
      const letta = await dati.leggiGiorno(g);
      const { versione = 0, ...sola } = letta ?? { giorno: g, interventi: [], parziale: true };
      const base: Giornata = g === giorno && (!letta || sola.parziale) ? aperta : sola;
      // Un sopralluogo o un'assistenza sta in un giorno solo: negli altri è un lavoro a sé.
      const messo = mettiLavoro(base, g === giorno ? nuovo : senzaCollegamento(nuovo), sposta);
      if (g === giorno) id = messo.id;
      prima[g] = sola; versioni[g] = versione;
      giornate.push({ ...messo.giornata, giorno: g });
    }
    const esito = await copia(giornate, versioni, { prima, continua: t("Salva il resto"), senzaNessuno: "tieni" });
    if (!esito) return null;
    avvisa(t("Lavoro programmato su {n} giorni", { n: esito.giornate.length }), [nuovo.titolo, esito.giornate.map((g) => giornoBreve(g.giorno)).join(", ")].join(" · "), () => void annullaGiorni(prima, esito.giornate));
    return id;
  };
  return { salva, avvisa };
}
