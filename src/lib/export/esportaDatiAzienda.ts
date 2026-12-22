/**
 * Esportazione dei dati dell'azienda: quali elenchi, come si leggono, il CSV.
 *
 * Dal 22/12/2026 si sceglie cosa portare via (commercialista, altro gestionale,
 * a mano), il periodo e il formato:
 *  - «Excel leggibile»: colonne in italiano, nomi al posto dei codici, niente
 *    colonne vuote (colonneEsportazione.ts e excelEsportazione.ts);
 *  - «CSV completo»: un file per elenco con tutte le colonne, per chi importa i
 *    dati in un altro programma.
 *
 * Tre regole:
 *  - un elenco che non si legge non ferma gli altri e non sparisce in silenzio:
 *    finisce nel resoconto. Un archivio che tace su quello che non contiene è
 *    peggio di nessun archivio;
 *  - i codici che aprono qualcosa (link di firma, link di gestione
 *    dell'appuntamento), gli indirizzi IP e i dati di accesso non escono mai,
 *    nemmeno annidati nel registro attività;
 *  - cestino e annullati restano fuori, a meno che si chiedano: sommati alle
 *    righe buone danno totali sbagliati.
 */
import { supabase } from "@/integrations/supabase/client";
import { neutralizeCsvFormula } from "@/lib/csvExport";

export type GruppoExport = "Amministrazione" | "Clienti e vendite" | "Cantieri e acquisti" | "Magazzino" | "Assistenza e attività";

export interface TabellaEsportabile {
  /** Nome della tabella nel database. */
  tabella: string;
  /** Nome del file dentro lo zip, senza estensione. */
  file: string;
  /** Come si chiama per l'utente. */
  etichetta: string;
  gruppo: GruppoExport;
  /**
   * La data su cui si applica il periodo. `giorno`: la colonna è una data, non
   * un istante. Senza, l'elenco esce sempre intero (fornitori, giacenze).
   */
  periodo?: { colonna: string; giorno: boolean };
  /** Colonna valorizzata quando la riga è nel cestino o annullata. */
  cestino?: string;
  /** Le righe di un documento seguono periodo e cestino del loro documento. */
  madre?: { tabella: string; colonna: string };
  /** Colonne da leggere per il CSV, quando «tutte» porterebbe fuori megabyte inutili. */
  colonneCsv?: string;
}

const creata = { colonna: "created_at", giorno: false };

/** Tutte le colonne di `fatture_ricevute` tranne `xml_raw`, il file intero di ogni fattura. */
export const COLONNE_FATTURE_RICEVUTE = "id,company_id,sdi_id_trasmissione,sdi_progressivo,cedente_piva,cedente_cf,cedente_ragione_sociale,cedente_paese,cedente_indirizzo,cedente_cap,cedente_comune,cedente_provincia,tipo_documento,numero_fattura,data_fattura,imponibile_totale,iva_totale,totale_documento,righe,riepilogo_iva,xml_url,pdf_url,stato,prima_nota_id,note,created_at,updated_at,categoria_ai,sottocategoria_ai,categoria_confidenza,order_id_suggerito,order_match_confidenza,anomalie_rilevate,ai_riassunto,ai_classificata_at,ai_classify_model,pdf_storage_bucket,pdf_storage_path,purchase_order_id,company_cost_id,aggancio_oda_manuale,xml_sha256,xml_bytes,firma_stato,impronta_at,openapi_id,data_ricezione_sdi,aliquota_reverse_charge,contratto_subappalto_id,sal_subappaltatore_id,fornitore_id,indice_corpo,storico_esterno,pagata_il,pagamento_segnato_da,pagamento_segnato_at,piano_pagamento,condizioni_pagamento,ritenuta_tipo,ritenuta_aliquota,ritenuta_importo,ritenuta_causale,cassa_previdenziale,bollo_importo,trattenuta_garanzia,netto_a_pagare,verifica_manuale,verifica_da,verifica_at,note_interne,rettifica_motivo,ricezione_dichiarata_il,ricezione_dichiarata_da,ricezione_dichiarata_at,detraibilita_percentuale,conti_righe,da_leggere,order_suggerito_motivo,subappalto_acconto,conto_costo_origine,protocollo_commessa_id,protocollo_commessa_numero,protocollo_spese_generali,data_competenza_iva,data_registrazione_iva,competenza_iva_confermata_da,competenza_iva_confermata_at,conto_generale_id,saldo_da_rate_il";

