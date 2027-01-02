/**
 * Rendiconto giornaliero (27/11/2026): il foglio per il committente, un giorno alla volta, coi prezzi.
 * Il rapportino è il diario interno; questo è un documento suo. Le righe stanno in
 * `appalto_rendiconto_righe`, la testata in `rendiconti_giornalieri`. Il prezzo lo decide il database
 * (cantiere → listino committente → listino generale → a mano): qui si scrive e si rilegge.
 * Le funzioni nuove non sono ancora nei tipi generati: si chiamano con un cast stretto.
 */
import { riepilogoIva, importoDecimale } from "./decimali";
import { supabase } from "@/integrations/supabase/client";

export type CategoriaRiga = "manodopera" | "mezzo" | "trasporto" | "materiale" | "voce";
export type StatoRendiconto = "bozza" | "confermato" | "annullato";
export type StatoSal = "bozza" | "inviato" | "approvato" | "fatturato";
export type FonteRiga = "cantiere" | "committente" | "generale" | "manuale" | "mancante";

export const CATEGORIE: Array<{ valore: CategoriaRiga; titolo: string; unita: string }> = [
  { valore: "manodopera", titolo: "Manodopera", unita: "ora" },
  { valore: "mezzo", titolo: "Mezzi", unita: "ora" },
  { valore: "trasporto", titolo: "Trasporti", unita: "viaggio" },
  { valore: "materiale", titolo: "Materiali", unita: "cad" },
  { valore: "voce", titolo: "Altre voci", unita: "cad" },
];

export interface RendicontoGiornaliero {
  /** La versione letta: chi ricontrolla deve avere davanti l'ultima. */
  /** Quando è stato inserito: può essere un mese diverso da quello del lavoro. */
  created_at?: string | null;
  updated_at?: string | null;
  id: string;
  order_id: string;
  data: string;
  numero: number;
  stato: StatoRendiconto;
  descrizione_lavori: string | null;
  note: string | null;
  rapportino_id: string | null;
  righe: number;
  totale: number;
  senza_prezzo: number;
  sal_id: string | null;
  /** Stato del rendiconto del periodo che contiene il giorno: in bozza il giorno si corregge ancora. */
  sal_stato: StatoSal | null;
  /** Rapportini del giorno già dentro questo rendiconto. */
  rapportini: number;
  /** Rapportini del giorno non ancora dentro (arrivati dopo, o scritti con il rendiconto già confermato). */
  rapportini_nuovi: number;
  /** Rapportini dentro un rendiconto confermato che poi sono stati rifiutati o annullati. */
  rapportini_ritirati: number;
  /** Quante righe per categoria: il riassunto dell'elenco e il filtro «Trasporti», senza una seconda lettura. */
  n_manodopera: number;
  n_mezzi: number;
  n_trasporti: number;
  n_materiali: number;
  n_voci: number;
}

/**
 * Il viaggio di una riga di trasporto (28/11/2026). Stessi nomi dei campi del rapportino
 * (`lib/campo/viaggiRapportino.ts`): carico, scarico, mezzo o targa, DDT, km. Tutto testo:
 * i km si scrivono come si scrivono, e il PDF li stampa così.
 */
export interface ViaggioRendiconto { carico?: string; scarico?: string; mezzo?: string; ddt?: string; km?: string }

export const CAMPI_VIAGGIO_RENDICONTO: Array<{ chiave: keyof ViaggioRendiconto; etichetta: string; larghezza: string }> = [
  { chiave: "carico", etichetta: "Carico", larghezza: "min-w-[8rem] flex-1" },
  { chiave: "scarico", etichetta: "Scarico", larghezza: "min-w-[8rem] flex-1" },
  { chiave: "mezzo", etichetta: "Mezzo o targa", larghezza: "w-32" },
  { chiave: "ddt", etichetta: "Bolla", larghezza: "w-24" },
  { chiave: "km", etichetta: "Km", larghezza: "w-16" },
];

/** Il viaggio scritto in una riga: «Cava Rossi → Cantiere Po · targa AB123CD · DDT 44 · 42 km». */
export function viaggioInParole(v: ViaggioRendiconto | null | undefined): string {
  if (!v) return "";
  const tratta = [v.carico?.trim(), v.scarico?.trim()].filter(Boolean).join(" → ");
  const resto = [v.mezzo?.trim(), v.ddt?.trim() ? `Bolla ${v.ddt.trim()}` : "", v.km?.trim() ? `${v.km.trim()} km` : ""].filter(Boolean);
  return [tratta, ...resto].filter(Boolean).join(" · ");
}

