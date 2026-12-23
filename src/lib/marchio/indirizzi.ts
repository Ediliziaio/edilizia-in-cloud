/**
 * I nomi `….ediliziaincloud.com` che usa la piattaforma: chi li sceglieva come sottodominio lo salvava senza errori, ma
 * quell'indirizzo restava per sempre della piattaforma.
 */
export const SOTTODOMINI_RISERVATI: ReadonlySet<string> = new Set(["www", "app", "admin", "clienti", "lavori", "commercialista", "referral"]);
