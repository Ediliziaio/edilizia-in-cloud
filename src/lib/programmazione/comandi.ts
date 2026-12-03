import { dataCivileValida, type PersonaAssegnabile, type SquadraAssegnabile, type OperazioneIncarichi } from "./assegnazioni";
import { spostaGiorno } from "./giornata";

export type DestinatariComando = { tipo: "selezionati" } | { tipo: "aperti" } | { tipo: "indirizzo"; testo: string };
export type ComandoOperativo =
  | { tipo: "filtra"; filtro: string }
  | { tipo: "incarichi"; operazione: OperazioneIncarichi; persone: string[]; squadre: string[]; ruolo: string | null; sostituto: string | null; destinazione: DestinatariComando; al: string | null }
  | { tipo: "periodo"; azione: "sposta" | "sostituisci"; personaId: string; sostitutoId?: string; dal?: string; al?: string; destinazione?: string };
export type EsitoComando = { ok: true; comando: ComandoOperativo } | { ok: false; messaggio: string };
export const normalizzaComando = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it").replace(/\s+/g, " ").trim();
const fallisce = (messaggio: string): EsitoComando => ({ ok: false, messaggio });

export function giornoDaParola(parola: string, oggi: string): string | null {
  if (!dataCivileValida(oggi)) return null;
  const p = normalizzaComando(parola);
  if (dataCivileValida(p)) return p;
  if (p === "oggi") return oggi;
  if (p === "domani") return spostaGiorno(oggi, 1);
  const prossimo = p.startsWith("prossimo ");
  const giorno = prossimo ? p.slice(9) : p;
  const nomi = ["domenica", "lunedi", "martedi", "mercoledi", "giovedi", "venerdi", "sabato"];
  const destinazione = nomi.indexOf(giorno);
  if (destinazione < 0) return null;
  let delta = (destinazione - new Date(`${oggi}T12:00:00Z`).getUTCDay() + 7) % 7;
  if (prossimo && delta === 0) delta = 7;
  return spostaGiorno(oggi, delta);
}
function personeUnivoche(testo: string, persone: PersonaAssegnabile[]): PersonaAssegnabile[] {
  const n = normalizzaComando(testo);
  const attive = persone.filter(p => p.attivo);
  const esatte = attive.filter(p => [normalizzaComando(`${p.nome} ${p.cognome}`), normalizzaComando(`${p.cognome} ${p.nome}`)].includes(n));
  return esatte.length ? esatte : attive.filter(p => normalizzaComando(p.nome) === n || normalizzaComando(p.cognome) === n);
}
export function interpretaComandoOperativo(testo: string, contesto: { persone: PersonaAssegnabile[]; squadre: SquadraAssegnabile[]; ruoli: { id: string; nome: string }[]; oggi: string }): EsitoComando {
  if (testo.length > 1000) return fallisce("Il comando è troppo lungo. Indica una sola operazione.");
  const n = normalizzaComando(testo).replace(/[.!]$/, "");
  const f = n.match(/^(?:mostra|mostrami) (?:tutti )?i cantieri (.+)$/);
  if (f) {
    const filtro = ({ "senza personale": "senza_personale", "senza responsabile": "senza_responsabile", "senza programmazione": "senza_programmazione", "senza attivita future": "senza_programmazione", "in ritardo": "in_ritardo", "in attesa di materiali": "materiali_mancanti", "con rapportino mancante": "rapportino_mancante" } as Record<string, string>)[f[1]];
    return filtro ? { ok: true, comando: { tipo: "filtra", filtro } } : fallisce("Il filtro non è riconosciuto. Sceglilo dalla tabella.");
  }
  const spostamento = n.match(/^sposta tutte le attivita di (oggi|domani|\d{4}-\d{2}-\d{2}) di (.+?) a (.+)$/);
  if (spostamento) {
    const persone = personeUnivoche(spostamento[2], contesto.persone);
    if (persone.length !== 1) return fallisce(persone.length > 1 ? "Il nome indica più persone. Specifica anche il cognome." : "Persona non trovata: selezionala dall’elenco.");
    const dal = giornoDaParola(spostamento[1], contesto.oggi), destinazione = giornoDaParola(spostamento[3], contesto.oggi);
    if (!dal || !destinazione || destinazione === dal) return fallisce("Indica due date valide e diverse per lo spostamento.");
    return { ok: true, comando: { tipo: "periodo", azione: "sposta", personaId: persone[0].id, dal, al: dal, destinazione } };
  }
  const sostituzione = n.match(/^sostituisci (.+?) con (.+?) (nei cantieri selezionati)$/);
  if (sostituzione) {
    const prima = personeUnivoche(sostituzione[1], contesto.persone), dopo = personeUnivoche(sostituzione[2], contesto.persone);
    if (prima.length !== 1 || dopo.length !== 1) return fallisce("Specifica due persone univoche, usando anche il cognome se necessario.");
    if (prima[0].id === dopo[0].id) return fallisce("La persona sostitutiva deve essere diversa.");
    return { ok: true, comando: { tipo: "incarichi", operazione: "sostituisci", persone: [prima[0].id], squadre: [], sostituto: dopo[0].id, ruolo: null, destinazione: { tipo: "selezionati" }, al: null } };
  }
  if (!n.startsWith("assegna ")) return fallisce("Comando non riconosciuto. Usa Assegna, Sostituisci, Sposta o Mostrami.");
  let corpo = n.slice(8), al: string | null = null, ruolo: string | null = null;
  const scadenza = corpo.match(/ fino (?:a|al) (.+)$/);
  if (scadenza) { al = giornoDaParola(scadenza[1], contesto.oggi); if (!al || al < contesto.oggi) return fallisce("La fine dell’incarico deve essere una data valida non passata."); corpo = corpo.slice(0, scadenza.index); }
  const richiestaRuolo = corpo.match(/ come (.+)$/);
  if (richiestaRuolo) {
    const r = contesto.ruoli.filter(r => normalizzaComando(r.nome) === richiestaRuolo[1] || normalizzaComando(r.id) === richiestaRuolo[1] || (r.id === "responsabile" && ["responsabile", "responsabile operativo"].includes(richiestaRuolo[1])));
    if (r.length !== 1) return fallisce("Ruolo non riconosciuto o ambiguo. Sceglilo dal pannello.");
    ruolo = r[0].id; corpo = corpo.slice(0, richiestaRuolo.index);
  }
  const destinatario = corpo.match(/^(.+?) (a tutti i cantieri aperti|a tutti i cantieri ancora da concludere|ai cantieri selezionati|ai cantieri di (.+))$/);
  if (!destinatario) return fallisce("Indica cantieri selezionati, tutti i cantieri aperti oppure un indirizzo da cercare.");
  const nome = destinatario[1];
  const squadre = contesto.squadre.filter(s => normalizzaComando(s.nome) === nome || normalizzaComando(`la ${s.nome}`) === nome);
  const persone = personeUnivoche(nome, contesto.persone);
  if (squadre.length + persone.length !== 1) return fallisce("Persona o squadra non univoca. Specifica il nome completo oppure scegli dall’elenco.");
  const destinazione: DestinatariComando = destinatario[2] === "ai cantieri selezionati" ? { tipo: "selezionati" } : destinatario[3] ? { tipo: "indirizzo", testo: destinatario[3] } : { tipo: "aperti" };
  return { ok: true, comando: { tipo: "incarichi", operazione: "assegna", persone: persone.map(p => p.id), squadre: squadre.map(s => s.id), sostituto: null, ruolo, al, destinazione } };
}

/** Local address matching never broadens an assignment to an unfiltered result set. */
export function indirizzoCorrisponde(indirizzo: string | null, testo: string): boolean {
  if (!indirizzo || !testo.trim()) return false;
  const parti = normalizzaComando(indirizzo).replace(/[^a-z0-9]/g, " ").split(/\s+/);
  const cercate = normalizzaComando(testo).replace(/[^a-z0-9]/g, " ").split(/\s+/).filter(Boolean);
  return cercate.length > 0 && cercate.every(p => parti.includes(p));
}