/** Il viaggio da salvare: i campi vuoti non si scrivono, e un viaggio tutto vuoto non è un viaggio. */
export function viaggioDaSalvare(v: ViaggioRendiconto | null | undefined): ViaggioRendiconto | null {
  if (!v) return null;
  const out: ViaggioRendiconto = {};
  for (const { chiave } of CAMPI_VIAGGIO_RENDICONTO) {
    const testo = v[chiave]?.trim();
    if (testo) out[chiave] = testo;
  }
  return Object.keys(out).length ? out : null;
}

export interface RigaRendiconto {
  /** Chiave locale per React: non va al database. */
  chiave: string;
  categoria: CategoriaRiga;
  descrizione: string;
  unita: string;
  quantita: number;
  prezzo_unitario: number | null;
  prezzo_a_mano: boolean;
  prezzo_fonte: FonteRiga | null;
  listino_voce_id: string | null;
  /** Voce del listino del committente usata (colonna `tariffa_id`): il prezzo viene da lì, collegata o no al generale. */
  appalto_tariffa_id: string | null;
  employee_id: string | null;
  /** Ditta (subappaltatore): senza voce scelta prende la tariffa della ditta. */
  subappaltatore_id: string | null;
  mezzo_id: string | null;
  fase_id: string | null;
  /** Da quale rapportino viene la riga: va rimandato al salvataggio, se no il legame si perde e
   *  un rapportino rifiutato dopo non toglie più le sue voci dalla bozza. */
  id_riga?: string;
  prelievo_stock_id?: string;
  consumo_id?: string;
  da_rapportino_id: string | null;
  /** Maggiorazione (straordinario): importo = quantità × prezzo × (1 + %/100). */
  maggiorazione_pct: number;
  note: string | null;
  /**
   * La voce del computo che questa riga misura (28/11/2026). Su una commessa che si misura sul
   * computo ogni riga «Altre voci» deve dire una delle due cose: la voce del computo, oppure
   * `extra_contratto` — altrimenti il database la rifiuta.
   */
  voce_computo_id: string | null;
  /** La riga è un lavoro fuori contratto. */
  extra_contratto: boolean;
  /** Solo le righe di trasporto: carico, scarico, mezzo o targa, DDT, km (gli stessi campi del rapportino). */
  viaggio: ViaggioRendiconto | null;
  /** Solo in editor: la voce scelta ha un'unità diversa da quella del generale (non va al database). */
  avviso_unita?: string | null;
  /** Solo in editor: i numeri di questa riga com'è stato battuto il testo (non va al database). */
  testi?: Partial<Record<CampoNumericoRiga, string>>;
}

/** I numeri di una riga che si scrivono a mano. */
export type CampoNumericoRiga = "quantita" | "prezzo_unitario" | "maggiorazione_pct";

/** Una voce del listino del committente, come la dà `rendiconto_listino_committente`. */
export interface VoceListinoCommittente {
  appalto_tariffa_id: string;
  tariffa_id: string | null;
  codice: string | null;
  descrizione: string;
  unita: string;
  prezzo: number | null;
  fonte: FonteRiga | string;
  tipo?: string | null;
  collegata: boolean;
  maggiorazione_straordinario_pct?: number;
}

export interface DettaglioRendiconto {
  testata: RendicontoGiornaliero;
  righe: RigaRendiconto[];
}

/** `giorni` = i giorni con rapportini non ancora dentro un rendiconto; si crea un rendiconto per giorno. */
export interface EsitoDaRapportini { prova: boolean; giorni: number; da_creare: number; da_aggiornare: number; gia_fatti: number; creati: string[]; errori?: { data?: string; errore: string }[] }

/** Il rendiconto vivo di un giorno: `aggiunti` righe prese dai rapportini, `nuovi` rapportini rimasti fuori perché è confermato. */
export interface EsitoDelGiorno { id: string; numero: number; stato: StatoRendiconto; aggiunti: number; rapportini: number; nuovi: number }

type Esito<T> = PromiseLike<{ data: T | null; error: unknown }>;
interface Costruttore {
  select: (c: string) => Costruttore;
  eq: (c: string, v: string) => Costruttore;
  in: (c: string, v: string[]) => Costruttore;
  order: (c: string, o?: { ascending: boolean }) => Costruttore;
  then: Esito<unknown[]>["then"];
}
const db = supabase as unknown as {
  from: (t: string) => Costruttore;
  rpc: (f: string, a: object) => Esito<unknown>;
};

async function chiama<T>(funzione: string, args: object): Promise<T> {
  const { data, error } = await db.rpc(funzione, args);
  if (error) throw error;
  return data as T;
}

