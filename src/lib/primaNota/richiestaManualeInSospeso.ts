import type { RichiestaRegistrazioneManuale } from "./possibiliDuplicati";

const PREFISSO = "prima-nota:manuale:v1:";
const TTL = 24 * 60 * 60 * 1000;
export interface RichiestaInSospeso {
  richiesta: RichiestaRegistrazioneManuale;
  salvataIl: number;
  scadeIl: number;
}
const chiave = (attore: string, company: string) => `${PREFISSO}${encodeURIComponent(attore)}:${encodeURIComponent(company)}`;
const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const uuid = (v: unknown): v is string => typeof v === "string" && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(v);
const testoOpzionale = (v: unknown) => v == null || typeof v === "string";

/** Il deposito contiene solo il DTO necessario al replay. Nessun File, credenziale o contenuto allegato. */
export function validaRichiesta(value: unknown, company: string): RichiestaRegistrazioneManuale {
  if (!obj(value) || value.companyId !== company || !uuid(value.id) || !obj(value.dati) ||
    !(value.impronta === null || typeof value.impronta === "string") || typeof value.conferma !== "boolean") throw new Error("Richiesta in sospeso non valida");
  const d = value.dati;
  if (!['entrata', 'uscita'].includes(String(d.direction)) || typeof d.category !== "string" ||
    typeof d.description !== "string" || typeof d.amount !== "number" || !Number.isFinite(d.amount) || d.amount <= 0 ||
    typeof d.entry_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d.entry_date)) throw new Error("Dati della richiesta in sospeso non validi");
  const optional = ['payment_method', 'reference_number', 'account_label', 'bank_account_id', 'conto_liquidita_id',
    'supplier_id', 'order_id', 'invoice_id', 'attachment_url', 'attachment_name', 'notes'] as const;
  for (const k of optional) if (!testoOpzionale(d[k])) throw new Error("Campo della richiesta in sospeso non valido");
  const dati: RichiestaRegistrazioneManuale['dati'] = { direction: d.direction as "entrata" | "uscita", category: d.category,
    description: d.description, amount: d.amount, entry_date: d.entry_date };
  for (const k of optional) if (k in d) Object.assign(dati, { [k]: d[k] });
  return { companyId: company, id: value.id, dati, impronta: value.impronta as string | null, conferma: value.conferma };
}
export function leggiRichiestaInSospeso(attore: string, company: string): RichiestaInSospeso | null {
  const raw = sessionStorage.getItem(chiave(attore, company));
  if (!raw) return null;
  if (raw.length > 100_000) throw new Error("Richiesta in sospeso troppo grande");
  const value: unknown = JSON.parse(raw);
  if (!obj(value) || value.attore !== attore || typeof value.salvataIl !== "number" || !Number.isFinite(value.salvataIl) ||
    typeof value.scadeIl !== "number" || !Number.isFinite(value.scadeIl)) throw new Error("Deposito delle richieste non valido");
  // Il TTL segnala la necessità di verifica: non autorizza mai un nuovo UUID per un vecchio invio incerto.
  return { richiesta: validaRichiesta(value.richiesta, company), salvataIl: value.salvataIl, scadeIl: value.scadeIl };
}
export function conservaRichiesta(attore: string, richiesta: RichiestaRegistrazioneManuale): RichiestaInSospeso {
  if (!attore) throw new Error("Utente non disponibile");
  const canonical = validaRichiesta(JSON.parse(JSON.stringify(richiesta)), richiesta.companyId);
  const precedente = leggiRichiestaInSospeso(attore, richiesta.companyId);
  if (precedente && JSON.stringify(precedente.richiesta) !== JSON.stringify(canonical)) throw new Error("Esiste un’altra richiesta da verificare");
  const value = precedente ?? { richiesta: canonical, salvataIl: Date.now(), scadeIl: Date.now() + TTL };
  const raw = JSON.stringify({ attore, ...value });
  if (raw.length > 100_000) throw new Error("Richiesta troppo grande per il recupero");
  sessionStorage.setItem(chiave(attore, richiesta.companyId), raw);
  if (sessionStorage.getItem(chiave(attore, richiesta.companyId)) !== raw) throw new Error("Richiesta non conservata");
  return value;
}
export function rimuoviRichiesta(attore: string, company: string, id: string): void {
  const corrente = leggiRichiestaInSospeso(attore, company);
  if (corrente?.richiesta.id === id) sessionStorage.removeItem(chiave(attore, company));
}
export function pulisciAltriAttori(attore: string | null): void {
  const consentito = attore ? `${PREFISSO}${encodeURIComponent(attore)}:` : null;
  for (const key of Object.keys(sessionStorage)) {
    if (key.startsWith(PREFISSO) && (!consentito || !key.startsWith(consentito))) sessionStorage.removeItem(key);
  }
}
