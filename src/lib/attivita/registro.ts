import { addDays, addMonths, differenceInCalendarDays, format, parseISO, startOfMonth } from "date-fns";
import { z } from "zod";
import { oraRoma } from "./giornata";
import { giornoRoma } from "./squadra";
import { TABELLE_LOG, voceDaAzione } from "@/lib/users/logAttivitaUtente";

const azione = z.enum(["insert", "update", "delete"]);
export type Azione = z.infer<typeof azione>;

export const registroSchema = z.object({
  totale: z.number(),
  creazioni: z.number(),
  modifiche: z.number(),
  eliminazioni: z.number(),
  persone: z.array(z.object({ id: z.string(), nome: z.string().nullable() })),
  riepilogo: z.array(z.object({
    user_id: z.string(),
    persona: z.string().nullable(),
    operazioni: z.array(z.object({ tabella: z.string(), azione, numero: z.number(), esempio: z.string().nullable() })),
  })),
  // Assenti finché il database non ha la migrazione 20291231202446.
  andamento: z.array(z.object({ chiave: z.string(), creazioni: z.number(), modifiche: z.number(), eliminazioni: z.number() })).optional(),
  eventi: z.array(z.object({
    id: z.string(),
    created_at: z.string(),
    user_id: z.string(),
    persona: z.string().nullable(),
    tabella: z.string(),
    azione,
    area: z.string(),
    etichetta: z.string().nullable(),
    record_id: z.string().uuid().nullable(),
    campi: z.array(z.string()),
    volte: z.number().int().positive().optional(),
    commessa: z.string().nullable().optional(),
    commessa_id: z.string().uuid().nullable().optional(),
    giorno: z.string().nullable().optional(),
  })),
});
export type Registro = z.infer<typeof registroSchema>;
export type Evento = Registro["eventi"][number];
export type Riepilogo = Registro["riepilogo"];

/** Un solo colore per ogni azione: numeri, barre e righe dicono la stessa cosa. */
export const serieRegistro = [
  { azione: "insert", campo: "creazioni", nome: "Creazioni", singolare: "Creazione", fondo: "bg-teal-600", testo: "text-teal-700 dark:text-teal-300" },
  { azione: "update", campo: "modifiche", nome: "Modifiche", singolare: "Modifica", fondo: "bg-amber-500", testo: "text-amber-700 dark:text-amber-300" },
  { azione: "delete", campo: "eliminazioni", nome: "Eliminazioni", singolare: "Eliminazione", fondo: "bg-rose-500", testo: "text-rose-700 dark:text-rose-300" },
] as const;

/** Il codice «Attività · 1234abcd» non dice niente a chi legge: meglio nessun nome. */
export function nomeOggetto(e: Pick<Evento, "etichetta">) {
  const nome = e.etichetta?.trim() ?? "";
  return /^Attività · [0-9a-f]{8}$/i.test(nome) ? "" : nome;
}

/** Messaggi, checklist e allegati portano il numero dell'attività a cui appartengono. */
export const dentroAttivita = (tabella: string) => ["task_comments", "task_checklist_items", "task_attachments"].includes(tabella);

type Traduci = (testo: string) => string;
/** «Commessa modificata» si declina solo in italiano: nelle altre lingue bastano il nome e l'azione. */
export function titoloOperazione(t: Traduci, italiano: boolean, e: { tabella: string; azione: Azione }) {
  if (italiano) return voceDaAzione({ ...e, id: "", created_at: "" }).titolo;
  const nome = TABELLE_LOG[e.tabella]?.nome;
  return (nome ? t(nome) : e.tabella.replaceAll("_", " ")) + " · " + t(serieRegistro.find(s => s.azione === e.azione)!.singolare);
}

const colonne: Record<string, string> = {
  Stato: "status stato current_status_id",
  Fase: "stage_id pipeline_id",
  Titolo: "title",
  Nome: "name first_name last_name",
  Descrizione: "description descrizione descrizione_lavori",
  Scadenza: "due_date expires_at data_scadenza",
  Date: "start_date end_date",
  "Inizio previsto": "planned_start",
  "Data completamento": "completed_at completata_il",
  "Data e ora": "appointment_date appointment_time appointment_end_time",
  "Chiusura prevista": "expected_close_date",
  Assegnatario: "assigned_to",
  Operatore: "call_center_id",
  "Seguita da": "follower_id",
  Priorità: "priority",
  Note: "notes note note_interne internal_notes testo",
  Etichette: "tags",
  Provenienza: "source",
  Motivo: "lost_reason lost_reason_category loss_reason motivo_rifiuto causale",
  Importo: "value total_amount total totale_documento importo_venduto",
  Quantità: "quantity quantita_ricevuta",
  "Stima ore": "estimated_hours",
  "Ore registrate": "actual_hours",
  Ore: "ore_lavorate presenze",
  Avanzamento: "percentuale percentuale_avanzamento",
  Commessa: "order_id",
  Progetto: "internal_project_id",
  Documento: "source_id",
  Preventivo: "quote_id",
  Cliente: "client_name customer_id client_id anagrafica_id",
  Fornitore: "fornitore_id supplier_id",
  Articolo: "stock_item_id",
  "Costo collegato": "company_cost_id",
  Conto: "conto_generale_id",
  Pagamento: "pagata_il paid_amount paid_date payment_date payment_method metodo_pagamento_codice balance_paid deposit_paid",
  Approvazione: "approvato",
  Lettura: "da_leggere",
  Cestino: "deleted_at",
  Indirizzo: "city province region country postal_code address client_address work_address indirizzo_lavori",
  Telefono: "phone client_phone",
  Email: "email client_email",
  Tipo: "tipo appointment_type",
  Categoria: "product_category product_categories",
  IVA: "vat_rate iva_totale",
  Righe: "righe",
  Numero: "numero order_code numero_ddt",
  Collegamenti: "linked_documents",
  Ripetizione: "is_recurring recurrence_rule",
  File: "pdf_url ddt_file_url",
};
/** Le parole che la pagina traduce prendendole da qui: il test controlla che ci siano in tutte le lingue. */
export const paroleRegistro = Object.keys(colonne);
const nomeColonna = new Map(Object.entries(colonne).flatMap(([nome, chiavi]) => chiavi.split(" ").map(chiave => [chiave, nome] as const)));
/** Cosa è cambiato, una volta sola per ogni voce: via, città e provincia sono lo stesso «Indirizzo». */
export const campiCambiati = (e: Pick<Evento, "campi">) =>
  Array.from(new Set(e.campi.map(chiave => nomeColonna.get(chiave)))).filter((nome): nome is string => !!nome);