/**
 * Cosa entra nell'export. Solo tabelle con `company_id`: senza quello non si
 * può garantire che si stiano esportando i dati di QUESTA azienda e non di
 * un'altra, e un export che sconfina è un incidente, non una funzione.
 */
export const TABELLE_EXPORT: TabellaEsportabile[] = [
  { tabella: "documenti_fiscali", file: "documenti-fiscali", etichetta: "Documenti emessi", gruppo: "Amministrazione", periodo: { colonna: "data_emissione", giorno: true }, cestino: "deleted_at" },
  { tabella: "fatture_ricevute", file: "fatture-ricevute", etichetta: "Fatture ricevute", gruppo: "Amministrazione", periodo: { colonna: "data_fattura", giorno: true }, colonneCsv: COLONNE_FATTURE_RICEVUTE },
  { tabella: "company_costs", file: "costi", etichetta: "Costi", gruppo: "Amministrazione", periodo: { colonna: "due_date", giorno: true }, cestino: "annullato_il" },
  { tabella: "scadenze", file: "scadenze", etichetta: "Scadenze", gruppo: "Amministrazione", periodo: { colonna: "due_date", giorno: true } },
  { tabella: "suppliers", file: "fornitori", etichetta: "Fornitori", gruppo: "Amministrazione" },
  { tabella: "profiles", file: "anagrafiche", etichetta: "Anagrafiche (clienti e personale)", gruppo: "Clienti e vendite", cestino: "deleted_at" },
  { tabella: "marketing_contacts", file: "contatti", etichetta: "Contatti", gruppo: "Clienti e vendite", periodo: creata, cestino: "deleted_at" },
  { tabella: "marketing_opportunities", file: "opportunita", etichetta: "Opportunità", gruppo: "Clienti e vendite", periodo: creata, cestino: "deleted_at" },
  { tabella: "quotes", file: "preventivi", etichetta: "Preventivi", gruppo: "Clienti e vendite", periodo: creata, cestino: "deleted_at" },
  { tabella: "quote_items", file: "preventivi-righe", etichetta: "Righe dei preventivi", gruppo: "Clienti e vendite", madre: { tabella: "quotes", colonna: "quote_id" } },
  { tabella: "orders", file: "commesse", etichetta: "Commesse", gruppo: "Cantieri e acquisti", periodo: creata, cestino: "deleted_at" },
  { tabella: "giornale_lavori", file: "giornale-lavori", etichetta: "Giornale dei lavori", gruppo: "Cantieri e acquisti", periodo: { colonna: "data_lavori", giorno: true } },
  { tabella: "purchase_orders", file: "ordini-acquisto", etichetta: "Ordini di acquisto", gruppo: "Cantieri e acquisti", periodo: { colonna: "issue_date", giorno: true } },
  { tabella: "purchase_order_items", file: "ordini-acquisto-righe", etichetta: "Righe degli ordini di acquisto", gruppo: "Cantieri e acquisti", madre: { tabella: "purchase_orders", colonna: "purchase_order_id" } },
  { tabella: "warehouse_stock", file: "magazzino", etichetta: "Magazzino", gruppo: "Magazzino" },
  { tabella: "warehouse_movements", file: "magazzino-movimenti", etichetta: "Movimenti di magazzino", gruppo: "Magazzino", periodo: creata },
  { tabella: "appointments", file: "appuntamenti", etichetta: "Appuntamenti", gruppo: "Assistenza e attività", periodo: { colonna: "appointment_date", giorno: true } },
  { tabella: "tickets", file: "assistenza", etichetta: "Ticket di assistenza", gruppo: "Assistenza e attività", periodo: creata },
  { tabella: "tasks", file: "attivita", etichetta: "Attività", gruppo: "Assistenza e attività", periodo: creata },
  { tabella: "impianti_cliente", file: "impianti", etichetta: "Impianti", gruppo: "Assistenza e attività" },
  { tabella: "contratti_manutenzione", file: "contratti-manutenzione", etichetta: "Contratti di manutenzione", gruppo: "Assistenza e attività" },
  { tabella: "company_activity_log", file: "registro-attivita", etichetta: "Registro attività", gruppo: "Assistenza e attività", periodo: creata },
];