export const COLONNE_TESTATA = "id, order_id, data, numero, stato, descrizione_lavori, note, rapportino_id, righe, totale, senza_prezzo, sal_id, sal_stato, rapportini, rapportini_nuovi, rapportini_ritirati, n_manodopera, n_mezzi, n_trasporti, n_materiali, n_voci, created_at, updated_at";
const COLONNE_RIGHE = "id, prelievo_stock_id, consumo_id, categoria, descrizione, unita_misura, quantita, prezzo_unitario, prezzo_a_mano, prezzo_fonte, listino_voce_id, tariffa_id, employee_id, subappaltatore_id, mezzo_id, fase_id, da_rapportino_id, maggiorazione_pct, note, viaggio, ordine, voce_computo_id, extra_contratto";

const comeNumero = (x: unknown) => (x == null ? 0 : Number(x));

export function leggiTestata(r: Record<string, unknown>): RendicontoGiornaliero {
  return {
    id: String(r.id), order_id: String(r.order_id), data: String(r.data), numero: comeNumero(r.numero),
    stato: r.stato as StatoRendiconto, descrizione_lavori: (r.descrizione_lavori as string | null) ?? null,
    note: (r.note as string | null) ?? null, created_at: (r.created_at as string | null) ?? null, updated_at: (r.updated_at as string | null) ?? null, rapportino_id: (r.rapportino_id as string | null) ?? null,
    righe: comeNumero(r.righe), totale: comeNumero(r.totale), senza_prezzo: comeNumero(r.senza_prezzo),
    sal_id: (r.sal_id as string | null) ?? null,
    sal_stato: (r.sal_stato as StatoSal | null) ?? null,
    rapportini: comeNumero(r.rapportini), rapportini_nuovi: comeNumero(r.rapportini_nuovi), rapportini_ritirati: comeNumero(r.rapportini_ritirati),
    n_manodopera: comeNumero(r.n_manodopera), n_mezzi: comeNumero(r.n_mezzi), n_trasporti: comeNumero(r.n_trasporti),
    n_materiali: comeNumero(r.n_materiali), n_voci: comeNumero(r.n_voci),
  };
}

/** «2 persone · 1 mezzo» dai conteggi della vista: cosa c'è dentro, senza leggerne le righe. */
export function riassuntoTestata(r: RendicontoGiornaliero, tr: (k: string, v?: Record<string, unknown>) => string): string {
  const parti: Array<[number, string, string]> = [
    [r.n_manodopera, "1 persona", "{n} persone"], [r.n_mezzi, "1 mezzo", "{n} mezzi"],
    [r.n_trasporti, "1 trasporto", "{n} trasporti"], [r.n_materiali, "1 materiale", "{n} materiali"],
    [r.n_voci, "1 voce", "{n} voci"],
  ];
  const testo = parti.filter(([n]) => n > 0).map(([n, uno, molti]) => (n === 1 ? tr(uno) : tr(molti, { n }))).join(" · ");
  return testo || tr("Vuoto");
}

/** Categorie delle righe dei rendiconti dati (una sola lettura per l'elenco): id rendiconto → categorie. */
export async function categorieRigheRendiconti(ids: string[]): Promise<Map<string, CategoriaRiga[]>> {
  const out = new Map<string, CategoriaRiga[]>();
  if (!ids.length) return out;
  const { data, error } = await (db.from("appalto_rendiconto_righe").select("rendiconto_giornaliero_id, categoria")
    .in("rendiconto_giornaliero_id", ids) as unknown as Esito<Array<Record<string, unknown>>>);
  if (error) throw error;
  for (const x of data ?? []) {
    const id = String(x.rendiconto_giornaliero_id);
    out.set(id, [...(out.get(id) ?? []), ((x.categoria as CategoriaRiga | null) ?? "voce")]);
  }
  return out;
}

/** «2 persone · 1 mezzo»: cosa c'è dentro un rendiconto senza descrizione. Vuoto se non ha righe. */
export function riassuntoRighe(categorie: CategoriaRiga[], tr: (k: string, v?: Record<string, unknown>) => string): string {
  if (!categorie.length) return tr("Vuoto");
  const n = (c: CategoriaRiga) => categorie.filter((x) => x === c).length;
  const parti: Array<[CategoriaRiga, string, string]> = [
    ["manodopera", "1 persona", "{n} persone"], ["mezzo", "1 mezzo", "{n} mezzi"], ["trasporto", "1 trasporto", "{n} trasporti"],
    ["materiale", "1 materiale", "{n} materiali"], ["voce", "1 voce", "{n} voci"],
  ];
  return parti.filter(([c]) => n(c) > 0).map(([c, uno, molti]) => (n(c) === 1 ? tr(uno) : tr(molti, { n: n(c) }))).join(" · ");
}

export async function elencoRendiconti(orderId: string): Promise<RendicontoGiornaliero[]> {
  const { data, error } = await (db.from("v_rendiconti_giornalieri").select(COLONNE_TESTATA).eq("order_id", orderId)
    .order("data", { ascending: false }).order("numero", { ascending: false }) as unknown as Esito<Array<Record<string, unknown>>>);
  if (error) throw error;
  return (data ?? []).map(leggiTestata);
}

