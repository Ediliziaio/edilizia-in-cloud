const RADICI_PIATTAFORMA = ["ediliziaincloud.com", "ediliziaincloud.it"];

/** Il dominio proprio di un'azienda (gestionale.azienda.it): né nostro, né un'anteprima, né la macchina locale. */
export function eDominioProprio(host: string): boolean {
  const h = host.toLowerCase();
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":")) return false;
  return ![...RADICI_PIATTAFORMA, "pages.dev"].some((radice) => h === radice || h.endsWith(`.${radice}`));
}

/**
 * I nomi `….ediliziaincloud.com` che usa la piattaforma: chi li sceglieva come sottodominio lo salvava senza errori, ma
 * quell'indirizzo restava per sempre della piattaforma.
 */
export const SOTTODOMINI_RISERVATI: ReadonlySet<string> = new Set(["www", "app", "admin", "clienti", "lavori", "commercialista", "referral"]);
