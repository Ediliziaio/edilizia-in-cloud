/**
 * Che cosa manca in una scheda persona (22/12/2026): su 434 schede l'IBAN era in una e il codice fiscale in 88, e
 * nessuno lo vedeva. Quali dati servono lo decide l'azienda; senza una scelta valgono i consigliati.
 */
import type { HrProfilo } from "@/types/hr";

type Scheda = "anagrafica" | "ruolo" | "contratto";
interface DatoScheda {
  chiave: string; etichetta: string; scheda: Scheda;
  /** Il campo da mettere a fuoco. */
  campo: string;
  consigliato?: boolean;
  /** Non si chiede a chi ha partita IVA: non riceve uno stipendio e non viene assunto. */
  soloDipendenti?: boolean;
  presente: (p: Partial<HrProfilo>) => boolean;
}
const c = (v: unknown) => typeof v === "string" ? !!v.trim() : v != null;

export const DATI_SCHEDA: DatoScheda[] = [
  { chiave: "codice_fiscale", etichetta: "Codice Fiscale", scheda: "anagrafica", campo: "hr-cf", consigliato: true, presente: (p) => c(p.codice_fiscale) },
  { chiave: "data_nascita", etichetta: "Data di nascita", scheda: "anagrafica", campo: "hr-nascita", consigliato: true, presente: (p) => c(p.data_nascita) },
  { chiave: "telefono", etichetta: "Telefono", scheda: "anagrafica", campo: "hr-telefono", consigliato: true, presente: (p) => c(p.telefono) || c(p.telefono_privato) },
  { chiave: "email", etichetta: "Email", scheda: "anagrafica", campo: "hr-email", presente: (p) => c(p.email) || c(p.email_privata) },
  { chiave: "residenza", etichetta: "Residenza", scheda: "anagrafica", campo: "hr-indirizzo", presente: (p) => c(p.indirizzo) && c(p.citta_residenza) },
  { chiave: "emergenza", etichetta: "Contatto di emergenza", scheda: "anagrafica", campo: "hr-emergenza-telefono", consigliato: true, presente: (p) => c(p.contatto_emergenza_telefono) },
  { chiave: "mansione", etichetta: "Mansione", scheda: "ruolo", campo: "hr-mansione", presente: (p) => c(p.mansione) },
  { chiave: "sede", etichetta: "Sede", scheda: "ruolo", campo: "hr-sede", presente: (p) => c(p.sede_id) },
  { chiave: "tipo_contratto", etichetta: "Tipo di contratto", scheda: "contratto", campo: "hr-tipo-contratto", presente: (p) => c(p.tipo_contratto) },
  { chiave: "data_assunzione", etichetta: "Data di assunzione", scheda: "contratto", campo: "hr-assunzione", consigliato: true, soloDipendenti: true, presente: (p) => c(p.data_assunzione) },
  { chiave: "matricola", etichetta: "Matricola", scheda: "contratto", campo: "hr-matricola", soloDipendenti: true, presente: (p) => c(p.matricola) },
  { chiave: "iban", etichetta: "IBAN per lo stipendio", scheda: "contratto", campo: "hr-iban", consigliato: true, soloDipendenti: true, presente: (p) => c(p.iban) },
];

export const DATI_CONSIGLIATI = DATI_SCHEDA.filter((d) => d.consigliato).map((d) => d.chiave);

/** Chi ha cessato il rapporto non è una scheda da completare. */
export function datiMancanti(p: Partial<HrProfilo>, richiesti: readonly string[]): DatoScheda[] {
  if (p.attivo === false) return [];
  return DATI_SCHEDA.filter((d) => richiesti.includes(d.chiave) && !(d.soloDipendenti && p.tipo_contratto === "partita_iva") && !d.presente(p));
}
