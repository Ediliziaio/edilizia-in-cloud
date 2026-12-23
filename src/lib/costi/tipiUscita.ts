/**
 * Le uscite piccole e ripetute, viste per tipo (22/12/2026).
 *
 * La banca scrive nella causale data, codice o beneficiario: «Commissioni del 12.10.26 … INAIL» e
 * «Commissioni disposizione bonifico rif. B1VT2» sono la stessa spesa con due nomi diversi, e cento
 * righe da cinquanta centesimi nascondono le poche che contano. Qui si riconosce il tipo: serve al
 * filtro e a proporre il conto, l'elenco resta uno solo con una riga per uscita.
 *
 * Si guarda come COMINCIA il nome, mai una parola in mezzo: la causale di un bonifico a un agente può
 * contenere «commissioni» senza essere una spesa di banca.
 */
import type { RigaUscitaFiltrabile } from "@/lib/costi/filtriUscite";
import { daClassificare, leggiNoteUscita } from "@/lib/costi/dettaglioUscita";
import { nomeConto, risolviConto, type ContoUscita } from "@/lib/costi/contoUscita";

type Base = Pick<RigaUscitaFiltrabile, "name" | "notes">;
export interface TipoUscita { chiave: string; etichetta: string; conto: "banca" | "tasse" }

const TIPI = {
  bonifici: { chiave: "tipo:bonifici", etichetta: "Commissioni su bonifici", conto: "banca" },
  incassi: { chiave: "tipo:incassi", etichetta: "Commissioni su incassi", conto: "banca" },
  pagamenti: { chiave: "tipo:pagamenti", etichetta: "Commissioni su pagamenti", conto: "banca" },
  altre: { chiave: "tipo:commissioni", etichetta: "Altre commissioni bancarie", conto: "banca" },
  conto: { chiave: "tipo:conto", etichetta: "Canone e spese del conto", conto: "banca" },
  bollo: { chiave: "tipo:bollo", etichetta: "Imposta di bollo", conto: "tasse" },
} as const satisfies Record<string, TipoUscita>;

export const TIPI_USCITA: readonly TipoUscita[] = Object.values(TIPI);

/** Le provvigioni a persone si chiamano «commissioni» anche loro, ma non sono della banca. */
const A_PERSONE = /agent[ei]|vendit|procacciat|segnalator|mediazion|mediator|intermedia|immobiliar|provvigion/;

export function tipoUscita(r: Base): TipoUscita | null {
  const n = r.name.toLowerCase().trim();
  if (/^imposta (di )?bollo\b/.test(n)) return TIPI.bollo;
  if (/^(canone\b.*\b(conto|c\/c)\b|competenze\b.*\b(spese|conto|oneri)\b|recupero spese\b|spese (di )?tenuta conto\b)/.test(n)) return TIPI.conto;
  if (!/^(comm\.|commission[ei]\b)/.test(n) || A_PERSONE.test(n)) return null;
  if (/bonific|\bsct\b/.test(n)) return TIPI.bonifici;
  if (/incass|\bsbf\b|\bsepa\b|\bri\.?ba\b|distint/.test(n)) return TIPI.incassi;
  if (/bollettin|cbill|pagopa|freccia|\bf24\b|^commission[ei]:? del \d/.test(n)) return TIPI.pagamenti;
  return /banc|assegn|recupero|\bpos\b|\bconto\b/.test(n) || leggiNoteUscita(r.notes).movimentoBancaId ? TIPI.altre : null;
}

/**
 * Le commissioni di banca nascono a decine con lo stesso nome e un codice diverso in coda
 * («Comm. richiesta incasso SEPA B2C · e4369482»): la chiave toglie il codice e le cifre.
 */
export function chiaveSimile(nome: string): string {
  return nome.split(" · ")[0].toLowerCase().replace(/\b[0-9a-f]{6,}\b/g, "").replace(/[0-9]+/g, "").replace(/\s+/g, " ").trim();
}

/** Vuota = nome senza parole: non si raggruppa con niente. */
export const chiaveTipo = (r: Base) => tipoUscita(r)?.chiave ?? chiaveSimile(r.name);

/** «spese bancarie» e «spese_bancarie» sono lo stesso conto scritto in due modi. */
const norma = (s: string) => s.toLowerCase().replace(/[_\s]+/g, " ").trim();

export interface Proposta { conto: string; volte: number }

/**
 * Il conto di un'uscita che non ce l'ha: prima quello usato di più in azienda per lo stesso tipo,
 * poi, per le spese di banca e i bolli, quello che il nome dice da sé. `volte` 0 = dal nome.
 */
export function creaProposte<T extends Base & { id: string; category: string | null }>(
  tutte: readonly T[], piano: ContoUscita[] | null | undefined, conti: readonly string[],
): (r: Base) => Proposta | null {
  const usati = new Map<string, Map<string, number>>();
  for (const r of tutte) {
    const k = chiaveTipo(r);
    if (!k || daClassificare(r.category)) continue;
    const scritto = String(r.category).trim();
    // Senza piano vale la scrittura dell'elenco dei conti, così non ne nascono due uguali.
    const c = piano ? scritto : conti.find(x => norma(x) === norma(scritto)) ?? scritto;
    // In un piano dei conti si propone solo un conto che c'è ancora.
    if (piano && !risolviConto(piano, c)) continue;
    const m = usati.get(k) ?? new Map<string, number>();
    m.set(c, (m.get(c) ?? 0) + 1);
    usati.set(k, m);
  }
  const daSe = (tipo: TipoUscita["conto"]): string | null => {
    const nomi = tipo === "banca" ? ["spese bancarie", "commissioni bancarie", "oneri bancari"] : ["tasse e imposte", "imposte e tasse", "tasse imposte", "tasse"];
    if (piano) {
      for (const n of nomi) { const c = risolviConto(piano, n); if (c) return nomeConto(c); }
      return null;
    }
    for (const n of nomi) { const c = conti.find(x => norma(x) === n); if (c) return c; }
    return null;
  };
  return r => {
    if (piano === undefined) return null;
    const k = chiaveTipo(r);
    if (!k) return null;
    let migliore: Proposta | null = null;
    for (const [conto, volte] of usati.get(k) ?? []) if (!migliore || volte > migliore.volte) migliore = { conto, volte };
    if (migliore) return migliore;
    const tipo = tipoUscita(r);
    const conto = tipo && daSe(tipo.conto);
    return conto ? { conto, volte: 0 } : null;
  };
}
