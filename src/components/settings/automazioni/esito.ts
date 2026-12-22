/**
 * Un esito degli automatismi: la frase con i segnaposto (che la pagina traduce) e, già riempita in
 * italiano, `testo`. Le frasi stanno tutte in `FRASI_ESITO`: il test controlla che siano tradotte.
 */
import type { UltimoEsito } from "@/components/settings/automazioni/registroAutomatismi";

export const FRASI_ESITO = [
  "1 collegamento proposto aspetta la tua conferma",
  "{n} collegamenti proposti aspettano la tua conferma",
  "Ultimo collegamento fatto da solo",
  "Ultimo collegamento annullato da una persona",
  "Ultimo collegamento confermato",
  "1 bolletta da decidere: possibile doppione",
  "{n} bollette da decidere: possibili doppioni",
  "1 bolletta con l'utenza da collegare a sede, immobile o commessa",
  "{n} bollette con l'utenza da collegare a sede, immobile o commessa",
  "Ultima bolletta letta",
  "1 cedente delle fatture non è in rubrica: rivedilo in Fornitori → «Rivedi e crea»",
  "{n} cedenti delle fatture non sono in rubrica: rivedili in Fornitori → «Rivedi e crea»",
  "1 fornitore creato da una fattura negli ultimi 30 giorni",
  "{n} fornitori creati dalle fatture negli ultimi 30 giorni",
  "L'ultima conferma automatica non è riuscita: apri la tesoreria per vedere il movimento",
  "1 movimento certo aspetta la conferma",
  "{n} movimenti certi aspettano la conferma",
  "Ultimo movimento collegato da solo",
  "Ultimo movimento confermato con un clic",
  "Non ci sono fatture da registrare",
  "Nessuna delle {guardate} fatture da registrare passerebbe il controllo: guarda i motivi",
  "{n} delle {guardate} fatture da registrare passerebbero il controllo",
  "Accesa, nessuna fattura registrata da sola per ora",
  "Ultima registrazione automatica disfatta da una persona",
  "Ultima fattura registrata da sola",
  "Non riesco a leggere l'ultimo esito.",
] as const;

export type FraseEsito = (typeof FRASI_ESITO)[number];

export function esito(
  tono: UltimoEsito["tono"],
  quando: string | null,
  frase: FraseEsito,
  valori?: Record<string, number>,
  /** Quante cose aspettano una persona: la pagina le mette in «Da fare» e qui non le ripete. */
  attesa?: number,
): UltimoEsito {
  const testo = Object.entries(valori ?? {}).reduce((s, [k, v]) => s.replaceAll(`{${k}}`, String(v)), frase as string);
  return { quando, tono, testo, frase, valori, attesa };
}

/** La lettura non è riuscita (rete, database): è diverso da «nessun esito», che si dice solo quando la risposta c'è. */
export const ESITO_NON_LETTO: UltimoEsito = { ...esito("errore", null, "Non riesco a leggere l'ultimo esito."), nonLetto: true };

/** Chi non ha il permesso non ha niente da sistemare: per lui è «nessun esito», non un guasto. */
export function senzaPermesso(error: { code?: string } | null | undefined): boolean {
  return error?.code === "42501";
}

/** Il risultato di una lettura: il dato (anche quello di prima, se il nuovo giro fallisce), il guasto, oppure `undefined` mentre legge. */
export function esitoDellaLettura(q: { data: UltimoEsito | null | undefined; isError: boolean }): UltimoEsito | null | undefined {
  return q.data === undefined && q.isError ? ESITO_NON_LETTO : q.data;
}