let contatore = 0;
export const chiaveRiga = () => `r${++contatore}`;

export async function leggiRendiconto(id: string): Promise<DettaglioRendiconto> {
  const t = await (db.from("v_rendiconti_giornalieri").select(COLONNE_TESTATA).eq("id", id) as unknown as Esito<Array<Record<string, unknown>>>);
  if (t.error) throw t.error;
  const testata = t.data?.[0];
  if (!testata) throw new Error("Rendiconto non trovato");
  const r = await (db.from("appalto_rendiconto_righe").select(COLONNE_RIGHE).eq("rendiconto_giornaliero_id", id)
    .order("ordine", { ascending: true }) as unknown as Esito<Array<Record<string, unknown>>>);
  if (r.error) throw r.error;
  return {
    testata: leggiTestata(testata),
    righe: (r.data ?? []).map((x) => ({
      chiave: chiaveRiga(),
      categoria: (x.categoria as CategoriaRiga | null) ?? "voce",
      descrizione: String(x.descrizione ?? ""),
      unita: String(x.unita_misura ?? "cad"),
      quantita: comeNumero(x.quantita),
      prezzo_unitario: x.prezzo_unitario == null ? null : Number(x.prezzo_unitario),
      prezzo_a_mano: x.prezzo_a_mano === true,
      prezzo_fonte: (x.prezzo_fonte as FonteRiga | null) ?? null,
      listino_voce_id: (x.listino_voce_id as string | null) ?? null,
      appalto_tariffa_id: (x.tariffa_id as string | null) ?? null,
      employee_id: (x.employee_id as string | null) ?? null,
      subappaltatore_id: (x.subappaltatore_id as string | null) ?? null,
      mezzo_id: (x.mezzo_id as string | null) ?? null,
      fase_id: (x.fase_id as string | null) ?? null,
      id_riga: String(x.id),
      prelievo_stock_id: x.prelievo_stock_id as string || undefined,
      consumo_id: x.consumo_id as string || undefined,
      da_rapportino_id: (x.da_rapportino_id as string | null) ?? null,
      maggiorazione_pct: comeNumero(x.maggiorazione_pct),
      note: (x.note as string | null) ?? null,
      voce_computo_id: (x.voce_computo_id as string | null) ?? null,
      extra_contratto: x.extra_contratto === true,
      viaggio: viaggioDaSalvare(x.viaggio as ViaggioRendiconto | null),
    })),
  };
}

export interface BozzaRendiconto { righe_viste?: string[]; /** `updated_at` letto all'apertura: se intanto un altro ha salvato, il database rifiuta. */ versione_vista?: string | null; id?: string | null; richiesta_id?: string; order_id: string; data: string; descrizione_lavori: string; note: string; righe: RigaRendiconto[] }

/**
 * Il payload di `rendiconto_giornaliero_salva`. Una riga col listino e senza prezzo a mano NON manda il
 * prezzo: lo calcola il database. Chi ha toccato il prezzo (prezzo_a_mano) lo manda.
 */
export function payloadSalva(b: BozzaRendiconto) {
  return {
    ...(b.righe_viste?.length ? { righe_viste: b.righe_viste } : {}),
    ...(b.id ? { id: b.id } : {}),
    ...(b.id && b.versione_vista ? { versione_vista: b.versione_vista } : {}),
    ...(b.richiesta_id ? { richiesta_id: b.richiesta_id } : {}),
    order_id: b.order_id,
    data: b.data,
    descrizione_lavori: b.descrizione_lavori,
    note: b.note,
    righe: b.righe.map((r) => ({
      categoria: r.categoria,
      descrizione: r.descrizione,
      unita: r.unita,
      quantita: r.quantita,
      // Il prezzo si manda solo se scritto a mano o se non c'è nessuna voce (generale o del committente).
      ...(r.prezzo_a_mano || (!r.listino_voce_id && !r.appalto_tariffa_id && !r.subappaltatore_id && r.prezzo_fonte !== "committente") ? { prezzo_unitario: r.prezzo_unitario } : {}),
      prezzo_a_mano: r.prezzo_a_mano,
      ...(r.listino_voce_id ? { listino_voce_id: r.listino_voce_id } : {}),
      // Con il prezzo a mano la voce del committente non si manda: il prezzo lo ha scritto l'utente.
      ...(r.appalto_tariffa_id && !r.prezzo_a_mano ? { appalto_tariffa_id: r.appalto_tariffa_id } : {}),
      ...(r.subappaltatore_id ? { subappaltatore_id: r.subappaltatore_id } : {}),
      ...(r.maggiorazione_pct > 0 ? { maggiorazione_pct: r.maggiorazione_pct } : {}),
      ...(r.employee_id ? { employee_id: r.employee_id } : {}),
      ...(r.mezzo_id ? { mezzo_id: r.mezzo_id } : {}),
      ...(r.fase_id ? { fase_id: r.fase_id } : {}),
      ...(r.prelievo_stock_id ? { prelievo_stock_id: r.prelievo_stock_id, consumo_id: r.consumo_id } : {}),
      ...(r.da_rapportino_id ? { da_rapportino_id: r.da_rapportino_id } : {}),
      ...(r.note ? { note: r.note } : {}),
      ...(r.voce_computo_id ? { voce_computo_id: r.voce_computo_id } : {}),
      ...(r.extra_contratto ? { extra_contratto: true } : {}),
      ...(viaggioDaSalvare(r.viaggio) ? { viaggio: viaggioDaSalvare(r.viaggio) } : {}),
    })),
  };
}

