/**
 * Il listino del committente, diviso per sezioni (29/11/2026).
 *
 * Le tariffe concordate stavano in un elenco unico: trenta righe di seguito, personale, trasporti,
 * materiali e noli mescolati, e per trovare «Operaio specializzato» si scorreva tutto. Il tipo era
 * già una colonna di ogni riga (`appalto_tariffe.tipo`, gli stessi sei valori dell'import Excel):
 * qui diventa la sezione, con il suo titolo e l'unità che quel tipo usa quasi sempre.
 *
 * Una sola fonte dei tipi: `TIPI_VOCE` di `listinoExcel.ts`, quella che l'import già usa. Un tipo
 * nuovo si aggiunge là e compare qui da sé, in fondo, col titolo del tipo.
 */
import { TIPI_VOCE } from "@/lib/appalto/listinoExcel";

export interface SezioneListino {
  /** Il valore della colonna `tipo`. */
  tipo: string;
  /** Il titolo della sezione, al plurale: «Personale», «Trasporti». */
  titolo: string;
  /** L'unità con cui nasce una riga nuova di questa sezione. */
  unita: string;
  /** Una riga d'esempio, per il campo vuoto. */
  esempio: string;
}

/** Titolo, unità ed esempio per tipo. Un tipo non elencato prende il titolo del tipo e «cad». */
const PER_TIPO: Record<string, { titolo: string; unita: string; esempio: string }> = {
  manodopera: { titolo: "Personale", unita: "ora", esempio: "Operaio specializzato" },
  trasporto: { titolo: "Trasporti", unita: "viaggio", esempio: "Trasporto con motrice" },
  lavorazione: { titolo: "Lavorazioni", unita: "mq", esempio: "Posa pavimento" },
  nolo: { titolo: "Noli", unita: "ora", esempio: "Escavatore con operatore" },
  materiale: { titolo: "Materiali", unita: "cad", esempio: "Guaina bituminosa" },
  forfait: { titolo: "A corpo", unita: "corpo", esempio: "Allestimento cantiere" },
};

export const SEZIONI_LISTINO: SezioneListino[] = TIPI_VOCE.map(({ v, label }) => ({
  tipo: v,
  titolo: PER_TIPO[v]?.titolo ?? label,
  unita: PER_TIPO[v]?.unita ?? "cad",
  esempio: PER_TIPO[v]?.esempio ?? "",
}));

/** La sezione di un tipo. Un tipo sconosciuto (scritto a mano in passato) finisce in «Altre voci». */
export function sezioneDelTipo(tipo: string): SezioneListino {
  return SEZIONI_LISTINO.find((s) => s.tipo === tipo)
    ?? { tipo, titolo: "Altre voci", unita: "cad", esempio: "" };
}

/**
 * Le righe divise per sezione, nell'ordine delle sezioni; in coda i tipi che non sono fra i sei.
 * Le sezioni vuote restano fuori: chi ha solo personale non vede cinque riquadri vuoti.
 */
export function dividiPerSezione<T extends { tipo: string }>(righe: T[]): Array<{ sezione: SezioneListino; righe: T[] }> {
  const fuori = righe.filter((r) => !SEZIONI_LISTINO.some((s) => s.tipo === r.tipo));
  const dentro = SEZIONI_LISTINO
    .map((sezione) => ({ sezione, righe: righe.filter((r) => r.tipo === sezione.tipo) }))
    .filter((g) => g.righe.length > 0);
  return fuori.length > 0
    ? [...dentro, { sezione: { tipo: fuori[0].tipo, titolo: "Altre voci", unita: "cad", esempio: "" }, righe: fuori }]
    : dentro;
}

/** Vero se la riga contiene il testo cercato (descrizione o unità), senza badare a maiuscole e accenti. */
export function rigaTrovata(riga: { descrizione: string; unita_misura?: string }, cerca: string): boolean {
  const testo = cerca.trim().toLowerCase();
  if (!testo) return true;
  return `${riga.descrizione} ${riga.unita_misura ?? ""}`.toLowerCase().includes(testo);
}

/**
 * Il nome di una voce senza maiuscole, spazi e punteggiatura: come `private.nome_voce_normale` nel
 * database (10/12/2026): lettere e cifre restano, «²» e «½» cadono come lì. «ESCAVATORE 16 QLI - A FREDDO» e «Escavatore 16qli - a freddo» sono la stessa voce.
 */
export const nomeVoceNormale = (s: string | null | undefined): string =>
  (s ?? "").toLowerCase().replace(/[^\p{L}\p{Nd}]/gu, "");

/**
 * La voce del listino generale a cui una riga del committente dà il prezzo: quella collegata, altrimenti
 * quella con lo stesso nome (il database la trova da sé, `prezzo_voce_commessa_raw`). Senza nessuna
 * delle due, il prezzo della riga vale solo se la si sceglie dal listino del committente: mezzi,
 * materiali e voci presi dal listino generale non lo vedono.
 */
export function voceGeneraleDellaRiga<V extends { id: string; nome: string }>(
  riga: { descrizione: string; tariffa_id?: string | null },
  voci: V[],
): { voce: V; per: "collegamento" | "nome" } | null {
  if (riga.tariffa_id) {
    const v = voci.find((x) => x.id === riga.tariffa_id);
    return v ? { voce: v, per: "collegamento" } : null;
  }
  const chiave = nomeVoceNormale(riga.descrizione);
  if (!chiave) return null;
  const v = voci.find((x) => nomeVoceNormale(x.nome) === chiave);
  return v ? { voce: v, per: "nome" } : null;
}

/** Le righe scritte che non danno il prezzo a nessuna voce del listino generale. */
export function righeScollegate<R extends { descrizione: string; tariffa_id?: string | null; tolta?: boolean }>(
  righe: R[],
  voci: Array<{ id: string; nome: string }>,
): R[] {
  return righe.filter((r) => !r.tolta && r.descrizione.trim() && !r.tariffa_id && !voceGeneraleDellaRiga(r, voci));
}
