/**
 * «Primi passi» (25/12/2026): le cinque cose che portano un'azienda nuova alla prima commessa vera, riconosciute dai
 * dati e mai da una spunta. Preventivo, fatturazione e i passi scritti dal superadmin stanno dopo, sotto «Quando vuoi».
 */
export type ChiavePasso = "dati" | "cliente" | "commessa" | "collaboratore" | "rapportino";

export interface PassoGuida {
  chiave: ChiavePasso;
  titolo: string;
  perche: string;
  azione: string;
  to: string;
  /** La chiave del passo nel modello del superadmin, per ritrovare ciò che è già stato segnato. */
  controllo: string;
}

export const PASSI: readonly PassoGuida[] = [
  { chiave: "dati", titolo: "Dati dell'azienda", perche: "Partita IVA e sede compaiono sui documenti", azione: "Completa i dati", to: "/azienda/impostazioni/profilo", controllo: "has_company_profile" },
  { chiave: "cliente", titolo: "Primo cliente", perche: "Bastano nome e cognome, il resto lo aggiungi dopo", azione: "Aggiungi un cliente", to: "/azienda/clienti/nuovo", controllo: "has_first_customer" },
  { chiave: "commessa", titolo: "Prima commessa", perche: "Cliente, lavoro e importo", azione: "Crea la commessa", to: "/azienda/ordini/nuovo", controllo: "has_first_order" },
  { chiave: "collaboratore", titolo: "Primo collaboratore", perche: "Chi lavora con te, in ufficio o in cantiere", azione: "Aggiungi una persona", to: "/azienda/impostazioni/persone", controllo: "has_team_member" },
  { chiave: "rapportino", titolo: "Primo rapportino", perche: "Le ore e il lavoro della giornata in cantiere", azione: "Scrivi un rapportino", to: "/azienda/ordini?tab=rapportini", controllo: "has_first_report" },
];

const ALIAS: Record<string, string> = {
  has_customers: "has_first_customer",
  has_orders: "has_first_order",
  has_staff: "has_team_member",
  has_quote: "has_first_quote",
};
export const chiaveControllo = (k: string | null): string | null => (k ? ALIAS[k] ?? k : null);

export interface PassoModello { id: string; title: string; auto_check_key: string | null; action_url: string | null }

export interface StatoGuida {
  passi: (PassoGuida & { fatto: boolean })[];
  fatti: number;
  prossimo: (PassoGuida & { fatto: boolean }) | null;
  altri: { id: string; titolo: string; to: string }[];
}

/**
 * @param controlli ciò che dicono i dati adesso; manca una chiave = non si è riusciti a leggerla, e il passo resta da fare
 * @param segnati i passi del modello già raggiunti in passato: restano fatti anche se poi il dato è stato cancellato
 */
export function statoGuida(
  modello: readonly PassoModello[], segnati: ReadonlySet<string>, controlli: Partial<Record<string, boolean>>, raggiungibile: (to: string) => boolean,
): StatoGuida {
  const fatto = (controllo: string) =>
    controlli[controllo] === true || modello.some((m) => chiaveControllo(m.auto_check_key) === controllo && segnati.has(m.id));
  const passi = PASSI.filter((p) => raggiungibile(p.to)).map((p) => ({ ...p, fatto: fatto(p.controllo) }));
  const guidati = new Set(PASSI.map((p) => p.controllo));
  const altri = modello.flatMap((m) => {
    const chiave = chiaveControllo(m.auto_check_key);
    if (!m.action_url || !raggiungibile(m.action_url) || segnati.has(m.id)) return [];
    if (chiave && (guidati.has(chiave) || controlli[chiave] === true)) return [];
    return [{ id: m.id, titolo: m.title, to: m.action_url }];
  });
  return { passi, fatti: passi.filter((p) => p.fatto).length, prossimo: passi.find((p) => !p.fatto) ?? null, altri };
}

const GIORNI_NUOVA = 60;
/** Un'azienda avviata non si trova la guida davanti: si mostra da sola nei primi due mesi, poi solo a chi la riapre. */
export function aziendaNuova(creata: string | null | undefined, adesso = Date.now()): boolean {
  const nata = creata ? Date.parse(creata) : NaN;
  return Number.isFinite(nata) && adesso - nata < GIORNI_NUOVA * 86_400_000;
}

/** Dove si riapre: Impostazioni e ricerca portano qui. */
export const RIAPRI_GUIDA = "/azienda/attivita?tab=attivita&guida=1";
export type SceltaGuida = "chiusa" | "aperta" | null;
/** Il nome di prima: chi l'aveva chiusa («1») la ritrova chiusa. */
const nomeMemoria = (companyId: string) => `eic-onboarding-dismissed-${companyId}`;
export function leggiScelta(companyId: string): SceltaGuida {
  try {
    const v = localStorage.getItem(nomeMemoria(companyId));
    return v === "1" ? "chiusa" : v === "0" ? "aperta" : null;
  } catch { return null; }
}
export function ricordaScelta(companyId: string, scelta: "chiusa" | "aperta"): void {
  try { localStorage.setItem(nomeMemoria(companyId), scelta === "chiusa" ? "1" : "0"); } catch { /* memoria non disponibile: vale fino al ricaricamento */ }
}
