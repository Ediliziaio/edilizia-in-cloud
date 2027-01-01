/**
 * Mappature di stato cross-modulo per i preventivi → 5 stati unificati.
 *
 * SINGLE SOURCE OF TRUTH lato client. La vista DB `v_preventivi_unificati`
 * (migration 20270915000000) rispecchia ESATTAMENTE queste mappe nelle sue
 * espressioni CASE: se modifichi una mappa qui, aggiorna anche la vista (e il
 * test `preventiviUnificati.test.ts` lo verifica).
 *
 * Stati unificati: bozza | in_corso | vinto | perso | altro
 */
import { normalizzaStatoPreventivo } from "../../../supabase/functions/_shared/statoPreventivo";

export type UnifiedStato = "bozza" | "in_corso" | "vinto" | "perso" | "altro";

/** quotes.status — valori italiani correnti + legacy inglesi/misti (robustezza). */
export function mapClassicoStato(s: string | null | undefined): UnifiedStato {
  switch (s) {
    case "bozza":
    case "draft":
      return "bozza";
    case "inviata":
    case "sent":
    case "viewed":
    case "visualizzata":
    case "pending":
      return "in_corso";
    case "accettata":
    case "accepted":
    case "firmata":
    case "signed":
    case "convertita":
      return "vinto";
    case "rifiutata":
    case "rejected":
    case "scaduta":
    case "expired":
      return "perso";
    default:
      return "altro";
  }
}

/** Validità passata senza risposta. La vista del database lo mette fra i persi, ma nessuno ha detto di no: chi conta
 *  le perdite o la conversione lo tiene a parte. */
export const eScaduto = (s: string | null | undefined) => normalizzaStatoPreventivo(s) === "scaduta";

/**
 * Lo stato di un preventivo di modulo che ha il suo documento di firma (18/12/2026): comanda quello, come nella
 * pagina del preventivo. Prima l'elenco leggeva solo il progetto e diceva «Bozza» di un'offerta inviata o scaduta.
 * Un progetto chiuso a mano resta chiuso, e un documento mai mandato non dice niente.
 */
export function statoConFirma(progetto: UnifiedStato, firma: { status: string | null; sent_at: string | null } | null | undefined): UnifiedStato {
  if (!firma || (progetto !== "bozza" && progetto !== "in_corso")) return progetto;
  const stato = normalizzaStatoPreventivo(firma.status);
  if (stato === "bozza") return firma.sent_at ? "bozza" : progetto;
  return mapClassicoStato(stato);
}

/** sr_progetti.stato (enum sr_stato_progetto). */
export function mapSerramentiStato(s: string | null | undefined): UnifiedStato {
  switch (s) {
    case "bozza":
      return "bozza";
    case "da_consegnare":
    case "consegnato":
    case "in_valutazione":
      return "in_corso";
    case "accettato":
      return "vinto";
    case "rifiutato":
    case "scaduto":
      return "perso";
    default:
      return "altro";
  }
}

/** rst_progetti.stato (CHECK constraint, stessi valori di sr_stato_progetto). */
export function mapRistrutturazioneStato(s: string | null | undefined): UnifiedStato {
  switch (s) {
    case "bozza":
      return "bozza";
    case "da_consegnare":
    case "consegnato":
    case "in_valutazione":
      return "in_corso";
    case "accettato":
      return "vinto";
    case "rifiutato":
    case "scaduto":
      return "perso";
    default:
      return "altro";
  }
}

/** fv_progetti.stato (enum). */
export function mapFotovoltaicoStato(s: string | null | undefined): UnifiedStato {
  switch (s) {
    case "bozza":
      return "bozza";
    case "configurato":
    case "emesso":
      return "in_corso";
    case "firmato":
      return "vinto";
    case "annullato":
      return "perso";
    default:
      return "altro";
  }
}
