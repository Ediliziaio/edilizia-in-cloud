/**
 * Pagare o registrare più righe dello stesso elenco (22/12/2026).
 *
 * Non c'è un secondo modo di pagare: ogni riga passa dalla stessa registrazione del singolo
 * pagamento (controlli, prima nota, rate, costo). Qui si decide solo quali righe si possono
 * pagare insieme, quali si propongono, e le si manda una alla volta raccogliendo gli errori.
 */
import type { Scadenza } from "@/hooks/useScadenzario";
import type { RigaRegistro } from "@/lib/finance/distinteRegistro";
import { gruppoMetodo } from "@/lib/finance/metodoScadenza";

export type TipoDaPagare = "riba" | "bonifico" | "rid" | "tutto";

/** Solo i costi registrati con un residuo: contanti e assegni hanno altre domande (cassa, numero). */
export function pagabileInsieme(s: Pick<Scadenza, "auto_source" | "cost_id" | "payment_method" | "amount" | "paid_amount">): boolean {
  const g = gruppoMetodo(s.payment_method);
  return s.auto_source === "fonte_costo" && !!s.cost_id && g !== "contanti" && g !== "assegno"
    && Number(s.amount) - Number(s.paid_amount ?? 0) > 0.004;
}

/** Il metodo come lo scrive il pannello del singolo pagamento. */
export function metodoPagamento(raw: string | null | undefined): string {
  const g = gruppoMetodo(raw);
  return g === "riba" ? "ri.ba" : g === "rid" ? "rid" : g === "carta" ? "carta" : "bonifico";
}

/**
 * Le righe spuntate: di partenza quelle già scadute alla data dell'addebito, perché una Ri.Ba. che
 * scade la settimana prossima la banca non l'ha ancora ritirata. La scelta fatta a mano vince sempre.
 */
export const scelta = (r: { id: string; data: string }, giorno: string, aMano: ReadonlyMap<string, boolean>) =>
  aMano.get(r.id) ?? (!!r.data && r.data <= giorno);

const piuGiorni = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** L'addebito ancora aperto che copre questa scadenza: la stessa finestra di sette giorni del registro. */
export function distintaCheCopre(scadenza: string, metodo: string | null | undefined, registro: readonly RigaRegistro[]): RigaRegistro | null {
  if (!scadenza || gruppoMetodo(metodo) !== "riba") return null;
  const fine = piuGiorni(scadenza, 7);
  return registro
    .filter((r) => r.strumento === "riba" && r.stato !== "abbinata" && !!r.movimento_id && !!r.data && r.data >= scadenza && r.data <= fine)
    .sort((a, b) => a.data!.localeCompare(b.data!))[0] ?? null;
}

export interface EsitoInsieme<T> { fatte: T[]; errori: Array<{ voce: T; messaggio: string }> }

/** Una alla volta: un errore ferma quella riga, non le altre, e si sa quale. */
export async function unaAllaVolta<T>(voci: readonly T[], fai: (v: T) => Promise<unknown>, avanza?: (fatte: number) => void): Promise<EsitoInsieme<T>> {
  const esito: EsitoInsieme<T> = { fatte: [], errori: [] };
  for (const [i, voce] of voci.entries()) {
    try { await fai(voce); esito.fatte.push(voce); }
    catch (e) { esito.errori.push({ voce, messaggio: (e as { message?: string } | null)?.message || String(e) }); }
    avanza?.(i + 1);
  }
  return esito;
}