export const salvaRendiconto = (b: BozzaRendiconto) => chiama<string>("rendiconto_giornaliero_salva", { p: payloadSalva(b) });
export const confermaRendiconto = (id: string) => chiama<unknown>("rendiconto_giornaliero_conferma", { p_id: id });
export const riapriRendiconto = (id: string) => chiama<unknown>("rendiconto_giornaliero_riapri", { p_id: id });
export const annullaRendiconto = (id: string) => chiama<unknown>("rendiconto_giornaliero_annulla", { p_id: id });
/** Il rendiconto del giorno del rapportino: lo stesso per tutti i rapportini di quel giorno. */
export const rendicontoDaRapportino = (rapportinoId: string) => chiama<string>("rendiconto_giornaliero_da_rapportino", { p_rapportino_id: rapportinoId });
export const rendicontoDelGiorno = (orderId: string, data: string, rendicontoId?: string) =>
  chiama<EsitoDelGiorno>("rendiconto_giornaliero_del_giorno", { p_order_id: orderId, p_data: data, ...(rendicontoId ? { p_rendiconto_id: rendicontoId } : {}) });
export const rendicontiDaRapportini = (orderId: string, prova: boolean, dal: string | null = null, al: string | null = null) =>
  chiama<EsitoDaRapportini>("rendiconti_giornalieri_da_rapportini", { p_order_id: orderId, p_dal: dal, p_al: al, p_prova: prova });

export const importoRiga = (r: Pick<RigaRendiconto, "quantita" | "prezzo_unitario"> & { maggiorazione_pct?: number | null }) =>
  importoDecimale(Number(r.quantita || 0), Number(r.prezzo_unitario ?? 0), Number(r.maggiorazione_pct ?? 0));

export const rendicontoCopia = (origine: string, data: string, destinazione?: string) =>
  chiama<{ id: string; numero: number; stato: StatoRendiconto; copiate: number }>("rendiconto_giornaliero_copia", { p_origine: origine, p_data: data, ...(destinazione ? { p_destinazione: destinazione } : {}) });

export const listinoCommittente = (orderId: string, data: string, testo: string) =>
  chiama<VoceListinoCommittente[]>("rendiconto_listino_committente", { p_order_id: orderId, p_data: data, p_testo: testo, p_limite: 20 });

/**
 * I mezzi dell'azienda senza voce di listino, con le voci che somigliano al loro nome
 * (28/11/2026): l'elenco da sistemare in blocco, dalla schermata dei Mezzi. Senza la voce, nei
 * rendiconti il mezzo nasce a prezzo zero.
 */
export interface MezzoSenzaVoce {
  mezzo_id: string; nome: string; targa: string | null; tipo: string | null;
  proposte: Array<{ listino_voce_id: string; descrizione: string; unita: string | null; prezzo: number | null; somiglianza: number }>;
}

export const mezziSenzaVoce = (companyId: string) =>
  chiama<MezzoSenzaVoce[]>("mezzi_senza_voce_proposte", { p_company: companyId, p_limite: 100 });

export const vociNoloAzienda = (companyId: string) =>
  chiama<Array<{ listino_voce_id: string; descrizione: string; unita: string | null; prezzo: number | null; tipo: string | null }>>(
    "voci_nolo_azienda", { p_company: companyId, p_limite: 200 });

/**
 * Una voce di listino che somiglia a quello che c'è scritto nella riga (`voci_listino_simili`,
 * 28/11/2026): si propone, non si applica da sé — su un documento che va al committente un prezzo
 * sbagliato è peggio di un prezzo mancante.
 */
export interface VoceSimile {
  listino_voce_id: string | null; appalto_tariffa_id: string | null;
  descrizione: string; unita: string | null; prezzo: number | null; fonte: string; somiglianza: number;
}

export const vociListinoSimili = (orderId: string, testo: string, categoria: CategoriaRiga) =>
  chiama<VoceSimile[]>("voci_listino_simili", { p_order: orderId, p_testo: testo, p_categoria: categoria, p_limite: 8 });

