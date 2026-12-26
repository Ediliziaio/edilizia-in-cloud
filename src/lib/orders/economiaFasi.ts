import { resoAcquisto } from "./costiFaseDdt";
import type { TotalePrevistoSalvato } from "./previsionaleSalvato";

/**
 * Economia delle lavorazioni di una commessa (06/10/2026).
 *
 * Per ogni fase tre numeri, come li ragiona un'impresa edile:
 * - VENDUTO: quanto paga il cliente per quella lavorazione. È l'importo
 *   scritto sulla fase dall'ufficio (importo_venduto); se manca, le righe del
 *   contratto collegate alla fase (order_items.phase_id) con un prezzo:
 *   prezzo × quantità, meno lo sconto di riga. Nelle commesse vere le righe
 *   collegate sono spesso materiali senza prezzo di vendita: senza l'importo
 *   sulla fase il venduto di una lavorazione non si potrebbe dire.
 * - COSTO PREVISTO: manodopera e ditte previste (cost_preventivo delle
 *   assegnazioni) più il costo d'acquisto delle righe collegate
 *   (purchase_price, altrimenti standard_cost). Dove nessuna assegnazione ha
 *   un costo previsto, vale quello delle voci del preventivo da cui è nata la
 *   fase (order_work_phase_voci: quantità × costo del listino, 29/10/2026);
 *   lo stesso per i materiali, se nessuna riga collegata ha un costo. Mai le
 *   due cose insieme: sarebbe lo stesso lavoro contato due volte.
 * - COSTO CONSUNTIVO: quello sostenuto. Manodopera e ditte registrate
 *   (total_cost, la fonte del conto economico) più acquisti e scarichi di
 *   magazzino delle righe della fase, con la regola di v_ordine_marginalita:
 *   lo scarico di una riga già coperta da un ordine d'acquisto non si conta
 *   due volte. Il materiale che nessuna riga prevedeva (scritto a mano sul
 *   rapportino) va alla fase dichiarata sul movimento, o a `senzaFase`.
 *   Con `costiDiretti` anche fatture e spese della commessa, ripartite da
 *   costiDirettiFasi: il consuntivo delle ditte arriva dalle loro fatture.
 * Quello che non sta in una fase (righe e persone senza fase) va in
 * `senzaFase`; provvigioni, errori e rimborsi restano del conto economico
 * della commessa.
 */

export interface RigaContrattoFase {
  ddt_riga_origine_id?: string | null;
  id: string;
  phase_id: string | null;
  quantity: number;
  unit_price: number | null;
  discount_percent: number | null;
  purchase_price: number | null;
  standard_cost: number | null;
}

export interface AssegnazioneFase {
  employee_id?: string | null;
  planned_hours?: number | null;
  phase_id: string | null;
  /** employee = persona interna (order_employees), team = ditta (order_external_teams). */
  source: "employee" | "team";
  cost_preventivo: number;
  cost_consuntivo: number;
  /** Solo ditte: gli importi si scrivono con l'IVA della fattura; qui si confrontano col venduto senza IVA. 0 se manca (reverse charge). */
  vat_rate?: number | null;
}

/** Voce prevista della lavorazione (order_work_phase_voci): unitari senza IVA. */
export interface VocePrevistaFase {
  id?: string;
  subphase_id?: string | null;
  phase_id: string;
  quantita: number;
  costo_manodopera: number;
  costo_materiali: number;
}

/** Riga di un ordine d'acquisto della commessa già emesso (inviato, confermato, parziale, ricevuto). */
export interface RigaAcquisto {
  order_item_id: string | null;
  quantity?: number | null;
  line_total: number | null;
}

/** Movimento di magazzino della commessa, col suo costo unitario. */
export interface MovimentoMagazzino {
  order_item_id: string | null;
  stock_item_id?: string | null;
  lot_number?: string | null;
  costo_provvisorio?: boolean | null;
  /** La lavorazione dichiarata sul rapportino, per il materiale che non ha una riga di contratto. */
  phase_id?: string | null;
  movement_type: string;
  quantity: number;
  unit_cost: number | null;
  rientro_commessa?: boolean | null;
  notes?: string | null;
}

export interface VociCosto {
  manodopera: number;
  ditte: number;
  materiali: number;
}
/** Il sostenuto ha anche gli altri costi diretti: noli, professionisti, spese. */
export interface VociConsuntivo extends VociCosto { altri: number }

