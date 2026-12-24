import { emailAffidabile } from "../../../../supabase/functions/_shared/leadScraperEmail";
/**
 * Logica pura del Lead Scraper (pagina super admin), senza React.
 */

/** Cosa sa la edge `stato_fonti`: chiave presente sì/no. null = funzione vecchia, non lo so. */
export interface StatoFonti {
  fonti: Record<string, boolean>;
  provider: Record<string, boolean>;
}

/**
 * Nome della lista (tag dei contatti) con cui i lead entrano nell'Outreach:
 * «Registro Imprese · ATECO 41 · MI» → «scraper-registro-imprese-ateco-41-mi».
 * La lista poi si arruola da Outreach › Lead & Liste, che è l'unica strada con
 * caselle riscaldate, brand, freni e blocklist.
 */
export function listaDaRicerca(etichetta: string | null | undefined): string {
  const base = (etichetta || "lead")
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    .slice(0, 48).replace(/-+$/, "");
  return `scraper-${base || "lead"}`;
}

/** Il nome scritto a mano diventa un tag pulito (minuscolo, trattini). Vuoto → null. */
export function pulisciLista(testo: string): string | null {
  const t = testo.trim().toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9:_-]/g, "").replace(/-+/g, "-").replace(/^-+|-+$/g, "");
  return t ? t.slice(0, 60) : null;
}

/** Riepilogo del salvataggio nel CRM: ogni lead che non entra ha un motivo. */
export function esitoSalvataggioCrm(d: Record<string, number>): string {
  // Dal 18/12 i lead già nel CRM vengono collegati e messi nella lista
  // (in_lista): «già nel CRM» non vuol più dire «perso».
  const conLista = d.in_lista != null;
  return [
    d.duplicates ? `${d.duplicates} già nel CRM${conLista ? ", collegati" : ""}` : null,
    d.suppressed ? `${d.suppressed} in opt-out, esclusi` : null,
    d.skipped ? `${d.skipped} già salvati prima` : null,
    d.failed ? `${d.failed} non salvati per errore` : null,
    d.opportunities ? `${d.opportunities} opportunità create` : null,
    d.opp_senza_pipeline ? `${d.opp_senza_pipeline} senza opportunità: nessuna pipeline` : null,
    d.email_da_verificare ? `${d.email_da_verificare} con email ipotizzata, salvata nelle note e non arruolabile` : null,
  ].filter(Boolean).join(" · ");
}

/** Quanti lead sono finiti nella lista: il numero che conta per l'arruolamento. */
export function entratiNellaLista(d: Record<string, number>): number {
  return d.in_lista ?? d.pushed ?? 0;
}

/** Stato di un contatto nell'Outreach: se è in più sequenze vince quello che dice di più. */
const PRIORITA_OUTREACH = ["replied", "bounced", "opted_out", "active", "paused", "completed", "stopped"] as const;
const ETICHETTE_OUTREACH: Record<string, { testo: string; cls: string }> = {
  replied: { testo: "ha risposto", cls: "text-emerald-700 dark:text-emerald-400" },
  bounced: { testo: "rimbalzata", cls: "text-red-700 dark:text-red-400" },
  opted_out: { testo: "opt-out", cls: "text-red-700 dark:text-red-400" },
  active: { testo: "in sequenza", cls: "text-foreground" },
  paused: { testo: "in pausa", cls: "text-orange-700 dark:text-orange-400" },
  completed: { testo: "sequenza finita", cls: "text-muted-foreground" },
  stopped: { testo: "fermata", cls: "text-muted-foreground" },
};
export function statoOutreachContatto(stati: string[]): { stato: string; testo: string; cls: string } | null {
  const stato = PRIORITA_OUTREACH.find((p) => stati.includes(p)) ?? stati[0];
  if (!stato) return null;
  return { stato, ...(ETICHETTE_OUTREACH[stato] ?? { testo: stato, cls: "text-muted-foreground" }) };
}

/**
 * Un lead che «Arruola in sequenza» può davvero raggiungere: email affidabile e
 * non PEC (l'Outreach le salta), non già cliente. Prima «Sel. con email»
 * prendeva anche PEC e indirizzi ipotizzati.
 */
export function leadArruolabile(r: { email: string | null; email_status: string | null; is_existing_customer?: boolean | null }): boolean {
  return !!r.email && r.email_status !== "pec" && emailAffidabile(r.email_status) && !r.is_existing_customer;
}

/** Lo stesso «hot» per il contatore e per il filtro (prima erano due definizioni). */
export function leadHot(r: { ai_label: string | null; intent_score: number | null }): boolean {
  return r.ai_label === "hot" || (r.intent_score != null && r.intent_score >= 70);
}
