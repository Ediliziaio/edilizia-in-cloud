import { isRendicontoQueryKey } from "./refreshRendicontoQueries";
import type { QueryClient } from "@tanstack/react-query";

// Le chiavi storiche non hanno tutte lo stesso ordine. Non usare un prefisso
// globale per compensare: farebbe ricaricare anche le altre commesse aperte.
const ORDER_FIRST = new Set([
  "consumi-materiali", "campo-materiali-gia-usati", "materiali-da-regolarizzare", "campo-da-approvare-conteggi",
  "order-campo-rapportini", "campo-rapportini-ordine", "order-diary-audit",
  "cronoprogramma-rapportini", "order-material-usage", "order-campo-fasi-nomi",
  "campo-lavoro-rapportino-oggi", "campo-ore-gia-registrate",
  "commessa-costi-da-completare", "previsto-reale-economia", "previsto-reale-rapportini", "rapportini-sottofase",
]);
const COMPANY_FIRST = new Set([
  "order-labor-cedolini",
  "giornale-rapportini-giorno", "rendiconto-fonti", "order-events", "costi-materiali-fasi", "campo-rapportino-gia-oggi",
  "campo-materiali-consegnati-rapportino", "campo-materiali-cantiere", "mezzi-arrivi-rapportini",
  // «Quanto è affidabile il conto» conta le ore ancora da approvare, la scheda del lavoro gli ultimi rapportini.
  "affidabilita-conto", "scheda-lavoro-rapportini",
]);
const WITH_COMPANY_SUFFIX = new Set([
  "consumi-materiali", "campo-materiali-gia-usati",
  "order-campo-rapportini", "order-diary-audit", "cronoprogramma-rapportini",
  "order-material-usage", "order-campo-fasi-nomi",
]);

/** Solo cache locali. Non sostituisce una transazione o la sincronizzazione tra dispositivi. */
export function refreshRapportinoQueries(qc: QueryClient, orderId: string | null | undefined, companyId?: string | null) {
  if (!orderId) return;
  void qc.invalidateQueries({ predicate: ({ queryKey }) => isRapportinoQueryKey(queryKey, orderId, companyId) });
}

export function isRapportinoQueryKey(queryKey: readonly unknown[], orderId: string, companyId?: string | null): boolean {
    const prefix = queryKey[0];
    if (typeof prefix !== "string") return false;
    if (isRendicontoQueryKey(queryKey, orderId, companyId)) return true;
    if (prefix === "campo-rapportini-sospesi" || prefix === "campo-rapportini-da-compilare")
      return !!companyId && queryKey[2] === companyId;
    if (prefix === "campo-mie-ore" || prefix === "campo-presenze-rapportini" ||
        // Il rapportino approvato scrive la presenza (20300103090000).
        prefix === "hr-giornate" || prefix === "hr-assenza-presenze" || prefix === "regia-rapportini" || prefix === "rapportini-da-approvare" ||
        prefix === "hr-labor-reconciliation" || prefix === "hr-month-closure" || prefix === "daily-hours") {
      if (companyId && queryKey[1] !== companyId) return false;
      return prefix !== "daily-hours" || queryKey[2] == null || queryKey[2] === orderId;
    }
    if (prefix === "rapportini-impieghi" || prefix === "commesse-rapportini" || prefix === "ufficio-da-approvare" || prefix === "ufficio-cantieri-oggi")
      return !!companyId && queryKey[1] === companyId;
    // Un articolo può essere consumato in più commesse della stessa azienda.
    if (prefix === "consumi-materiali" && queryKey[1] === "scorta") {
      return !!companyId && queryKey[2] === companyId;
    }
    if (prefix === "fabbisogno-materiali" || prefix === "piano-acquisti-computo") {
      return !!companyId && queryKey[1] === companyId
        && (queryKey[2] === orderId || (prefix === "fabbisogno-materiali" && queryKey[2] === "tutte"));
    }
    if (prefix === "generale-movimenti-operazione") {
      return (!companyId || queryKey[1] === companyId)
        && typeof queryKey[3] === "string" && queryKey[3].split(",").includes(orderId)
        && ["da-seguire", "rapportini", "lavorazioni", "cronoprogramma", "squadre"].includes(String(queryKey[6]));
    }
    if (ORDER_FIRST.has(prefix)) {
      if (queryKey[1] !== orderId) return false;
      return !WITH_COMPANY_SUFFIX.has(prefix) || !companyId || queryKey[2] == null || queryKey[2] === companyId;
    }
    return COMPANY_FIRST.has(prefix) && queryKey[2] === orderId && (!companyId || queryKey[1] === companyId);
}

/** Ricezione del solo evento già pubblicato dal server, senza altri canali Realtime. */
export function refreshRapportinoFromOrderEvent(qc: QueryClient, companyId: string, orderId: string, row: Record<string, unknown>): boolean {
  if (!companyId || !orderId || row.company_id !== companyId || row.order_id !== orderId ||
    row.event_type !== "reportino_cantiere") return false;
  refreshRapportinoQueries(qc, orderId, companyId);
  return true;
}