/**
 * La voce di listino che vale per le **ore di questa commessa** (`orders.tariffa_manodopera_id`).
 * Fino al 28/11/2026 si poteva scrivere solo da SQL: per questo era compilata su 4 commesse su 212
 * in Demo Azienda 2, e le righe di manodopera nascevano senza prezzo ogni volta che il listino
 * generale aveva più di una voce di manodopera.
 */
export const commessaVoceManodopera = (orderId: string, voce: string | null) =>
  chiama<{ tariffa_manodopera_id: string | null; descrizione: string | null; prezzo: number | null; unita: string | null }>(
    "commessa_voce_manodopera_imposta", { p_order: orderId, p_voce: voce });

/**
 * L'IVA del rendiconto, scelta una volta per commessa (28/11/2026): niente (importi IVA esclusa),
 * aggiunta al totale, o già compresa nei prezzi. `inversione` viene dal contratto col committente
 * e vince su tutto: in inversione contabile l'IVA non si applica.
 */
export interface IvaRendiconto { iva_pct: number | null; iva_compresa: boolean; inversione: boolean }

export const leggiIvaRendiconto = (orderId: string) =>
  chiama<IvaRendiconto>("rendiconto_iva_commessa", { p_order: orderId });

export const salvaIvaRendiconto = (orderId: string, pct: number | null, compresa: boolean) =>
  chiama<IvaRendiconto>("rendiconto_iva_imposta", { p_order: orderId, p_pct: pct, p_compresa: compresa });

/** Il totale che il committente legge, con la scelta dell'IVA applicata. */
export function totaleConIva(somma: number, iva: IvaRendiconto | null | undefined) {
  const pct = iva && !iva.inversione ? iva.iva_pct : null;
  return riepilogoIva(somma, pct, iva?.iva_compresa === true);
}

export const salvaPrezzoPerCommittente = (orderId: string, listinoVoceId: string, prezzo: number, unita?: string, descrizione?: string) =>
  chiama<{ appalto_tariffa_id: string; contratto_id: string; contratto_creato: boolean }>("listino_committente_salva_prezzo", {
    p_order_id: orderId, p_listino_voce_id: listinoVoceId, p_prezzo: prezzo,
    ...(unita ? { p_unita: unita } : {}), ...(descrizione ? { p_descrizione: descrizione } : {}),
  });

/** Voci del committente prima, poi quelle del generale (senza ripetere quelle già collegate). */
export function unisciVoci<G extends { tariffa_id?: string }>(committente: VoceListinoCommittente[], generale: G[]) {
  const collegate = new Set(committente.map((v) => v.tariffa_id).filter(Boolean));
  return {
    committente,
    generale: generale.filter((v) => !v.tariffa_id || !collegate.has(v.tariffa_id)),
  };
}

/** Il rendiconto è vuoto e in bozza: si può riempire copiando un altro giorno. */
export const puoCopiare = (stato: StatoRendiconto, nRighe: number) => stato === "bozza" && nRighe === 0;

/** Unità scritta nella riga ≠ unità della voce scelta (ora ≠ giornata, mq ≠ pz): la quantità va riscritta. */
// Stesse equivalenze di private.unita_normale per le ore del rendiconto.
// In più le scritture che arrivano dai listini importati («h.», «gg»): senza, 8 ore diventavano 1.
const UNITA_ORE = new Set(["ora", "ore", "h", "hh", "nore", "nr ore", "ora/e", "oreuomo", "ore uomo", "h uomo"]);
const UNITA_GIORNATE = new Set(["giornata", "giornate", "giorno", "giorni", "gg", "g", "uomo_giorno", "uomo/giorno", "uomogiorno", "ug"]);
const unitaLavoro = (s: string) => {
  const u = s.toLowerCase().replace(/\./g, "").trim();
  if (UNITA_ORE.has(u)) return "ora";
  return UNITA_GIORNATE.has(u) ? "giornata" : u;
};

export const avvisoUnitaVoce = (unitaRiga: string, unitaVoce: string | null | undefined) =>
  !!unitaVoce && unitaLavoro(unitaRiga) !== unitaLavoro(unitaVoce);

export const ETICHETTA_FONTE: Record<FonteRiga, string> = {
  cantiere: "prezzo di cantiere",
  committente: "listino committente",
  generale: "listino generale",
  manuale: "a mano",
  mancante: "prezzo da definire",
};

/** Una riga è «senza prezzo» come la vede il database: prezzo 0 non scritto a mano. */
export const senzaPrezzo = (r: Pick<RigaRendiconto, "prezzo_unitario" | "prezzo_a_mano" | "listino_voce_id" | "prezzo_fonte"> & Partial<Pick<RigaRendiconto, "appalto_tariffa_id" | "subappaltatore_id">>) =>
  !r.prezzo_a_mano && (r.prezzo_fonte === "mancante" || (r.prezzo_unitario != null && r.prezzo_unitario === 0)
    || (r.prezzo_unitario == null && !r.listino_voce_id && !r.appalto_tariffa_id && !r.subappaltatore_id));

