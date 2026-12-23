/**
 * I dati che servono al consulente del lavoro, da compilare in fila (22/12/2026): a 201 persone mancava il codice
 * fiscale e a 192 la data di assunzione, e l'unica strada era aprire una scheda alla volta. Dalle schede incomplete si
 * scrive lì anche il cellulare: al consulente non serve, ma senza non si può dare l'app.
 */
import type { HrProfilo } from "@/types/hr";
import { cellulareValido, stessoCellulare } from "@/lib/personale/cellulare";
import { codiceFiscaleValido } from "@/lib/preventivatore/datiFiscaliCliente";
import { datiDaCodiceFiscale } from "@/lib/personale/schedaPersona";
import { codiceCognome, codiceNome } from "../../../supabase/functions/_shared/clienteOperativoDaFattura";

export type CampoDati = "codice_fiscale" | "data_assunzione" | "telefono";
export const CAMPI_CONSULENTE: readonly CampoDati[] = ["codice_fiscale", "data_assunzione"];
export const CAMPI_E_CELLULARE: readonly CampoDati[] = [...CAMPI_CONSULENTE, "telefono"];
export type BozzaDati = Partial<Record<CampoDati, string>>;
type Persona = Pick<HrProfilo, "id" | "nome" | "cognome" | "attivo" | "tipo_contratto" | "codice_fiscale" | "data_assunzione" | "data_cessazione" | "data_nascita" | "sesso"> & Partial<Pick<HrProfilo, "telefono" | "telefono_privato">>;

const pulisciCf = (v?: string | null) => (v ?? "").replace(/\s+/g, "").toUpperCase();
export const nomePersona = (p: Pick<Persona, "nome" | "cognome">) => [p.cognome, p.nome].filter(Boolean).join(" ");

/** A chi ha partita IVA il consulente non fa la busta paga: gli si chiede solo il cellulare. */
export function campiMancanti(p: Persona, campi: readonly CampoDati[] = CAMPI_CONSULENTE): CampoDati[] {
  if (!p.attivo) return [];
  const autonomo = p.tipo_contratto === "partita_iva";
  const manca: Record<CampoDati, boolean> = {
    codice_fiscale: !autonomo && !pulisciCf(p.codice_fiscale), data_assunzione: !autonomo && !p.data_assunzione,
    telefono: !p.telefono?.trim() && !p.telefono_privato?.trim(),
  };
  return campi.filter((c) => manca[c]);
}
export const senzaDatiConsulente = <P extends Persona>(profili: readonly P[], campi?: readonly CampoDati[]): P[] =>
  profili.filter((p) => campiMancanti(p, campi).length > 0).sort((a, b) => nomePersona(a).localeCompare(nomePersona(b), "it"));

/** Le prime sei lettere del codice fiscale vengono da cognome e nome: se non tornano, forse è quello di un altro. */
export function cfDiAltraPersona(cf: string, p: Pick<Persona, "nome" | "cognome">): boolean {
  const c = pulisciCf(cf);
  if (c.length !== 16 || !p.nome?.trim() || !p.cognome?.trim()) return false;
  const lettere = (cognome: string, nome: string) => codiceCognome(cognome) + codiceNome(nome);
  // Nome e cognome scritti al contrario capitano spesso: non è un'altra persona.
  return c.slice(0, 6) !== lettere(p.cognome, p.nome) && c.slice(0, 6) !== lettere(p.nome, p.cognome);
}

/** Perché una riga non si può salvare, campo per campo. Frasi da tradurre. */
export function erroriBozza(p: Persona, bozza: BozzaDati, tutti: readonly Pick<Persona, "id" | "codice_fiscale">[], altreBozze: Readonly<Record<string, BozzaDati>>, oggi: string): BozzaDati {
  const errori: BozzaDati = {};
  const cf = pulisciCf(bozza.codice_fiscale), dal = bozza.data_assunzione ?? "";
  if (cf) {
    // Undici cifre sono una partita IVA: valida per un'azienda, non per una persona.
    if (cf.length !== 16 || !codiceFiscaleValido(cf)) errori.codice_fiscale = "Il codice fiscale non torna: controllalo sul documento.";
    else if (tutti.some((x) => x.id !== p.id && pulisciCf(x.codice_fiscale) === cf) || Object.entries(altreBozze).some(([id, b]) => id !== p.id && pulisciCf(b.codice_fiscale) === cf))
      errori.codice_fiscale = "Esiste già un profilo con questo codice fiscale.";
  }
  if (dal) {
    // Il campo data accetta anche l'anno 0024 a metà della scrittura.
    if (dal < "1950-01-01" || dal > `${Number(oggi.slice(0, 4)) + 1}${oggi.slice(4)}`) errori.data_assunzione = "Controlla la data di assunzione.";
    else if (p.data_cessazione && p.data_cessazione < dal) errori.data_assunzione = "La cessazione precede l’assunzione.";
  }
  if (bozza.telefono?.trim() && !cellulareValido(bozza.telefono)) errori.telefono = "Il cellulare non torna: controllalo.";
  return errori;
}

