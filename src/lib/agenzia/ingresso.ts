/**
 * Chi entra in un cliente dall'area agenzia lo deve sapere a ogni pagina, e deve poter tornare
 * dove era (stessi filtri, stesso periodo). Vale per la scheda del browser: sessionStorage.
 */
const CHIAVE = "agenzia_ingresso";

export interface IngressoAgenzia { companyId: string; cliente: string; operatore: string; ritorno: string }

export function segnaIngresso(i: IngressoAgenzia): void {
  try { sessionStorage.setItem(CHIAVE, JSON.stringify(i)); } catch { /* storage pieno o chiuso: la fascia semplicemente non compare */ }
}

export function leggiIngresso(): IngressoAgenzia | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(CHIAVE) ?? "null") as Partial<IngressoAgenzia> | null;
    // Il ritorno è sempre una pagina dell'area agenzia: niente indirizzi presi da fuori.
    if (!v || typeof v.companyId !== "string" || typeof v.ritorno !== "string" || !v.ritorno.startsWith("/agenzia")) return null;
    return { companyId: v.companyId, cliente: String(v.cliente ?? ""), operatore: String(v.operatore ?? ""), ritorno: v.ritorno };
  } catch { return null; }
}

export function dimenticaIngresso(): void {
  try { sessionStorage.removeItem(CHIAVE); } catch { /* niente da fare */ }
}
