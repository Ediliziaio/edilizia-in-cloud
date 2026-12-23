/**
 * I prezzi dell'azienda PRIMA della stima.
 *
 * Il 23/12/2026 nelle bozze c'erano 93 voci stimate da Silvio contro 57 prese dal listino: il listino si apriva solo
 * quando il modello decideva da sé di cercare, e i preventivi già fatti non li leggeva nessuno. Qui stanno le due cose
 * che mancavano, tutte senza AI e senza costo: ritrovare un prezzo che l'azienda ha già usato, e riconoscere da soli
 * una voce che è proprio quella richiesta. Un abbinamento dubbio non si decide qui: lo guarda il modello.
 *
 * Nessuna importazione remota: il file è usato anche dal browser e dai test.
 */
import type { QuoteChatProposal, QuoteChatReference } from "./quoteConversation.ts";
import { assessCatalogueMatch, catalogueObject, catalogueTokens, catalogueUnit } from "./quoteCatalogue.ts";

/** Id riservato: un prezzo passato non è una voce di listino e non deve mai diventarne il collegamento. */
export const QUOTE_STORICO_SOURCE_ID = "00000000-0000-4000-b000-0000000000ff";
export type PrezzoPassato = {
  riferimento: QuoteChatReference;
  /** Quante volte l'azienda l'ha usato, e fra quali estremi. */
  usi: number; min: number; max: number;
};
type StoricoDb = { from(table: string): any }; // eslint-disable-line @typescript-eslint/no-explicit-any
type Riga = Record<string, unknown>;
type Letta = { descrizione: string; unita: string; prezzo: number; data: string };

const LIMITI = { bozze: 20, preventivi: 30, righe: 400, mesi: 24, perVoce: 8, candidati: 12 } as const;
const STATI_VALIDI = ["accettata", "accettato", "convertita", "inviata", "scaduta", "scaduto"];
/** Prezzi scritti in un preventivo ma non dell'azienda: stime, computi di gara di altri, modelli e listini di esempio. */
const FONTE_NON_SUA = /^\s*(?:stima|importat)|modello di lavoro|dimostrativ|esempio/i;
const RIGA_NON_LAVORO = /^(?:nota|note|sconto|discount|subtotal|subtotale)$/i;

const oggetto = (v: unknown): Riga => v && typeof v === "object" && !Array.isArray(v) ? v as Riga : {};
const testo = (v: unknown, max: number) => typeof v === "string" ? v.trim().slice(0, max) : "";
const semplice = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** «28,50», «1.250,00», 32.2. Un «1.250» senza virgola può essere mille o uno: nel dubbio non è un prezzo. */
function importo(v: unknown): number | null {
  const s = typeof v === "number" ? String(v) : typeof v === "string" ? v.trim() : "";
  if (!s || /^\d{1,3}(?:\.\d{3})+$/.test(s) && typeof v === "string") return null;
  const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  return Number.isFinite(n) && n > 0 && n <= 1_000_000 ? n : null;
}
const aCorpo = (unita: string) => /corpo/i.test(unita);

function daBozza(raw: unknown, data: string): Letta | null {
  const v = oggetto(raw);
  if (v.opzionale === true || FONTE_NON_SUA.test(testo(v.fonte, 200))) return null;
  if (["estimate", "ai-estimate", "demo"].includes(testo(oggetto(v.provenienza_prezzo).origin, 40))) return null;
  if (testo(oggetto(oggetto(v.progressione_dati).vendita).stato, 40) === "indicativo") return null;
  return lavoro(testo(v.descrizione, 600), testo(v.unita, 40), importo(v.prezzo), data);
}
function daPreventivo(raw: unknown, data: string): Letta | null {
  const v = oggetto(raw);
  if (v.is_optional === true || RIGA_NON_LAVORO.test(testo(v.item_category, 40))) return null;
  const sconto = v.discount_percent == null ? 0 : Number(v.discount_percent);
  const pieno = importo(v.unit_price);
  if (pieno == null || !Number.isFinite(sconto) || sconto < 0 || sconto >= 100) return null;
  const descrizione = [testo(v.name, 300), testo(v.description, 300)].filter(Boolean).join(" — ");
  return lavoro(descrizione, testo(v.unit_of_measure, 40), Math.round(pieno * (100 - sconto)) / 100, data);
}
/** Un prezzo «a corpo» vale per QUEL lavoro: su un altro cantiere non dice niente. */
function lavoro(descrizione: string, unita: string, prezzo: number | null, data: string): Letta | null {
  return descrizione && unita && !aCorpo(unita) && prezzo != null ? { descrizione, unita, prezzo, data } : null;
}

const soloValide = (righe: Array<Letta | null>) => righe.filter((r): r is Letta => r !== null);