/** Una voce proposta dal database per manodopera, mezzo o ditta (`rendiconto_voci_predefinite`). */
export interface VocePredefinita {
  listino_voce_id: string | null;
  unita: string | null;
  prezzo: number | null;
  fonte: FonteRiga | null;
  unita_diverse?: boolean;
  unita_generale?: string | null;
  prezzo_generale?: number | null;
  descrizione?: string | null;
  codice?: string | null;
  appalto_tariffa_id?: string | null;
  maggiorazione_straordinario_pct?: number | null;
}
export interface VociPredefinite {
  data?: string;
  manodopera?: VocePredefinita | null;
  mezzi?: Array<VocePredefinita & { mezzo_id: string }>;
  ditte?: Array<VocePredefinita & { subappaltatore_id: string }>;
}
/** Voce, unità e prezzo con cui nascono le righe aggiunte a mano. Senza il permesso importi risponde `{}`. */
export const vociPredefinite = (orderId: string, data: string) =>
  chiama<VociPredefinite | null>("rendiconto_voci_predefinite", { p_order_id: orderId, p_data: data });

/** Per le commesse appena create può mancare la voce ore. Usa solo il prezzo
 * di vendita per il giorno scelto, mai il costo interno del dipendente. */
export async function tariffaOreIniziale(orderId: string, data: string): Promise<VocePredefinita | null> {
  const contratto = await chiama<VoceListinoCommittente[]>("rendiconto_listino_committente",
    { p_order_id: orderId, p_data: data, p_testo: "", p_limite: 100 });
  if (!Array.isArray(contratto) || contratto.length >= 100) return null;
  const perOperai = (v: { descrizione?: string }) => !/sub[ -]?appalt|ditta esterna|conto terzi|squadra esterna/i.test(v.descrizione ?? "");
  const ore = contratto.filter(v => v.tipo === "manodopera" && perOperai(v));
  if (ore.length) {
    // Più nominativi possono condividere la stessa voce. Non associare mai
    // il nome del primo operaio alle ore di tutti gli altri.
    const comuni = ore.filter(v => /^(ore (in )?economia operai|manodopera|ore operai)$/i.test(v.descrizione?.trim() ?? ""));
    const v = ore.length === 1 ? ore[0] : comuni.length === 1 ? comuni[0] : null;
    if (!v || (ore.length > 1 && (!v.tariffa_id || !ore.every(x =>
      x.tariffa_id === v.tariffa_id && x.prezzo === v.prezzo && x.fonte === v.fonte &&
      x.maggiorazione_straordinario_pct === v.maggiorazione_straordinario_pct &&
      x.unita?.trim() && !avvisoUnitaVoce("ora", x.unita))))) return null;
    if (!v.appalto_tariffa_id || !v.unita?.trim() || avvisoUnitaVoce("ora", v.unita) || v.prezzo == null || v.prezzo <= 0) return null;
    return { listino_voce_id: v.tariffa_id ?? null, appalto_tariffa_id: v.appalto_tariffa_id,
      unita: v.unita, prezzo: v.prezzo, fonte: v.fonte === "cantiere" ? "cantiere" : "committente" };
  }
  const generale = await chiama<Array<{ categoria: string; descrizione?: string; tariffa_id: string; unita: string; prezzo: number | null; fonte: FonteRiga; abbinamento_ambiguo?: boolean; unita_diverse?: boolean }>>(
    "commessa_listino_cerca", { p_order_id: orderId, p_data: data, p_testo: "manodopera", p_limite: 100 });
  if (!Array.isArray(generale) || generale.length >= 100) return null;
  // Il listino restituisce in categoria anche il gruppo di lavorazione (es. posa).
  // Accettiamo solo il nome esplicito delle ore operai, mai una generica voce di posa.
  const voci = generale.filter(v => v.tariffa_id && perOperai(v) &&
    (v.categoria === "manodopera" || /^ore (in )?economia operai$/i.test(v.descrizione?.trim() ?? "")));
  const v = voci[0];
  return voci.length === 1 && !v.abbinamento_ambiguo && !v.unita_diverse && v.unita?.trim() && !avvisoUnitaVoce("ora", v.unita) && v.prezzo != null && v.prezzo > 0
    ? { listino_voce_id: v.tariffa_id, unita: v.unita, prezzo: v.prezzo, fonte: v.fonte } : null;
}

const numeroIt = (n: number) => String(Math.round(n * 100) / 100).replace(".", ",");