export const GRUPPI_EXPORT: GruppoExport[] = ["Amministrazione", "Clienti e vendite", "Cantieri e acquisti", "Magazzino", "Assistenza e attività"];

/** Gli elenchi delle due scelte pronte. Il registro attività pesa da solo più del resto: solo a richiesta. */
export const ELENCHI_COMMERCIALISTA = ["documenti_fiscali", "fatture_ricevute", "company_costs", "scadenze", "suppliers"];
export const ELENCHI_GESTIONALE = TABELLE_EXPORT.map((t) => t.tabella).filter((t) => t !== "company_activity_log");

export interface PeriodoExport {
  /** AAAA-MM-GG, compresi gli estremi. */
  dal: string;
  al: string;
}

export interface FiltroExport {
  periodo?: PeriodoExport | null;
  conCestino?: boolean;
}

const RIGHE_PER_BLOCCO = 1000;

/**
 * Cosa l'archivio NON contiene. Stipendi e conti aspettano la decisione su chi
 * li può scaricare. Lo dicono la pagina e il LEGGIMI: un archivio che tace su
 * quello che non ha è peggio di nessun archivio.
 */
export const NON_INCLUSI = ["prima nota", "movimenti bancari", "dipendenti", "file allegati"] as const;
export const NON_INCLUSI_TESTO = `${NON_INCLUSI.slice(0, -1).join(", ")} e ${NON_INCLUSI[NON_INCLUSI.length - 1]}`;

/** Chiavi che non escono mai: aprono qualcosa, o riguardano l'accesso delle persone. */
const RISERVATA = /(^|_)(token|secret|password|otp|ip|ip_address)$|^(password_changed_at|failed_login_count|locked_until|last_login_ip|signed_by_ip|user_agent|pm_signature_hash)$/;

export function eRiservata(chiave: string): boolean {
  return RISERVATA.test(chiave.toLowerCase());
}

/** Toglie le chiavi riservate, anche dentro i valori JSON (il registro attività copia righe intere). */
export function senzaRiservati<T>(valore: T): T {
  if (Array.isArray(valore)) return valore.map(senzaRiservati) as unknown as T;
  if (valore && typeof valore === "object") {
    return Object.fromEntries(
      Object.entries(valore).filter(([k]) => !eRiservata(k)).map(([k, v]) => [k, senzaRiservati(v)]),
    ) as T;
  }
  return valore;
}

export interface EsitoTabella {
  tabella: string;
  etichetta: string;
  righe: number;
  /** Presente solo se la tabella non è stata esportata. */
  errore?: string;
  /** Esportata, ma con qualcosa da sapere (nomi non trovati, testi accorciati). */
  avviso?: string;
}

/** Una cella CSV, con le date leggibili e gli oggetti in JSON compatto. */
export function cellaCsv(valore: unknown): string {
  if (valore === null || valore === undefined) return "";
  if (typeof valore === "object") return JSON.stringify(valore);
  return String(valore);
}

/**
 * Costruisce un CSV con separatore `;` (quello che Excel italiano si aspetta)
 * dalle righe di una tabella, prendendo le intestazioni dall'unione delle
 * chiavi: righe con colonne mancanti non sfalsano le colonne.
 */