const PARTICELLE = new Set("di del dello della dei degli delle da dal dalla con per il lo la i gli le un una e ed in a al alla su".split(" "));
const chiave = (r: Letta) => `${catalogueUnit(r.unita)}|${(semplice(r.descrizione).match(/[a-z0-9]+/g) ?? []).filter(w => !PARTICELLE.has(w)).join(" ")}`;

const radice = (w: string) => w.slice(0, Math.max(4, w.length - 2));
const presente = (w: string, dove: readonly string[]) => dove.some(v => v.startsWith(radice(w)));
const comuni = (di: readonly string[], dove: readonly string[]) => di.reduce((n, w) => n + (presente(w, dove) ? 1 : 0), 0);

/** Parole di contorno: «Formazione di drenaggio» è «Drenaggio», «Nuovo massetto» è «Massetto». */
const CONTORNO = new Set("nuovo nuova nuovi nuove formazione esecuzione realizzazione esistente esistenti opere lavori".split(" "));
const parole = (s: string) => catalogueTokens(s).filter(w => !CONTORNO.has(w));
/** Un titolo di una parola sola («Massetto») basta come candidato: poi sceglie il modello. */
const abbastanza = (titolo: readonly string[], dove: readonly string[]) => titolo.length > 0 && comuni(titolo, dove) >= Math.min(2, titolo.length);

/** Un candidato da far guardare al modello: nessun contrasto tecnico e abbastanza parole vere in comune. */
export function corrispondenzaPlausibile(p: QuoteChatProposal, ref: QuoteChatReference): boolean {
  return abbastanza(parole(p.title), parole(ref.description)) && !assessCatalogueMatch(p, ref).length;
}

const MATERIALI = ["cartongess", "lateriz", "matton", "calcestruzz", "pvc", "allumini", "legn", "acciai", "rame", "multistrat", "marm", "granit", "gres", "ceramic", "vetr", "resin", "laminat", "parquet", "polistiren", "sughero"];
const PERIMETRO = [/fornitur|fornit[aoie]\b/, /\bposa\b|posat[aoie]|in opera|installazion|montaggi/, /smaltiment|discaric|trasport/];
const numeri = (s: string) => new Set((s.match(/\d+(?:[.,]\d+)?/g) ?? []).map(n => String(Number(n.replace(",", ".")))));
const contenuti = (a: Set<string>, b: Set<string>) => [...a].every(n => b.has(n));

/**
 * La voce richiesta è PROPRIO questa: stesse parole nei due sensi, stesse misure, stessi materiali, stesso perimetro
 * (fornitura, posa, smaltimento), stessa unità. È severa apposta: qui il prezzo entra senza che nessuno ci ragioni.
 */
function stessaVoce(p: QuoteChatProposal, ref: QuoteChatReference): boolean {
  if (assessCatalogueMatch(p, ref).length) return false;
  const richiesta = semplice(`${p.title} ${p.description}`), trovata = semplice(ref.description), oggettoTrovato = catalogueObject(ref.description);
  const titolo = parole(p.title), cercate = parole(oggettoTrovato);
  if (titolo.length < 2 || comuni(titolo, parole(ref.description)) < titolo.length) return false;
  if (comuni(cercate, parole(richiesta)) < cercate.length) return false;
  if (!contenuti(numeri(richiesta), numeri(trovata)) || !contenuti(numeri(oggettoTrovato), numeri(richiesta))) return false;
  if (MATERIALI.some(m => richiesta.includes(m) !== trovata.includes(m))) return false;
  return PERIMETRO.every(re => re.test(richiesta) === re.test(trovata));
}
/** Due voci ugualmente giuste con prezzi diversi: non si sceglie a caso. */
export function corrispondenzaSicura(p: QuoteChatProposal, refs: readonly QuoteChatReference[]): QuoteChatReference | null {
  const giuste = refs.filter(r => stessaVoce(p, r));
  return giuste.length && giuste.every(r => r.price === giuste[0].price) ? giuste[0] : null;
}