/** Da dove viene il venduto: scritto sulla fase, dalle righe del contratto, o non c'è. */
export type FonteVenduto = "fase" | "righe" | null;

/**
 * Da dove viene il costo previsto. Lavoro: le assegnazioni (persone e ditte) o
 * le voci del preventivo. Materiali: le righe del contratto o le voci del
 * preventivo. «misto» solo nel totale, quando le fasi non vanno tutte uguali.
 */
export interface FontePrevisto {
  lavoro: "assegnazioni" | "preventivo" | "misto" | null;
  materiali: "righe" | "preventivo" | "misto" | null;
}

export interface EconomiaFase {
  venduto: number;
  fonteVenduto: FonteVenduto;
  /** Venduto delle righe del contratto collegate, anche quando sulla fase è scritto un altro importo. */
  vendutoRighe: number;
  costoPrevisto: number;
  costoConsuntivo: number;
  previsto: VociCosto;
  consuntivo: VociConsuntivo;
  fontePrevisto: FontePrevisto;
  /** Voci del preventivo collegate alla fase. */
  vociPreviste: number;
  /** Consuntivo meno previsto: sopra zero il costo ha sforato. */
  scostamento: number;
  /**
   * Voci previste senza costo (né lavoro né materiali) in una fase il cui lavoro non è previsto
   * da assegnazioni: il costo previsto è parziale (17/11/2026). Una commessa dal computo senza
   * listino aveva 5.251 € di materiali prezzati su 1,9 milioni e mostrava «Margine previsto 100%».
   */
  vociSenzaCosto: number;
  costoIncompleto: boolean;
  /** Margine % sul venduto; null senza venduto o con il costo previsto incompleto. */
  marginePrevistoPct: number | null;
  margineConsuntivoPct: number | null;
  /** Righe del contratto collegate alla fase, con o senza prezzo di vendita. */
  righe: number;
}

export interface EconomiaFasi {
  perFase: Map<string, EconomiaFase>;
  /** Righe e assegnazioni della commessa che non stanno in nessuna fase. */
  senzaFase: EconomiaFase;
  /** Somma delle fasi, senza `senzaFase`. */
  totaleFasi: EconomiaFase;
  /** Fasi senza venduto: né scritto sulla fase né dalle righe del contratto. */
  fasiSenzaVenduto: number;
}

const numero = (v: unknown) => {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};
const centesimi = (v: number) => Math.round(v * 100) / 100;

interface Somme {
  /** Venduto scritto sulla fase; null = dalle righe. */
  importo: number | null;
  vendutoRighe: number;
  righePrezzate: number;
  previsto: VociCosto;
  consuntivo: VociConsuntivo;
  righe: number;
  fonte: FontePrevisto;
  /** La fase ha almeno una ditta: il lavoro del preventivo va alle ditte. */
  haDitta: boolean;
  voci: { n: number; lavoro: number; materiali: number; senzaCosto: number };
  incompleto?: boolean;
  pianoParziale?: boolean;
  materialiDaVerificare?: boolean;
}

const vuote = (importo: number | null = null): Somme => ({
  importo,
  vendutoRighe: 0,
  righePrezzate: 0,
  previsto: { manodopera: 0, ditte: 0, materiali: 0 },
  consuntivo: { manodopera: 0, ditte: 0, materiali: 0, altri: 0 },
  righe: 0,
  fonte: { lavoro: null, materiali: null },
  haDitta: false,
  voci: { n: 0, lavoro: 0, materiali: 0, senzaCosto: 0 },
});

/** Unisce le fonti delle fasi nel totale. */
function unisci<T extends string>(a: T | "misto" | null, b: T | "misto" | null): T | "misto" | null {
  if (a === null) return b;
  if (b === null || a === b) return a;
  return "misto";
}

/** L'importo scritto sulla fase, se è un numero valido (mai sotto zero). */
const importoFase = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const x = Number(v);
  return Number.isFinite(x) && x >= 0 ? x : null;
};

function vendutoDi(s: Somme): { venduto: number; fonte: FonteVenduto } {
  if (s.importo != null) return { venduto: s.importo, fonte: "fase" };
  return { venduto: s.vendutoRighe, fonte: s.righePrezzate > 0 ? "righe" : null };
}