export function csvDaRighe(righe: Array<Record<string, unknown>>): string {
  if (righe.length === 0) return "";
  const intestazioni: string[] = [];
  const viste = new Set<string>();
  for (const r of righe) {
    for (const k of Object.keys(r)) {
      if (!viste.has(k)) { viste.add(k); intestazioni.push(k); }
    }
  }
  const cella = (v: unknown) => {
    const testo = neutralizeCsvFormula(cellaCsv(v));
    return /[";\n\r]/.test(testo) ? `"${testo.replace(/"/g, '""')}"` : testo;
  };
  const linee = [intestazioni.join(";")];
  for (const r of righe) linee.push(intestazioni.map((h) => cella(r[h])).join(";"));
  return linee.join("\r\n");
}

function mezzanotte(giorno: string, piuGiorni = 0): string {
  const [a, m, g] = giorno.split("-").map(Number);
  return new Date(a, m - 1, g + piuGiorni).toISOString();
}

/**
 * La condizione del periodo, in sintassi PostgREST. Una riga senza la sua data
 * (una fattura ricevuta senza data) si conta per quando è stata inserita:
 * scartarla vorrebbe dire perderla in silenzio.
 */
export function condizionePeriodo(quale: { colonna: string; giorno: boolean }, p: PeriodoExport): string {
  const inserita = `created_at.gte.${mezzanotte(p.dal)},created_at.lt.${mezzanotte(p.al, 1)}`;
  if (!quale.giorno) return `and(${inserita})`;
  return `and(${quale.colonna}.gte.${p.dal},${quale.colonna}.lte.${p.al}),and(${quale.colonna}.is.null,${inserita})`;
}

// Le tabelle arrivano per nome: i tipi generati non le possono seguire.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Richiesta = any;

function richiesta(t: TabellaEsportabile | undefined, tabella: string, companyId: string, colonne: string, filtro: FiltroExport, opzioni?: object): Richiesta {
  let q: Richiesta = supabase.from(tabella as never);
  q = q.select(colonne, opzioni).eq("company_id", companyId);
  if (t?.cestino && !filtro.conCestino) q = q.is(t.cestino, null);
  if (t?.periodo && filtro.periodo) q = q.or(condizionePeriodo(t.periodo, filtro.periodo));
  return q;
}

/**
 * Tutte le righe, a blocchi di 1.000. Ogni blocco riparte dall'ultimo `id`
 * letto: con lo scostamento (`range(90000, …)`) il database rileggeva ogni volta
 * tutte le righe precedenti, e senza ordine una riga poteva comparire due volte
 * o mancare (136 mila contatti). Tutte le tabelle hanno `id` (uuid).
 */
async function aBlocchi(nuova: () => Richiesta): Promise<Array<Record<string, unknown>>> {
  const tutte: Array<Record<string, unknown>> = [];
  let ultimo: string | null = null;
  for (;;) {
    let q = nuova();
    if (ultimo) q = q.gt("id", ultimo);
    const { data, error } = await q.order("id", { ascending: true }).limit(RIGHE_PER_BLOCCO);
    if (error) throw new Error(error.message);
    const blocco = (data ?? []) as Array<Record<string, unknown>>;
    for (const riga of blocco) tutte.push(senzaRiservati(riga));
    if (blocco.length < RIGHE_PER_BLOCCO) return tutte;
    ultimo = String(blocco[blocco.length - 1].id);
  }
}

const DOCUMENTI_PER_RICHIESTA = 50;

/**
 * Scarica un elenco intero, in ordine di data.
 *
 * Le righe di un documento si leggono partendo dai documenti: sulle righe dei
 * preventivi i permessi costano circa 6 millisecondi l'una, e un blocco da mille
 * preso alla cieca arrivava a un passo dal tempo massimo del database. Così
 * restano anche raggruppate e nell'ordine del documento.
 */
export async function scaricaTabella(
  tabella: string,
  companyId: string,
  filtro: FiltroExport & { colonne?: string } = {},
): Promise<Array<Record<string, unknown>>> {
  const t = TABELLE_EXPORT.find((x) => x.tabella === tabella);
  const colonne = filtro.colonne ?? t?.colonneCsv ?? "*";
  if (t?.madre) {
    const { colonna } = t.madre;
    const documenti = await scaricaTabella(t.madre.tabella, companyId, { ...filtro, colonne: "id,created_at" });
    const righe: Array<Record<string, unknown>> = [];
    for (let i = 0; i < documenti.length; i += DOCUMENTI_PER_RICHIESTA) {
      const ids = documenti.slice(i, i + DOCUMENTI_PER_RICHIESTA).map((d) => String(d.id));
      const posto = new Map(ids.map((id, n) => [id, n]));
      const pezzo = await aBlocchi(() => richiesta(t, tabella, companyId, colonne, filtro).in(colonna, ids));
      pezzo.sort((a, b) =>
        posto.get(String(a[colonna]))! - posto.get(String(b[colonna]))!
        || Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0));
      for (const r of pezzo) righe.push(r);
    }
    return righe;
  }
  const righe = await aBlocchi(() => richiesta(t, tabella, companyId, colonne, filtro));
  // Il file si legge dall'alto: in ordine di data, non di codice interno.
  const data = t?.periodo?.colonna;
  const chiave = (r: Record<string, unknown>) => String((data && r[data]) ?? r.created_at ?? "");
  return righe.sort((a, b) => (chiave(a) < chiave(b) ? -1 : chiave(a) > chiave(b) ? 1 : 0));
}

/**
 * Quante righe uscirebbero, con gli stessi filtri dello scarico. Le righe dei
 * documenti non si contano: servirebbe leggerle tutte.
 */
export async function contaRighe(tabella: string, companyId: string, filtro: FiltroExport): Promise<number | null> {
  const t = TABELLE_EXPORT.find((x) => x.tabella === tabella);
  if (t?.madre) return null;
  const { count, error } = await richiesta(t, tabella, companyId, "id", filtro, { count: "exact", head: true });
  if (error) throw new Error(error.message || "conteggio non riuscito");
  return count ?? 0;
}

/** Nome del file: azienda e data, così due export non si confondono. */
export function nomeArchivio(nomeAzienda: string | null | undefined, quando = new Date(), estensione: "zip" | "xlsx" = "zip"): string {
  const pulito = (nomeAzienda ?? "azienda")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "") || "azienda";
  const g = quando.toISOString().slice(0, 10);
  return `dati-${pulito}-${g}.${estensione}`;
}

export interface ContestoRiepilogo {
  periodo?: PeriodoExport | null;
  conCestino?: boolean;
  /** Chi scarica non è amministratore: vede, e porta via, solo la sua parte. */
  soloVisibile?: boolean;
}

const giornoItaliano = (g: string) => g.split("-").reverse().join("/");

/** Riepilogo leggibile di cosa è entrato e cosa no, incluso nel file. */
export function riepilogoTestuale(esiti: EsitoTabella[], nomeAzienda: string | null | undefined, quando = new Date(), contesto: ContestoRiepilogo = {}): string {
  const { periodo, conCestino, soloVisibile } = contesto;
  const righe: string[] = [
    `Esportazione dati — ${nomeAzienda ?? "azienda"}`,
    `Generata il ${quando.toLocaleString("it-IT")}`,
    `Periodo: ${periodo ? `dal ${giornoItaliano(periodo.dal)} al ${giornoItaliano(periodo.al)}` : "tutto"}`,
    `Cestino e annullati: ${conCestino ? "compresi" : "esclusi"}`,
  ];
  if (soloVisibile) {
    righe.push("", "ATTENZIONE: chi ha scaricato non è amministratore. Ci sono solo i dati che il suo ruolo può vedere: un elenco può essere parziale o vuoto per questo.");
  }
  righe.push("", "CONTENUTO");
  const interi: string[] = [];
  for (const e of esiti.filter((x) => !x.errore)) {
    righe.push(`- ${e.etichetta}: ${e.righe} ${e.righe === 1 ? "riga" : "righe"}`);
    const t = TABELLE_EXPORT.find((x) => x.tabella === e.tabella);
    if (periodo && t && !t.periodo && !t.madre) interi.push(e.etichetta);
  }
  if (interi.length > 0) righe.push("", `Il periodo non si applica a: ${interi.join(", ")}. Questi elenchi sono interi.`);
  const avvisi = esiti.filter((x) => x.avviso);
  if (avvisi.length > 0) {
    righe.push("", "DA SAPERE");
    for (const e of avvisi) righe.push(`- ${e.etichetta}: ${e.avviso}`);
  }
  const falliti = esiti.filter((x) => x.errore);
  if (falliti.length > 0) {
    righe.push("", "NON ESPORTATO — questi dati NON sono in questo archivio:");
    for (const e of falliti) righe.push(`- ${e.etichetta}: ${e.errore}`);
  }
  const nonScelti = TABELLE_EXPORT.filter((t) => !esiti.some((e) => e.tabella === t.tabella)).map((t) => t.etichetta);
  if (nonScelti.length > 0) righe.push("", `NON SCELTI: ${nonScelti.join(", ")}.`);
  righe.push("", `NON COMPRESI (per ora): ${NON_INCLUSI_TESTO}.`);
  return righe.join("\n");
}