/** Che cosa scrivere sulla scheda. Dal codice fiscale si ricavano anche nascita e sesso, solo se vuoti. */
export function datiDaSalvare(p: Persona, bozza: BozzaDati): Partial<HrProfilo> {
  const dati: Partial<HrProfilo> = {};
  const cf = pulisciCf(bozza.codice_fiscale);
  if (cf) {
    dati.codice_fiscale = cf;
    const dalCf = datiDaCodiceFiscale(cf);
    if (dalCf && !p.data_nascita) dati.data_nascita = dalCf.data;
    if (dalCf && !p.sesso) dati.sesso = dalCf.sesso;
  }
  if (bozza.data_assunzione) dati.data_assunzione = bozza.data_assunzione;
  if (bozza.telefono?.trim()) dati.telefono = bozza.telefono.trim();
  return dati;
}

/** Due persone con lo stesso numero capitano (padre e figlio), ma spesso è un errore di copiatura: si dice, non si blocca. */
export const cellulareDiAltri = (numero: string, id: string, tutti: readonly Pick<Persona, "id" | "telefono">[], bozze: Readonly<Record<string, BozzaDati>>) =>
  tutti.some((p) => p.id !== id && stessoCellulare(p.telefono, numero)) || Object.entries(bozze).some(([x, b]) => x !== id && stessoCellulare(b.telefono, numero));

const CF = /\b[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]\b/g;
const DATA = /\b(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}))\b/g;
/** Un cellulare italiano, oppure un numero estero col suo prefisso. */
const CELLULARE = /(?:(?:\+|\b00)39[ .-]?)?\b3\d{2}[ ./-]?\d{2,3}[ .-]?\d{2}[ .-]?\d{1,3}\b|(?:\+|\b00)[1-9]\d(?:[ .-]?\d){7,12}\b/g;
const parole = (v: string) => ` ${v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim()} `;

function dateIn(riga: string): string[] {
  return [...riga.matchAll(DATA)].flatMap(([, a, m, g, g2, m2, a2]) => {
    const iso = `${a ?? a2}-${(m ?? m2).padStart(2, "0")}-${(g ?? g2).padStart(2, "0")}`;
    const d = new Date(`${iso}T12:00:00Z`);
    return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? [iso] : [];
  });
}

/**
 * L'elenco incollato da Excel o da un'email: ogni riga va alla sua persona, riconosciuta dal codice fiscale o dal nome,
 * mai dalla posizione. Chi non si riconosce con certezza si dice, non si indovina. Non salva: riempie le caselle.
 */
export function leggiElenco(testo: string, profili: readonly Persona[], campi: readonly CampoDati[] = CAMPI_CONSULENTE): { bozze: Record<string, BozzaDati>; nonRiconosciute: string[] } {
  const bozze: Record<string, BozzaDati> = {}, nonRiconosciute: string[] = [];
  const attivi = profili.filter((p) => p.attivo);
  const sola = (elenco: Persona[]) => (elenco.length === 1 ? elenco[0] : undefined);
  for (const grezza of testo.split(/\r?\n/)) {
    const riga = grezza.trim();
    if (!riga) continue;
    const cf = (riga.toUpperCase().match(CF) ?? []).find(codiceFiscaleValido);
    const date = [...new Set(dateIn(riga))].filter((d) => d !== (cf ? datiDaCodiceFiscale(cf)?.data : null));
    const numeri = campi.includes("telefono") ? [...new Set((riga.toUpperCase().replace(CF, " ").replace(DATA, " ").match(CELLULARE) ?? []).map((x) => x.trim()).filter(cellulareValido))] : [];
    if (!cf && !date.length && !numeri.length) continue; // intestazioni e righe vuote
    const pulita = parole(riga);
    const perNome = attivi.filter((p) => p.nome && p.cognome && (pulita.includes(parole(nomePersona(p))) || pulita.includes(parole(`${p.nome} ${p.cognome}`))));
    const stessoCf = cf ? attivi.filter((p) => pulisciCf(p.codice_fiscale) === cf) : [];
    const perLettere = cf ? attivi.filter((p) => !pulisciCf(p.codice_fiscale) && !cfDiAltraPersona(cf, p)) : [];
    const persona = sola(stessoCf) ?? sola(perLettere) ?? sola(perLettere.filter((p) => perNome.includes(p))) ?? (perLettere.length ? undefined : sola(perNome));
    // Due righe per la stessa persona: vale la prima, la seconda si segnala.
    if (!persona || bozze[persona.id]) { nonRiconosciute.push(riga.replace(/\s+/g, " ")); continue; }
    const mancano = campiMancanti(persona, campi), bozza: BozzaDati = {};
    if (cf && mancano.includes("codice_fiscale")) bozza.codice_fiscale = cf;
    // Con più date nella riga non si sa quale sia l'assunzione.
    if (date.length === 1 && mancano.includes("data_assunzione")) bozza.data_assunzione = date[0];
    if (numeri.length === 1 && mancano.includes("telefono")) bozza.telefono = numeri[0];
    if (Object.keys(bozza).length) bozze[persona.id] = bozza;
  }
  return { bozze, nonRiconosciute };
}
