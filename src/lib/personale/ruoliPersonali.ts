/**
 * Chi può aprire le proprie Ore, Ferie e Cedolini («Il mio stato»). Venditori e call center dal 22/12/2026: sono
 * persone con contratto, ferie e buste paga come le altre. Vedono solo i propri dati, lo decide il database.
 */
const SEMPRE: readonly string[] = ["company_staff", "company_admin"];
const CON_SCHEDA: readonly string[] = ["salesperson", "call_center"];

export const apreDatiPersonali = (ruolo: string | null | undefined) => !!ruolo && (SEMPRE.includes(ruolo) || CON_SCHEDA.includes(ruolo));

/** Nella barra: un venditore a provvigione senza scheda del personale non ha niente da vedere. */
export const mostraIlMioStato = (ruolo: string | null | undefined, conScheda: boolean) =>
  apreDatiPersonali(ruolo) && (conScheda || SEMPRE.includes(ruolo!));
