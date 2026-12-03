import type { CommessaGiorno } from "./giornata";

/** An organizational assignment is not a time sheet and does not create planned hours. */
export interface IncaricoCantiere {
  id: string; hr_profilo_id: string | null; squadra_id: string | null;
  ruolo: string; dal: string | null; al: string | null; fino_chiusura: boolean;
  versione: number; nome: string;
  fonte?: string;
  origine?: string;
}
export interface CantiereOperativo {
  id: string; codice: string | null; cliente: string | null; descrizione: string | null;
  indirizzo: string | null; stato: string | null; aperta: boolean;
  avanzamento: number | null; fine_prevista: string | null;
  prossima_attivita: string | null; ultimo_rapportino: string | null;
  incarichi: IncaricoCantiere[];
  responsabile?: string | null;
}
export interface PersonaAssegnabile { id: string; nome: string; cognome: string; user_id: string | null; attivo: boolean }
export interface SquadraAssegnabile { id: string; nome: string; componenti: string[] }
export interface ElencoCantieri {
  cantieri: CantiereOperativo[]; totale: number;
  indicatori: { aperti: number; senza_personale: number; senza_responsabile: number; senza_programmazione: number };
  persone: PersonaAssegnabile[]; squadre: SquadraAssegnabile[]; ruoli: { id: string; nome: string; base?: string; attivo?: boolean }[];
}
export interface FiltriCantieri { ricerca: string; stato: string; solo: string; persona_id: string }
export const FILTRI_CANTIERI: FiltriCantieri = { ricerca: "", stato: "aperte", solo: "", persona_id: "" };
export type OperazioneIncarichi = "assegna" | "rimuovi" | "modifica_ruolo" | "sostituisci";
export interface RichiestaIncarichi {
  operazione: OperazioneIncarichi; cantieri: string[]; persone: string[]; squadre: string[];
  ruolo: string; dal: string; al: string | null; fino_chiusura: boolean; ruolo_precedente?: string | null; persona_sostitutiva?: string | null; notifica?: boolean;
}
export interface AnteprimaIncarichi {
  versione: string; cantieri: number; persone: number; squadre: number; modifiche: number;
  gia_presenti: number; applicata: boolean; senza_account: number;
  avvisati?: number;
}

export function dataCivileValida(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}
export function validaIncarico(r: RichiestaIncarichi): string | null {
  if (!r.cantieri.length) return "Seleziona almeno un cantiere.";
  if (r.cantieri.length > 200) return "Seleziona al massimo 200 cantieri per operazione.";
  if (!r.persone.length && !r.squadre.length) return "Seleziona almeno una persona o una squadra.";
  if (!r.ruolo) return "Scegli il ruolo nel cantiere.";
  if (r.operazione === "sostituisci" && (!r.persona_sostitutiva || r.persone.includes(r.persona_sostitutiva) || r.squadre.length > 0)) return "Scegli le persone da sostituire e una persona diversa che subentri, senza selezionare squadre.";
  if (r.operazione === "modifica_ruolo" && (!r.ruolo_precedente || r.ruolo_precedente === r.ruolo)) return "Scegli il ruolo precedente e un nuovo ruolo diverso.";
  if (!dataCivileValida(r.dal) || (r.al !== null && (!dataCivileValida(r.al) || r.al < r.dal))) return "Controlla le date: la fine non può precedere l’inizio.";
  return null;
}
export function commessaOperativa(c: CantiereOperativo): CommessaGiorno {
  return { id: c.id, codice: c.codice, cliente: c.cliente, descrizione: c.descrizione,
    indirizzo: c.indirizzo, inizio: null, al: c.fine_prevista, avanzamento: c.avanzamento };
}
export function toggleSelezione(ids: readonly string[], id: string): string[] {
  return ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id];
}
export function personeDaSelezione(persone: string[], squadre: string[], elenco: SquadraAssegnabile[]): string[] {
  const scelte = new Set(squadre);
  return [...new Set([...persone, ...elenco.filter(s => scelte.has(s.id)).flatMap(s => s.componenti)])];
}

/** Small deterministic grammar: ambiguous people and unrecognized instructions never mutate data. */
export function interpretaComandoCantieri(testo: string, persone: PersonaAssegnabile[], ruoli: { id: string; nome: string }[]): { persona: string; ruolo: string; tuttiAperti: boolean } | null {
  const normalizza = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("it").replace(/\s+/g, " ").trim();
  const match = normalizza(testo).match(/^assegna (.+?) (?:a tutti i cantieri aperti|ai cantieri selezionati) come (.+?)[.!]?$/);
  if (!match) return null;
  const candidati = persone.filter(p => p.attivo && [normalizza(`${p.nome} ${p.cognome}`), normalizza(`${p.cognome} ${p.nome}`)].includes(match[1]));
  const ruolo = ruoli.find(r => normalizza(r.nome) === match[2] || r.id === match[2] || (r.id === "responsabile" && ["responsabile", "responsabile operativo"].includes(match[2])));
  if (candidati.length !== 1 || !ruolo) return null;
  return { persona: candidati[0].id, ruolo: ruolo.id, tuttiAperti: normalizza(testo).includes("a tutti i cantieri aperti") };
}
