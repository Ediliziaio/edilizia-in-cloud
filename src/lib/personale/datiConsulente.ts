/**
 * I dati che servono al consulente del lavoro, da compilare in fila (22/12/2026): a 201 persone mancava il codice
 * fiscale e a 192 la data di assunzione, e l'unica strada era aprire una scheda alla volta.
 */
import type { HrProfilo } from "@/types/hr";
import { codiceFiscaleValido } from "@/lib/preventivatore/datiFiscaliCliente";
import { datiDaCodiceFiscale } from "@/lib/personale/schedaPersona";
import { codiceCognome, codiceNome } from "../../../supabase/functions/_shared/clienteOperativoDaFattura";

export type CampoDati = "codice_fiscale" | "data_assunzione";
export type BozzaDati = Partial<Record<CampoDati, string>>;
type Persona = Pick<HrProfilo, "id" | "nome" | "cognome" | "attivo" | "tipo_contratto" | "codice_fiscale" | "data_assunzione" | "data_cessazione" | "data_nascita" | "sesso">;

const pulisciCf = (v?: string | null) => (v ?? "").replace(/\s+/g, "").toUpperCase();
export const nomePersona = (p: Pick<Persona, "nome" | "cognome">) => [p.cognome, p.nome].filter(Boolean).join(" ");

/** A chi ha partita IVA il consulente non fa la busta paga: non si chiede niente. */
export function campiMancanti(p: Persona): CampoDati[] {
  if (!p.attivo || p.tipo_contratto === "partita_iva") return [];
  return [...(pulisciCf(p.codice_fiscale) ? [] : ["codice_fiscale" as const]), ...(p.data_assunzione ? [] : ["data_assunzione" as const])];
}
export const senzaDatiConsulente = <P extends Persona>(profili: readonly P[]): P[] =>
  profili.filter((p) => campiMancanti(p).length > 0).sort((a, b) => nomePersona(a).localeCompare(nomePersona(b), "it"));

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
  return dati;
}

const CF = /\b[A-Z]{6}[0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]\b/g;
const DATA = /\b(?:(\d{4})-(\d{1,2})-(\d{1,2})|(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}))\b/g;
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
export function leggiElenco(testo: string, profili: readonly Persona[]): { bozze: Record<string, BozzaDati>; nonRiconosciute: string[] } {
  const bozze: Record<string, BozzaDati> = {}, nonRiconosciute: string[] = [];
  const attivi = profili.filter((p) => p.attivo);
  const sola = (elenco: Persona[]) => (elenco.length === 1 ? elenco[0] : undefined);
  for (const grezza of testo.split(/\r?\n/)) {
    const riga = grezza.trim();
    if (!riga) continue;
    const cf = (riga.toUpperCase().match(CF) ?? []).find(codiceFiscaleValido);
    const date = [...new Set(dateIn(riga))].filter((d) => d !== (cf ? datiDaCodiceFiscale(cf)?.data : null));
    if (!cf && !date.length) continue; // intestazioni e righe vuote
    const pulita = parole(riga);
    const perNome = attivi.filter((p) => p.nome && p.cognome && (pulita.includes(parole(nomePersona(p))) || pulita.includes(parole(`${p.nome} ${p.cognome}`))));
    const stessoCf = cf ? attivi.filter((p) => pulisciCf(p.codice_fiscale) === cf) : [];
    const perLettere = cf ? attivi.filter((p) => !pulisciCf(p.codice_fiscale) && !cfDiAltraPersona(cf, p)) : [];
    const persona = sola(stessoCf) ?? sola(perLettere) ?? sola(perLettere.filter((p) => perNome.includes(p))) ?? (perLettere.length ? undefined : sola(perNome));
    // Due righe per la stessa persona: vale la prima, la seconda si segnala.
    if (!persona || bozze[persona.id]) { nonRiconosciute.push(riga.replace(/\s+/g, " ")); continue; }
    const mancano = campiMancanti(persona), bozza: BozzaDati = {};
    if (cf && mancano.includes("codice_fiscale")) bozza.codice_fiscale = cf;
    // Con più date nella riga non si sa quale sia l'assunzione.
    if (date.length === 1 && mancano.includes("data_assunzione")) bozza.data_assunzione = date[0];
    if (Object.keys(bozza).length) bozze[persona.id] = bozza;
  }
  return { bozze, nonRiconosciute };
}