const euro = (n: number) => n.toLocaleString("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Comincia per «Storico preventivo»: è il segno che l'interfaccia riconosce, e che i documenti del cliente tolgono. */
export function basePrezzoPassato(p: PrezzoPassato): string {
  const r = p.riferimento;
  const variato = p.usi > 1 ? ` Usato ${p.usi} volte${p.max > p.min ? `, tra ${euro(p.min)} e ${euro(p.max)} €` : ""}.` : "";
  return `${r.sourceName}: «${r.description.replace(/\s+/g, " ").slice(0, 160)}», ${euro(r.price!)} €/${r.unit}.${variato} Da verificare per questo lavoro.`;
}

async function leggi(query: any, signal?: AbortSignal): Promise<Riga[]> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const { data, error } = await (signal ? query.abortSignal(signal) : query);
  if (error) throw new Error("Preventivi precedenti non disponibili");
  return Array.isArray(data) ? data.map(oggetto) : [];
}
async function leggiBozze(db: StoricoDb, companyId: string, dal: string, signal?: AbortSignal): Promise<Letta[]> {
  const bozze = await leggi(db.from("computo_preventivo_drafts").select("id,company_id,updated_at,voci:payload->voci").eq("company_id", companyId)
    .gte("updated_at", dal).order("updated_at", { ascending: false }).limit(LIMITI.bozze), signal);
  return bozze.flatMap(b => Array.isArray(b.voci) ? soloValide(b.voci.map(v => daBozza(v, testo(b.updated_at, 40)))) : []);
}
async function leggiPreventivi(db: StoricoDb, companyId: string, dal: string, signal?: AbortSignal): Promise<Letta[]> {
  const preventivi = await leggi(db.from("quotes").select("id,company_id,status,created_at").eq("company_id", companyId).is("deleted_at", null)
    .in("status", STATI_VALIDI).gte("created_at", dal).order("created_at", { ascending: false }).limit(LIMITI.preventivi), signal);
  if (!preventivi.length) return [];
  const date = new Map(preventivi.map(q => [q.id, testo(q.created_at, 40)]));
  const righe = await leggi(db.from("quote_items").select("id,company_id,quote_id,name,description,unit_of_measure,unit_price,discount_percent,is_optional,item_category")
    .eq("company_id", companyId).in("quote_id", [...date.keys()]).gt("unit_price", 0).limit(LIMITI.righe), signal);
  return soloValide(righe.map(r => daPreventivo(r, date.get(r.quote_id) ?? "")));
}

/**
 * Le lavorazioni simili a quelle da prezzare già presenti nei preventivi dell'azienda, dalla più recente.
 * `db` deve essere il client dell'UTENTE: così ognuno riusa solo i prezzi dei preventivi che può aprire.
 * È un aiuto: una lettura non riuscita non ferma il preventivo.
 */
export async function cercaPrezziPassati(
  db: StoricoDb, companyId: string, targets: readonly QuoteChatProposal[], opts: { signal?: AbortSignal; adesso?: Date } = {},
): Promise<PrezzoPassato[]> {
  if (!targets.length) return [];
  const adesso = opts.adesso ?? new Date(), dal = new Date(adesso);
  dal.setMonth(dal.getMonth() - LIMITI.mesi);
  const esiti = await Promise.allSettled([leggiBozze(db, companyId, dal.toISOString(), opts.signal), leggiPreventivi(db, companyId, dal.toISOString(), opts.signal)]);
  const lette = esiti.flatMap(e => e.status === "fulfilled" ? e.value : [])
    .filter(r => Date.parse(r.data) >= dal.getTime()).sort((a, b) => Date.parse(b.data) - Date.parse(a.data));

  const gruppi = new Map<string, Letta & { usi: number; min: number; max: number }>();
  for (const r of lette) {
    const k = chiave(r), g = gruppi.get(k);
    if (g) { g.usi++; g.min = Math.min(g.min, r.prezzo); g.max = Math.max(g.max, r.prezzo); } else gruppi.set(k, { ...r, usi: 1, min: r.prezzo, max: r.prezzo });
  }
  // Prima un confronto veloce sulle parole, poi i controlli tecnici solo sui pochi rimasti.
  const righe = [...gruppi.values()].map((g, i) => ({ g, i, testo: parole(g.descrizione) }));
  const scelti = new Set<number>();
  const passati = righe.map(({ g, i }): PrezzoPassato => ({ usi: g.usi, min: g.min, max: g.max, riferimento: {
    id: `00000000-0000-4000-b001-${String(i + 1).padStart(12, "0")}`, sourceId: QUOTE_STORICO_SOURCE_ID, code: `STORICO-${i + 1}`, description: g.descrizione,
    unit: g.unita, price: g.prezzo, sourceName: `Storico preventivo del ${g.data.slice(0, 10).split("-").reverse().join("/")}`, edition: null } }));
  for (const t of targets.slice(0, 30)) {
    const titolo = parole(t.title);
    righe.filter(r => abbastanza(titolo, r.testo)).map(r => ({ i: r.i, n: comuni(titolo, r.testo) })).sort((a, b) => b.n - a.n || a.i - b.i).slice(0, LIMITI.perVoce)
      .forEach(r => { if (corrispondenzaPlausibile(t, passati[r.i].riferimento)) scelti.add(r.i); });
  }
  return [...scelti].sort((a, b) => a - b).slice(0, LIMITI.candidati).map(i => passati[i]);
}