const VOCI = ["manodopera", "ditte", "materiali"] as const;

/** Prezzo di vendita della riga del contratto, sconto di riga compreso. */
export function vendutoRiga(r: Pick<RigaContrattoFase, "quantity" | "unit_price" | "discount_percent">): number {
  const sconto = Math.min(100, Math.max(0, numero(r.discount_percent)));
  return numero(r.quantity) * numero(r.unit_price) * (1 - sconto / 100);
}

// Gli articoli creati alla consegna senza vendita sono consuntivi. Una riga di
// preventivo ricevuta tramite DDT conserva invece il proprio costo previsto.
export function extraDaConsegna(r: Pick<RigaContrattoFase, 'ddt_riga_origine_id' | 'unit_price'>) {
  return !!r.ddt_riga_origine_id && numero(r.unit_price) === 0;
}

/** Costo previsto della riga: costo d'acquisto, altrimenti costo standard. */
export function costoPrevistoRiga(r: Pick<RigaContrattoFase, "quantity" | "purchase_price" | "standard_cost">): number {
  const unitario = numero(r.purchase_price) > 0 ? numero(r.purchase_price) : numero(r.standard_cost);
  return numero(r.quantity) * unitario;
}

/**
 * Costo sostenuto per ogni riga del contratto: le righe degli ordini
 * d'acquisto emessi, più gli scarichi di magazzino (meno i resi, mai sotto
 * zero) delle righe che nessun acquisto copre, come in v_ordine_marginalita.
 */
/**
 * La merce di un ordine della commessa che passa dal magazzino è già pagata con l'ordine: il suo
 * prelievo non si ripete. È la regola del margine nel database (20281019360000 e 20300125090000): per
 * ogni articolo di magazzino si toglie dai prelievi netti quanto è entrato con un carico della
 * commessa, al costo medio dei prelievi. Un carico iniziale non è mai un ricavo.
 * Le righe coperte da un ordine restano come sono: il costo è nell'ordine, qui contano solo i resi. Ma
 * la merce che è uscita su quelle righe È quella dell'ordine, e non copre anche un altro prelievo: 30 mq
 * ordinati e posati sulla loro riga più 10 presi dalla scorta fanno 40 mq da pagare (20300125090200).
 */
function senzaMerceGiaOrdinata(movimenti: ReadonlyArray<MovimentoMagazzino>, coperte: ReadonlySet<string>): MovimentoMagazzino[] {
  // Il database lo dice sempre (false = arrivo, true = rientro dal cantiere).
  const iniziale = (m: MovimentoMagazzino) => m.movement_type === "carico" && m.rientro_commessa === false;
  const coperta = (m: MovimentoMagazzino) => !!m.order_item_id && coperte.has(m.order_item_id);
  // Passaggio di una quota da una riga all'altra: non è merce che rientra.
  const divisione = (m: MovimentoMagazzino) => (m.notes ?? "").startsWith("Divisione tra le fasi:");
  const perArticolo = new Map<string, { netto: number; daOrdine: number }>();
  for (const m of movimenti) {
    const chiave = m.stock_item_id ?? "";
    const g = perArticolo.get(chiave) ?? { netto: 0, daOrdine: 0 };
    const q = numero(m.quantity);
    if (coperta(m)) {
      if (m.movement_type === "scarico") g.daOrdine -= q;
      else if (iniziale(m) || m.movement_type === "carico" && divisione(m)) g.daOrdine += q;
    } else if (m.movement_type === "scarico") g.netto += q;
    else if (iniziale(m)) g.daOrdine += m.order_item_id ? 0 : q;
    else if (m.movement_type === "carico") g.netto -= q;
    perArticolo.set(chiave, g);
  }
  return movimenti.flatMap((m) => {
    if (iniziale(m)) return [];
    if (coperta(m)) return [m];
    const { netto, daOrdine } = perArticolo.get(m.stock_item_id ?? "") ?? { netto: 0, daOrdine: 0 };
    if (netto <= 0 || daOrdine <= 0) return [m];
    return [{ ...m, unit_cost: numero(m.unit_cost) * (1 - Math.min(daOrdine, netto) / netto) }];
  });
}

export function costoConsuntivoRighe(
  acquisti: ReadonlyArray<RigaAcquisto>,
  movimenti: ReadonlyArray<MovimentoMagazzino>,
): Map<string, number> {
  return valorizzaRighe(acquisti, movimenti).costo;
}

