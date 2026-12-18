import { parseItalianNumber } from "@/lib/tariffe/prezziarioImport";

/** Calcoli della Dashboard CRM di piattaforma che non dipendono dallo schermo. */

export interface StadioImbuto {
  label: string;
  /** null = dato non misurato (diverso da zero). */
  n: number | null;
}

/** Il passaggio che perde di più, saltando gli stadi che nessuno misura. */
export function colloDiBottiglia(stadi: StadioImbuto[]) {
  const misurati = stadi.filter((s): s is { label: string; n: number } => s.n != null);
  let peggiore: { quota: number; da: string; a: string } | null = null;
  for (let i = 1; i < misurati.length; i++) {
    const prima = misurati[i - 1];
    if (prima.n <= 0) continue;
    const quota = misurati[i].n / prima.n;
    if (quota < 1 && (!peggiore || quota < peggiore.quota)) peggiore = { quota, da: prima.label, a: misurati[i].label };
  }
  return peggiore;
}

/** Percentuale leggibile anche quando è piccola: 0,3% invece di 0%. */
export function percentuale(quota: number): string {
  const p = quota * 100;
  if (p > 0 && p < 0.1) return "<0,1%";
  return `${p.toLocaleString("it-IT", { maximumFractionDigits: p < 10 ? 1 : 0 })}%`;
}

export interface MessaggioChat {
  wa_chat_id: string | null;
  direction: string | null;
  created_at: string;
}

/**
 * Chat scritte da noi e chat in cui poi hanno risposto. I messaggi ricevuti diviso
 * i messaggi inviati non è un tasso di risposta: tre risposte della stessa persona
 * ne valevano tre.
 */
export function rispostePerChat(messaggi: MessaggioChat[]) {
  const primoInvio = new Map<string, number>();
  const ultimaEntrata = new Map<string, number>();
  for (const m of messaggi) {
    if (!m.wa_chat_id) continue;
    const t = new Date(m.created_at).getTime();
    if (m.direction === "outbound") primoInvio.set(m.wa_chat_id, Math.min(t, primoInvio.get(m.wa_chat_id) ?? Infinity));
    else if (m.direction === "inbound") ultimaEntrata.set(m.wa_chat_id, Math.max(t, ultimaEntrata.get(m.wa_chat_id) ?? -Infinity));
  }
  let risposte = 0;
  for (const [chat, t] of primoInvio) if ((ultimaEntrata.get(chat) ?? -Infinity) > t) risposte++;
  return { scritte: primoInvio.size, risposte };
}

/** «1.500» scritto da un italiano è millecinquecento, non uno e mezzo. */
export function importoSpesa(testo: string): number | null {
  const t = testo.replace(/[€\s]/g, "");
  return parseItalianNumber(/^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t);
}

const SEGNAPOSTO = new Set(["da chiedere", "da definire", "da verificare", "nessuna", "nessuno", "n/a", "n.d.", "nd", "test", "prova", "privato", "x", "-", "—"]);
/** Nomi azienda scritti per riempire il campo: non sono aziende. */
export const eSegnaposto = (nome: string) => SEGNAPOSTO.has(nome.trim().toLowerCase());

/**
 * Liste fredde caricate in blocco in rubrica (luglio e settembre 2026, 96.000 righe).
 * Non si sono fatte avanti loro: contarle tra i «lead nuovi» dava 96.455 lead in un
 * anno contro i circa 300 veri. Una lista nuova va aggiunta qui.
 */
export const LISTE_IMPORTATE = ["aziende.it", "mailerfind", "crm_export", "import-excel-settori", "ANFIT", "PVC Forum Italia", "distributore_partner"];

/** Filtro `.or()` che lascia fuori le liste importate e tiene chi non ha una fonte. */
export const SENZA_LISTE_IMPORTATE = `source.is.null,source.not.in.(${LISTE_IMPORTATE.map((f) => `"${f}"`).join(",")})`;