export type Riga = Evento & { giornoRiga: string; ora: string; dalle: string };
/**
 * Dieci messaggi di fila nella stessa attività sono una riga sola con «× 10»: si riuniscono solo le operazioni
 * vicine, uguali, della stessa persona e sullo stesso oggetto. Nei file esportati restano una per una.
 */
export function righeRegistro(eventi: Evento[]): Riga[] {
  const righe: Riga[] = [];
  for (const e of eventi) {
    const giornoRiga = giornoRoma(new Date(e.created_at)), ora = oraRoma(e.created_at);
    const sopra = righe.at(-1);
    const oggetto = e.record_id ?? nomeOggetto(e);
    if (sopra && oggetto && sopra.giornoRiga === giornoRiga && sopra.user_id === e.user_id && sopra.tabella === e.tabella
      && sopra.azione === e.azione && (sopra.record_id ?? nomeOggetto(sopra)) === oggetto) {
      sopra.volte = (sopra.volte ?? 1) + (e.volte ?? 1);
      sopra.campi = Array.from(new Set([...sopra.campi, ...e.campi]));
      sopra.dalle = ora;
    } else righe.push({ ...e, giornoRiga, ora, dalle: ora });
  }
  return righe;
}

export type Punto = { chiave: string; da: string; a: string; creazioni: number; modifiche: number; eliminazioni: number };
export const totalePunto = (p: Punto) => p.creazioni + p.modifiche + p.eliminazioni;

/**
 * Colonne del grafico: ore per un giorno solo, giorni fino a un mese e mezzo, settimane fino a circa
 * sette mesi, poi mesi. Le colonne vuote restano, così i vuoti si vedono.
 */
export function puntiAndamento(andamento: NonNullable<Registro["andamento"]>, from: string, day: string): Punto[] {
  const vuoto = { creazioni: 0, modifiche: 0, eliminazioni: 0 };
  if (from === day) {
    const ore = andamento.map(x => Number(x.chiave));
    const inizio = Math.min(7, ...ore), fine = Math.max(19, ...ore);
    return Array.from({ length: fine - inizio + 1 }, (_, i) => {
      const chiave = String(inizio + i).padStart(2, "0");
      return { ...vuoto, ...andamento.find(x => x.chiave === chiave), chiave, da: day, a: day };
    });
  }
  const giorni = differenceInCalendarDays(parseISO(day), parseISO(from)) + 1;
  const punti: Punto[] = [];
  for (let da = from; da <= day;) {
    const prossimo = giorni <= 45 ? addDays(parseISO(da), 1) : giorni <= 215 ? addDays(parseISO(da), 7) : startOfMonth(addMonths(parseISO(da), 1));
    const ultimo = format(addDays(prossimo, -1), "yyyy-MM-dd");
    punti.push({ ...vuoto, chiave: da, da, a: ultimo < day ? ultimo : day });
    da = format(prossimo, "yyyy-MM-dd");
  }
  for (const x of andamento) {
    const punto = punti.find(p => x.chiave >= p.da && x.chiave <= p.a);
    if (!punto) continue;
    punto.creazioni += x.creazioni;
    punto.modifiche += x.modifiche;
    punto.eliminazioni += x.eliminazioni;
  }
  return punti;
}

/** Le righe arrivano dalla più recente: quelle di un'ora cominciano dopo tutte le ore successive. */
export function inizioOra(andamento: NonNullable<Registro["andamento"]>, ora: string) {
  const totale = (x: (typeof andamento)[number]) => x.creazioni + x.modifiche + x.eliminazioni;
  const scelta = andamento.find(x => x.chiave === ora);
  return { salta: andamento.filter(x => x.chiave > ora).reduce((n, x) => n + totale(x), 0), quante: scelta ? totale(scelta) : 0 };
}