export function valorizzaRighe(acquisti: ReadonlyArray<RigaAcquisto>, registrati: ReadonlyArray<MovimentoMagazzino>) {
  let resiAcquisti = 0;
  const resiPerArticolo = new Map<string, number>();
  const costo = new Map<string, number>();
  const coperte = new Set<string>();
  const quantitaOda = new Map<string, number>();
  for (const a of acquisti) {
    if (!a.order_item_id) continue;
    coperte.add(a.order_item_id);
    costo.set(a.order_item_id, (costo.get(a.order_item_id) ?? 0) + numero(a.line_total));
    quantitaOda.set(a.order_item_id, (quantitaOda.get(a.order_item_id) ?? 0) + numero(a.quantity));
  }
  const movimenti = senzaMerceGiaOrdinata(registrati, coperte);
  // Le divisioni tra fasi neutralizzano lo scarico duplicato, non sono veri resi.
  const dettaglio = new Map<string, MovimentoMagazzino[]>();
  for (const m of movimenti) {
    if (!m.order_item_id || !coperte.has(m.order_item_id)) continue;
    if (m.movement_type !== "scarico" && !(m.movement_type === "carico" && m.rientro_commessa)) continue;
    const lista = dettaglio.get(m.order_item_id) ?? [];
    lista.push(m);
    dettaglio.set(m.order_item_id, lista);
  }
  const resiDaVerificare: string[] = [];
  for (const [id, lista] of dettaglio) {
    const valore = costo.get(id) ?? 0;
    const { importo, daVerificare } = resoAcquisto(lista, valore, quantitaOda.get(id) ?? 0);
    if (daVerificare) resiDaVerificare.push(id);
    if (importo === 0) continue;
    resiAcquisti += importo;
    resiPerArticolo.set(id, importo);
    costo.set(id, valore - importo);
  }
  const magazzino = new Map<string, number>();
  for (const m of movimenti) {
    if (!m.order_item_id || coperte.has(m.order_item_id)) continue;
    const valore = numero(m.quantity) * numero(m.unit_cost);
    const delta = m.movement_type === "scarico" ? valore : m.movement_type === "carico" ? -valore : 0;
    magazzino.set(m.order_item_id, (magazzino.get(m.order_item_id) ?? 0) + delta);
  }
  for (const [id, valore] of magazzino) costo.set(id, (costo.get(id) ?? 0) + Math.max(0, valore));
  return { costo, resiPerArticolo, resiDaVerificare, resiAcquisti: centesimi(resiAcquisti) };
}

function chiudi(s: Somme, { venduto: lordo, fonte }: { venduto: number; fonte: FonteVenduto }): EconomiaFase {
  const previsto = { manodopera: centesimi(s.previsto.manodopera), ditte: centesimi(s.previsto.ditte), materiali: centesimi(s.previsto.materiali) };
  const consuntivo = { manodopera: centesimi(s.consuntivo.manodopera), ditte: centesimi(s.consuntivo.ditte), materiali: centesimi(s.consuntivo.materiali), altri: centesimi(s.consuntivo.altri) };
  const costoPrevisto = centesimi(s.previsto.manodopera + s.previsto.ditte + s.previsto.materiali);
  const costoConsuntivo = centesimi(s.consuntivo.manodopera + s.consuntivo.ditte + s.consuntivo.materiali + s.consuntivo.altri);
  const venduto = centesimi(lordo);
  const margine = (costo: number) => (venduto > 0 ? Math.round(((venduto - costo) / venduto) * 1000) / 10 : null);
  return {
    venduto,
    fonteVenduto: fonte,
    vendutoRighe: centesimi(s.vendutoRighe),
    costoPrevisto,
    costoConsuntivo,
    previsto,
    consuntivo,
    fontePrevisto: { ...s.fonte },
    vociPreviste: s.voci.n,
    vociSenzaCosto: s.voci.senzaCosto,
    costoIncompleto: !!s.incompleto,
    scostamento: centesimi(costoConsuntivo - costoPrevisto),
    marginePrevistoPct: s.incompleto ? null : margine(costoPrevisto),
    margineConsuntivoPct: margine(costoConsuntivo),
    righe: s.righe,
  };
}