/**
 * Le ore digitate nella quantità dell'unità della voce, come fa il database (`private.quantita_per_unita`):
 * giornata e uomo_giorno 0,5 fino a 4 h, 1 oltre; ora = le ore; altre unità 1 da controllare.
 */
export function oreInUnitaVoce(ore: number, unita: string | null | undefined): { unita: string; quantita: number; avviso: string | null } {
  const u = (unita || "ora").trim();
  if (unitaLavoro(u) === "ora") return { unita: "ora", quantita: ore, avviso: null };
  if (unitaLavoro(u) === "giornata") {
    const quantita = ore <= 4 ? 0.5 : 1;
    return { unita: u, quantita, avviso: `Nel listino è a ${u}: ${numeroIt(ore)} h = ${numeroIt(quantita)}` };
  }
  return { unita: u, quantita: 1, avviso: `Nel listino è a ${u}: le ${numeroIt(ore)} h non si convertono, controlla la quantità` };
}

/** I campi di una riga nuova (persona, ditta o mezzo) presi dalla voce predefinita; senza voce resta «ora». */
export function campiDaPredefinita(v: VocePredefinita | null | undefined, ore = 8): Pick<RigaRendiconto, "unita" | "quantita" | "listino_voce_id" | "prezzo_unitario" | "prezzo_fonte" | "avviso_unita"> & { appalto_tariffa_id?: string } {
  if (!v?.listino_voce_id && !v?.appalto_tariffa_id) return { unita: "ora", quantita: ore, listino_voce_id: null, prezzo_unitario: null, prezzo_fonte: "mancante", avviso_unita: null };
  const c = oreInUnitaVoce(ore, v.unita);
  const diverse = v.unita_diverse && v.unita_generale && v.unita
    ? `Il committente la prezza a ${v.unita}, il listino generale a ${v.unita_generale}: scrivi la quantità in ${v.unita}.` : null;
  return {
    ...(v.appalto_tariffa_id ? { appalto_tariffa_id: v.appalto_tariffa_id } : {}),
    unita: c.unita, quantita: c.quantita, listino_voce_id: v.listino_voce_id, prezzo_unitario: v.prezzo ?? null,
    prezzo_fonte: v.prezzo == null ? "mancante" : (v.fonte ?? null), avviso_unita: [c.avviso, diverse].filter(Boolean).join(" · ") || null,
  };
}

/**
 * Le voci di listino che somigliano a un mezzo, per le righe che restano senza prezzo
 * (28/11/2026). Prima quelle del committente, poi quelle generali di tipo nolo: il database
 * propone, non applica. `mezzoCollegaVoce` fa il legame una volta sul mezzo, e da lì in avanti il
 * prezzo arriva da sé in ogni rendiconto.
 */
export interface VoceSuggeritaMezzo {
  listino_voce_id: string | null;
  appalto_tariffa_id: string | null;
  descrizione: string;
  unita: string | null;
  prezzo: number | null;
  fonte: string;
  somiglianza: number;
}

export async function vociSuggeriteMezzo(orderId: string, mezzoId: string): Promise<VoceSuggeritaMezzo[]> {
  const { data, error } = await db.rpc("mezzo_voci_suggerite", { p_order: orderId, p_mezzo: mezzoId, p_limite: 6 });
  if (error) throw error;
  return ((data ?? []) as Array<Record<string, unknown>>).map((x) => ({
    listino_voce_id: (x.listino_voce_id as string | null) ?? null,
    appalto_tariffa_id: (x.appalto_tariffa_id as string | null) ?? null,
    descrizione: String(x.descrizione ?? ""),
    unita: (x.unita as string | null) ?? null,
    prezzo: x.prezzo == null ? null : Number(x.prezzo),
    fonte: String(x.fonte ?? ""),
    somiglianza: Number(x.somiglianza ?? 0),
  }));
}

export const mezzoCollegaVoce = (mezzoId: string, voceId: string | null) =>
  chiama<unknown>("mezzo_collega_voce", { p_mezzo: mezzoId, p_voce: voceId });

/** Riferimento del computo. Non sostituisce la tariffa concordata senza scelta esplicita. */
export function prezzoDaComputo(voce: { importo: number | null; quantita: number; unita: string | null }, unita: string) {
  if (!voce.unita?.trim() || avvisoUnitaVoce(unita, voce.unita) || voce.importo == null ||
      !Number.isFinite(voce.importo) || voce.importo < 0 || !Number.isFinite(voce.quantita) || voce.quantita <= 0) return null;
  const prezzo = voce.importo / voce.quantita;
  // Evita prezzi ricavati che non riproducono l'importo originario al centesimo.
  const centesimi = Math.round(prezzo * 100);
  if (Math.round(centesimi * voce.quantita) !== Math.round(voce.importo * 100)) return null;
  return centesimi / 100;
}