export function economiaFasi(input: {
  fasi: ReadonlyArray<{ id: string; importo_venduto?: number | null }>;
  righe: ReadonlyArray<RigaContrattoFase>;
  assegnazioni: ReadonlyArray<AssegnazioneFase>;
  acquisti?: ReadonlyArray<RigaAcquisto>;
  /** Soli costi registrati su ODA privi di articoli di contratto, esclusi gli impegni residui. */
  registrazioniOda?: ReadonlyArray<{ phase_id: string | null; importo: number }>;
  movimenti?: ReadonlyArray<MovimentoMagazzino>;
  /**
   * Quanto di ogni riga il cantiere ha posato su ogni fase (rapportini
   * approvati, consumiMateriali). Lo stesso articolo si usa su più fasi: il
   * suo costo sostenuto va a ognuna per la parte posata lì. Quello che non è
   * ancora posato né rientrato in magazzino resta alla fase della riga.
   */
  posaPerFase?: ReadonlyMap<string, ReadonlyMap<string | null, number>>;
  /** Voci del preventivo da cui sono nate le fasi: il previsto dove le assegnazioni non ne hanno. */
  vociPreviste?: ReadonlyArray<VocePrevistaFase>;
  pianiManodopera?: ReadonlyMap<string, TotalePrevistoSalvato & { orePerPersona: ReadonlyMap<string, number> }>;
  ambitiPianificati?: ReadonlySet<string>;
  /** Fatture e spese della commessa già ripartite sulle fasi (costiDirettiFasi); senza, restano fuori dal conto. */
  costiDiretti?: ReadonlyArray<{ phase_id: string | null; voce: "ditte" | "altri"; importo: number }>;
}): EconomiaFasi {
  const somme = new Map<string, Somme>();
  for (const f of input.fasi) somme.set(f.id, vuote(importoFase(f.importo_venduto)));
  const fuori = vuote();
  const di = (faseId: string | null) => (faseId && somme.get(faseId)) || fuori;

  for (const c of input.registrazioniOda ?? []) di(c.phase_id).consuntivo.materiali += numero(c.importo);

  const consuntivoRighe = costoConsuntivoRighe(input.acquisti ?? [], input.movimenti ?? []);
  const movimenti = senzaMerceGiaOrdinata(input.movimenti ?? [],
    new Set((input.acquisti ?? []).flatMap((a) => a.order_item_id ? [a.order_item_id] : [])));
  // Quanto di ogni riga è stato comprato (ordini emessi) o preso dal magazzino, e quanto è rientrato:
  // la stessa base di costoConsuntivoRighe e di v_ordine_marginalita, non la quantità scritta sulla riga.
  const rientrati = new Map<string, number>();
  const scaricati = new Map<string, number>();
  for (const m of movimenti) {
    if (!m.order_item_id) continue;
    const divisione = (m.notes ?? "").startsWith("Divisione tra le fasi:");
    if (m.movement_type === "scarico") scaricati.set(m.order_item_id, (scaricati.get(m.order_item_id) ?? 0) + numero(m.quantity));
    else if (m.movement_type === "carico" && m.rientro_commessa) {
      if (divisione) scaricati.set(m.order_item_id, (scaricati.get(m.order_item_id) ?? 0) - numero(m.quantity));
      else rientrati.set(m.order_item_id, (rientrati.get(m.order_item_id) ?? 0) + numero(m.quantity));
    }
  }
  const ordinati = new Map<string, number>();
  for (const a of input.acquisti ?? []) {
    if (a.order_item_id) ordinati.set(a.order_item_id, (ordinati.get(a.order_item_id) ?? 0) + numero(a.quantity));
  }
  // Materiale usato in cantiere che nessuna riga di contratto prevedeva: scritto a mano sul
  // rapportino e poi scaricato dal magazzino. Il costo c'è — alla commessa arrivava già — ma non
  // appartiene a nessuna riga, e per riga è attribuito tutto il resto. Senza questo giro restava
  // sulla commessa e su NESSUNA lavorazione, nemmeno «senza fase»: il totale e la somma delle fasi
  // non tornavano, e niente lo diceva (09/12/2026). La fase è quella che l'operaio ha dichiarato.
  const liberi = new Map<string, number>();
  for (const m of movimenti) {
    if (m.order_item_id) continue;
    const valore = numero(m.quantity) * numero(m.unit_cost);
    const delta = m.movement_type === "scarico" ? valore : m.movement_type === "carico" ? -valore : 0;
    if (delta === 0) continue;
    const chiave = m.phase_id ?? "";
    liberi.set(chiave, (liberi.get(chiave) ?? 0) + delta);
  }
  // Mai sotto zero, come per le righe: un rientro più grande dell'uscita non diventa un ricavo.
  for (const [chiave, valore] of liberi) di(chiave || null).consuntivo.materiali += Math.max(0, valore);

  for (const r of input.righe) {
    const s = di(r.phase_id);
    const prezzo = vendutoRiga(r);
    s.vendutoRighe += prezzo;
    if (prezzo > 0) s.righePrezzate += 1;
    const extra = extraDaConsegna(r);
    const costoArticolo = extra ? 0 : costoPrevistoRiga(r);
    // Una voce venduta può rappresentare solo lavoro. Le righe di solo
    // consumo, invece, richiedono un costo oppure la copertura del computo.
    if (!extra && prezzo === 0 && numero(r.quantity) > 0 && costoArticolo <= 0) s.materialiDaVerificare = true;
    s.previsto.materiali += costoArticolo;
    s.righe += 1;
    const costo = consuntivoRighe.get(r.id) ?? 0;
    const posa = input.posaPerFase?.get(r.id);
    const posati = posa ? [...posa.values()].reduce((n, q) => n + q, 0) : 0;
    if (!posa || posati <= 0 || costo === 0) {
      s.consuntivo.materiali += costo;
      continue;
    }
    // Il costo vale per quanto è ancora fuori dal magazzino: si divide tra le fasi in proporzione
    // al posato; la parte non ancora posata resta alla fase della riga.
    const comprati = Math.max(ordinati.get(r.id) ?? 0, scaricati.get(r.id) ?? 0) || numero(r.quantity);
    const fuori = Math.max(posati, comprati - (rientrati.get(r.id) ?? 0));
    let assegnato = 0;
    for (const [fase, q] of posa) {
      const parte = (costo * q) / fuori;
      // Posato senza fase, o su una fase che non c'è più: resta alla fase della riga.
      di(fase && somme.has(fase) ? fase : r.phase_id).consuntivo.materiali += parte;
      assegnato += parte;
    }
    s.consuntivo.materiali += costo - assegnato;
  }
  for (const a of input.assegnazioni) {
    const s = di(a.phase_id);
    const voce = a.source === "team" ? "ditte" : "manodopera";
    // Le ditte sono scritte con l'IVA della fattura (come in v_ordine_marginalita): senza IVA contro il venduto.
    // In reverse charge (IVA 0, il subappalto edile) l'importo è già l'imponibile.
    const iva = a.source === "team" ? 1 + (a.vat_rate == null || !Number.isFinite(Number(a.vat_rate)) ? 0 : Number(a.vat_rate)) / 100 : 1;
    const orePianificate = a.source === "employee" && a.phase_id && a.employee_id
      ? input.pianiManodopera?.get(a.phase_id)?.orePerPersona.get(a.employee_id) : undefined;
    const oreStoriche = numero(a.planned_hours);
    // Il piano di dettaglio assorbe le ore della stessa persona. Di una
    // vecchia stima senza ore non esiste una parte residua stimabile.
    const quotaResidua = orePianificate === undefined ? 1
      : oreStoriche > 0 ? Math.max(0, oreStoriche - orePianificate) / oreStoriche : 0;
    s.previsto[voce] += numero(a.cost_preventivo) / iva * quotaResidua;
    s.consuntivo[voce] += numero(a.cost_consuntivo) / iva;
    if (a.source === "team") s.haDitta = true;
  }
  for (const [fase, piano] of input.pianiManodopera ?? []) {
    const s = somme.get(fase);
    if (!s) continue;
    s.pianoParziale = piano.incompleto;
  }
  for (const c of input.costiDiretti ?? []) di(c.phase_id).consuntivo[c.voce] += numero(c.importo);
  for (const v of input.vociPreviste ?? []) {
    const s = somme.get(v.phase_id);
    if (!s) continue;
    const q = Math.max(0, numero(v.quantita));
    s.voci.n += 1;
    const coperta = input.ambitiPianificati?.has(`fase:${v.phase_id}`)
      || (v.subphase_id && input.ambitiPianificati?.has(`sottofase:${v.subphase_id}`))
      || (v.id && input.ambitiPianificati?.has(`voce:${v.id}`));
    if (!coperta) s.voci.lavoro += q * Math.max(0, numero(v.costo_manodopera));
    s.voci.materiali += q * Math.max(0, numero(v.costo_materiali));
    if (!coperta && !(numero(v.costo_manodopera) > 0) && !(numero(v.costo_materiali) > 0)) s.voci.senzaCosto += 1;
  }
  for (const [fase, s] of [...somme, ["", fuori] as const]) {
    // Il lavoro non scritto nelle assegnazioni e voci senza costo: il previsto è parziale.
    s.incompleto = !!s.pianoParziale ||
      (!!s.materialiDaVerificare && (s.previsto.materiali > 0 || s.voci.materiali <= 0)) || (s.voci.senzaCosto > 0 && !(s.previsto.manodopera + s.previsto.ditte > 0));
    if (s.previsto.manodopera + s.previsto.ditte > 0) s.fonte.lavoro = "assegnazioni";
    else if (s.voci.lavoro > 0) {
      // Senza IVA, come sul preventivo: non si divide come i costi scritti sulle ditte.
      s.previsto[s.haDitta ? "ditte" : "manodopera"] += s.voci.lavoro;
      s.fonte.lavoro = "preventivo";
    }
    const piano = input.pianiManodopera?.get(fase);
    if (piano && piano.ore > 0) {
      s.previsto.manodopera += piano.costo;
      s.fonte.lavoro = unisci(s.fonte.lavoro, "assegnazioni");
    }
    if (s.previsto.materiali > 0) s.fonte.materiali = "righe";
    else if (s.voci.materiali > 0) {
      s.previsto.materiali += s.voci.materiali;
      s.fonte.materiali = "preventivo";
    }
  }

  const perFase = new Map<string, EconomiaFase>();
  const totale = vuote();
  let vendutoTotale = 0;
  const fonti = new Set<FonteVenduto>();
  let fasiSenzaVenduto = 0;
  for (const [id, s] of somme) {
    const v = vendutoDi(s);
    perFase.set(id, chiudi(s, v));
    vendutoTotale += v.venduto;
    fonti.add(v.fonte);
    if (v.fonte === null) fasiSenzaVenduto += 1;
    totale.vendutoRighe += s.vendutoRighe;
    totale.righePrezzate += s.righePrezzate;
    totale.righe += s.righe;
    totale.voci.n += s.voci.n;
    totale.voci.senzaCosto += s.voci.senzaCosto;
    if (s.incompleto && vendutoDi(s).venduto > 0) totale.incompleto = true;
    totale.fonte = { lavoro: unisci(totale.fonte.lavoro, s.fonte.lavoro), materiali: unisci(totale.fonte.materiali, s.fonte.materiali) };
    for (const voce of VOCI) {
      totale.previsto[voce] += s.previsto[voce];
      totale.consuntivo[voce] += s.consuntivo[voce];
    }
    totale.consuntivo.altri += s.consuntivo.altri;
  }
  const fonteTotale: FonteVenduto = fonti.has("fase") ? "fase" : fonti.has("righe") ? "righe" : null;
  return {
    perFase,
    senzaFase: chiudi(fuori, vendutoDi(fuori)),
    totaleFasi: chiudi(totale, { venduto: vendutoTotale, fonte: fonteTotale }),
    fasiSenzaVenduto,
  };
}

/**
 * Il margine da mostrare per una fase. Finché la spesa sta nel previsto è quello del preventivo; quando lo supera,
 * quel numero non è più vero: si mostra quello di oggi e il previsto resta accanto.
 */
export function margineDaMostrare(e: Pick<EconomiaFase, "costoPrevisto" | "costoConsuntivo" | "marginePrevistoPct" | "margineConsuntivoPct"> | undefined) {
  const sforato = !!e && e.costoPrevisto > 0 && e.costoConsuntivo > e.costoPrevisto;
  return sforato && e.margineConsuntivoPct != null
    ? { oggi: true, pct: e.margineConsuntivoPct, previsto: e.marginePrevistoPct }
    : { oggi: false, pct: e?.marginePrevistoPct ?? null, previsto: null };
}
