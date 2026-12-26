import { datePagamentiSubappalti } from "./cashFlowQuadro";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { ripartisciCostiDiretti, type CostoDiretto } from "./costiDirettiFasi";
import { costiPerDestinazione } from "./quoteCostoCommessa";
/**
 * Dossier economico della commessa: tutto quello che serve per stamparne
 * l'economia (Economia → «Scarica conto economico» e il Riepilogo commessa),
 * con gli STESSI calcoli delle schermate, così i numeri sono uguali ovunque:
 * - conto per macro-voci: contoEconomicoCommessa, sul consuntivo di
 *   v_ordine_marginalita e sul previsto delle lavorazioni;
 * - fasi: economiaFasi (venduto, previsto, consuntivo), come Lavorazioni.
 *   Senza la posa per fase dei rapportini: un articolo usato su più fasi
 *   resta tutto sulla fase della sua riga;
 * - incassi e pagamenti: commessa_quadro_pagamenti, come Incassi e pagamenti.
 * Una lettura sola, al click: nessun peso sulla pagina.
 */
import { calculateStoredCommissionNet } from "@/lib/commissions";
import { canonicalOrderEconomics, ORDER_ECONOMICS_COLUMNS } from "@/lib/orders/economics";
import { economiaFasi, type AssegnazioneFase, type EconomiaFase, type RigaContrattoFase } from "@/lib/orders/economiaFasi";
import { contoEconomicoCommessa, type ConsuntivoCommessa, type ContoEconomico } from "@/lib/orders/contoEconomicoCommessa";
import type { RitenutaCommessa } from "@/lib/orders/ritenutaCommessa";
import { normalizzaQuadro, totaliQuadro, type QuadroPagamenti, type TotaliQuadro } from "@/lib/orders/quadroPagamenti";
import { mesiApertura } from "@/lib/controlloGestione/tempoCommessa";
import { leggiSalIncluso, scartoDiretti, CAMPI_COSTO_DIRETTO, direttiPerVoce, quotaCostoDiretto, type CostoRiga } from "@/hooks/useCostiDirettiPerTipo";
import { mappaContoVoce, type MappaContoVoce } from "@/lib/orders/vociCantierePerConto";
import { tabellaMancante } from "@/hooks/useVociCantiereAzienda";

const STATI_EMESSI = ["inviato", "confermato", "parziale", "ricevuto"];

export interface FaseDossier {
  id: string;
  nome: string;
  stato: string;
  percentuale: number;
  inizio: string | null;
  fine: string | null;
  economia: EconomiaFase;
}

/** Letture secondarie che possono mancare senza fermare il documento: lì si dichiarano. */
export type ParteNonDisponibile = "manodopera" | "provvigioni" | "datePagamenti";

export interface DossierEconomico {
  /** Parti non lette per un errore: non sono zero e non sono «nessun movimento». */
  nonDisponibili: ParteNonDisponibile[];
  ordine: { codice: string | null; descrizione: string | null; avanzamento: number | null; inizio: string | null; fine: string | null };
  conto: ContoEconomico;
  margineDiretto: { importo: number; pct: number };
  fasi: FaseDossier[];
  senzaFase: EconomiaFase;
  quadro: QuadroPagamenti | null;
  totaliQuadro: TotaliQuadro | null;
  /** La trattenuta della banca sui bonifici parlanti, com'è nella pagina: il saldo di cassa la toglie. */
  ritenutaBanca?: RitenutaCommessa | null;
  dateSub?: ReturnType<typeof datePagamentiSubappalti>;
  /**
   * Soldi usciti che non hanno una fattura e non stanno nel quadro pagamenti:
   * la manodopera interna e le provvigioni, alla data in cui sono state pagate.
   * Servono al cash flow del documento, che senza di loro contava meno uscite
   * della schermata «Chi finanzia il cantiere» per lo stesso mese.
   */
  cassaSenzaFattura: Array<{ data: string; importo: number; voce: "manodopera" | "provvigione" }>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function righe<T>(q: PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw error;
  return data ?? [];
}

export async function caricaDossierEconomico(db: Db, orderId: string, opzioni: {
  quadroAttuale?: QuadroPagamenti | null;
  ritenutaBanca?: RitenutaCommessa | null;
  consuntivoAttuale?: ReturnType<typeof canonicalOrderEconomics>;
  /** Gli acquisti divisi per voce (acquistiPerVoce); senza, restano tutti in Materiali. */
  acquistiPerVoce?: ConsuntivoCommessa["acquistiPerVoce"];
  strutturaMensile?: number | null; conUscite?: boolean; mappaVoci?: MappaContoVoce | null } = {}): Promise<DossierEconomico> {
  const conUscite = opzioni.conUscite !== false;
  const nonDisponibili: ParteNonDisponibile[] = [];
  const manca = (parte: ParteNonDisponibile) => (e: unknown): Record<string, unknown>[] => {
    console.error("[dossier economico] non letto:", parte, e);
    nonDisponibili.push(parte);
    return [];
  };
  const campiCosto = CAMPI_COSTO_DIRETTO + ", order_work_phase_id";
  const [ordine, marg, persone, ditte, fasi, materiali, voci, acquisti, movimenti, costiDiretti, costiRipartiti, quadroRaw, personePagate, commercialiPagati] = await Promise.all([
    db.from("orders").select("company_id, order_code, description, percentuale_avanzamento, work_start_date, work_end_date").eq("id", orderId).maybeSingle(),
    opzioni.consuntivoAttuale ? { data: null, error: null } : db.from("v_ordine_marginalita").select(ORDER_ECONOMICS_COLUMNS).eq("id", orderId).maybeSingle(),
    righe<Record<string, unknown>>(db.rpc("commessa_costo_personale_per_fase", {p_order_id: orderId})),
    righe<Record<string, unknown>>(db.from("order_external_teams").select("phase_id, total_cost, cost_preventivo, vat_rate").eq("order_id", orderId)),
    righe<Record<string, unknown>>(db.from("order_work_phases").select("id, name, position, status, percentuale, start_date, end_date, importo_venduto").eq("order_id", orderId).order("position")),
    righe<Record<string, unknown>>(db.from("order_items").select("id, phase_id, quantity, unit_price, discount_percent, purchase_price, standard_cost, ddt_riga_origine_id").filter("natura_riga", "eq", "materiale").eq("order_id", orderId)),
    righe<Record<string, unknown>>(db.from("order_work_phase_voci").select("phase_id, quantita, costo_manodopera, costo_materiali").eq("order_id", orderId)),
    allPaymentRows<Record<string, unknown>>((da, a) => db.from("purchase_order_items").select("order_item_id, quantity, line_total, purchase_orders!inner(status, order_id)")
      .eq("purchase_orders.order_id", orderId).in("purchase_orders.status", STATI_EMESSI).not("order_item_id", "is", null).order("id").range(da, a)),
    allPaymentRows<Record<string, unknown>>((da, a) => db.from("warehouse_movements").select("order_item_id, phase_id, movement_type, quantity, unit_cost, rientro_commessa, notes, stock_item_id, lot_number, costo_provvisorio")
      .eq("order_id", orderId).in("movement_type", ["carico", "scarico"]).order("id").range(da, a)),
    allPaymentRows<CostoRiga & { order_work_phase_id?: string | null }>((da,a) => db.from("company_costs").select(campiCosto).eq("order_id", orderId).filter("annullato_il","is","null").order("id").range(da,a)),
    allPaymentRows<CostoRiga & { order_work_phase_id?: string | null }>((da,a) => db.from("company_costs").select(campiCosto).contains("allocations", JSON.stringify([{ order_id: orderId }])).filter("annullato_il","is","null").order("id").range(da,a)),
    conUscite && !opzioni.quadroAttuale ? db.rpc("commessa_quadro_pagamenti", { p_order_id: orderId }) : Promise.resolve({ data: null, error: null }),
    righe<Record<string, unknown>>(db.from("order_employees").select("total_cost, is_paid, paid_date").eq("order_id", orderId)).catch(manca("manodopera")),
    righe<Record<string, unknown>>(db.from("order_salespeople").select("commission_amount, deduction_amount, is_paid, paid_date").eq("order_id", orderId)).catch(manca("provvigioni")),
  ]);
  if (ordine.error) throw ordine.error;
  if (marg.error) throw marg.error;
  const o = (ordine.data ?? {}) as Record<string, unknown>;
  const actual = opzioni.consuntivoAttuale ?? canonicalOrderEconomics(marg.data ?? null);

  const assegnazioni: AssegnazioneFase[] = [
    ...persone.map((e) => ({ phase_id: (e.phase_id as string) ?? null, source: "employee" as const, cost_preventivo: n(e.cost_preventivo), cost_consuntivo: n(e.total_cost) })),
    ...ditte.map((t) => ({ phase_id: (t.phase_id as string) ?? null, source: "team" as const, cost_preventivo: n(t.cost_preventivo), cost_consuntivo: n(t.total_cost), vat_rate: t.vat_rate == null ? null : n(t.vat_rate) })),
  ];
  const visti = new Map([...costiDiretti, ...costiRipartiti].map((c) => [c.id as string, c]));
  const economia = economiaFasi({
    // La quota della fattura già coperta da una squadra o da un ordine vale zero.
    costiDiretti: ripartisciCostiDiretti({
      fasi: fasi.map(f => ({ id: String(f.id), name: String(f.name) })),
      costi: [...visti.values()].map<CostoDiretto>(c => ({
        id: c.id, phase_id: c.order_work_phase_id ?? null,
        importo: quotaCostoDiretto(c, orderId), subappaltatore_id: null,
        tipo_fornitore: c.suppliers?.tipo ?? null,
      })),
    }),
    fasi: fasi.map((f) => ({ id: f.id as string, importo_venduto: f.importo_venduto == null ? null : n(f.importo_venduto) })),
    righe: materiali.map((r) => ({
      id: r.id as string, phase_id: (r.phase_id as string) ?? null, quantity: n(r.quantity),
      unit_price: r.unit_price == null ? null : n(r.unit_price), discount_percent: r.discount_percent == null ? null : n(r.discount_percent),
      ddt_riga_origine_id: (r.ddt_riga_origine_id as string) ?? null,
      purchase_price: r.purchase_price == null ? null : n(r.purchase_price), standard_cost: r.standard_cost == null ? null : n(r.standard_cost),
    })) as RigaContrattoFase[],
    assegnazioni,
    acquisti: acquisti.map((a) => ({ order_item_id: (a.order_item_id as string) ?? null, quantity: n(a.quantity), line_total: a.line_total == null ? null : n(a.line_total) })),
    movimenti: movimenti.map((m) => ({ order_item_id: (m.order_item_id as string) ?? null, phase_id: (m.phase_id as string) ?? null, movement_type: String(m.movement_type), quantity: n(m.quantity),
      stock_item_id: m.stock_item_id as string | null, lot_number: m.lot_number as string | null, costo_provvisorio: m.costo_provvisorio as boolean | null,
      unit_cost: m.unit_cost == null ? null : n(m.unit_cost), rientro_commessa: (m.rientro_commessa as boolean) ?? null, notes: (m.notes as string) ?? null })),
    vociPreviste: voci.map((v) => ({ phase_id: v.phase_id as string, quantita: n(v.quantita), costo_manodopera: n(v.costo_manodopera), costo_materiali: n(v.costo_materiali) })),
  });

  // Costi diretti per tipo di fornitore, con la regola della vista del margine.
  const direttiPerTipo: Record<string, number> = {};
  for (const c of visti.values()) {
    const q = quotaCostoDiretto(c as Parameters<typeof quotaCostoDiretto>[0], orderId);
    if (q === 0) continue;
    const tipo = (c.suppliers as { tipo?: string | null } | null)?.tipo ?? "nessuno";
    direttiPerTipo[tipo] = (direttiPerTipo[tipo] ?? 0) + q;
  }

  // La voce dei costi diretti dal loro conto, con le scelte dell'azienda della commessa. Senza la
  // tabella (migrazione non ancora applicata) o senza permesso di leggerla: la mappa di serie.
  let mappaVoci = opzioni.mappaVoci;
  if (mappaVoci === undefined && o.company_id) {
    const { data: scelte, error } = await Promise.resolve(db.from("conti_costo_voce_cantiere").select("conto, voce").eq("company_id", o.company_id))
      .catch((e: unknown): { data: unknown[] | null; error: unknown } => ({ data: null, error: e }));
    if (error && !tabellaMancante(error)) throw error;
    mappaVoci = mappaContoVoce((scelte ?? []) as Array<{ conto: string | null; voce: string | null }>);
  }
  const perVoce = direttiPerVoce(await costiPerDestinazione(db, [...visti.values()] as unknown as CostoRiga[], orderId), orderId, mappaVoci);

  const oggi = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
  const inizio = (o.work_start_date as string) ?? null;
  const fine = (o.work_end_date as string) ?? null;
  const avanzamento = o.percentuale_avanzamento == null ? null : n(o.percentuale_avanzamento);
  const mensile = opzioni.strutturaMensile ?? null;
  const conto = contoEconomicoCommessa({
    ricavi: actual.revenue,
    avanzamentoPct: avanzamento,
    consuntivo: {
      acquisti: actual.purchases, acquistiPerVoce: opzioni.acquistiPerVoce, magazzino: actual.warehouseMaterials, manodopera: actual.labor,
      persone: persone.reduce((s, e) => s + n(e.total_cost), 0),
      provvigioni: actual.commissions, rimborsi: actual.mileageReimbursements, errori: actual.errors,
      salIncluso: await leggiSalIncluso(orderId, scartoDiretti(actual.directCosts, perVoce)),
      diretti: actual.directCosts, direttiPerTipo, direttiPerVoce: perVoce,
    },
    previsto: economia.senzaFase.costoIncompleto || [...economia.perFase.values()].some(f => f.costoIncompleto || f.costoPrevisto <= 0)
      || economia.totaleFasi.costoPrevisto + economia.senzaFase.costoPrevisto <= 0 ? null : {
      provvigioni: actual.commissions,
      materiali: economia.totaleFasi.previsto.materiali + economia.senzaFase.previsto.materiali,
      manodopera: economia.totaleFasi.previsto.manodopera + economia.senzaFase.previsto.manodopera,
      ditte: economia.totaleFasi.previsto.ditte + economia.senzaFase.previsto.ditte,
    },
    struttura: {
      mensile,
      mesiPrevisti: inizio && fine ? mesiApertura(inizio, fine, fine) : null,
      mesiMaturati: inizio ? mesiApertura(inizio, avanzamento != null && avanzamento >= 100 ? fine : null, oggi) : null,
    },
  });

  const quadro = !conUscite ? null : opzioni.quadroAttuale ?? (quadroRaw?.error ? null : normalizzaQuadro(quadroRaw?.data));
  let dateSub: DossierEconomico["dateSub"];
  if (quadro && o.company_id && quadro.uscite.some(u => u.origine_tipo === "subappalto" && u.pagato > 0)) {
    try {
      const movimenti = await allPaymentRows<{cost_id:string|null;entry_date:string;amount:number}>((da, a) =>
        db.from("prima_nota_entries").select("cost_id,entry_date,amount").eq("company_id",o.company_id)
          .eq("order_id",orderId).eq("direction","uscita").not("cost_id","is",null).order("id").range(da,a));
      const ids = [...new Set(movimenti.flatMap(m => m.cost_id ? [m.cost_id] : []))];
      const fatture: {company_cost_id:string|null;contratto_subappalto_id:string|null}[] = [];
      for (let i=0;i<ids.length;i+=50) {
        fatture.push(...await allPaymentRows<(typeof fatture)[number]>((da,a) =>
          db.from("fatture_ricevute").select("company_cost_id,contratto_subappalto_id").eq("company_id",o.company_id)
            .in("company_cost_id",ids.slice(i,i+50)).order("id").range(da,a)));
      }
      dateSub = datePagamentiSubappalti(quadro.uscite, fatture, movimenti);
    } catch (e) {
      manca("datePagamenti")(e);
    }
  }
  return {
    nonDisponibili,
    dateSub,
    ordine: { codice: (o.order_code as string) ?? null, descrizione: (o.description as string) ?? null, avanzamento, inizio, fine },
    conto,
    margineDiretto: { importo: actual.margin, pct: actual.marginPct },
    fasi: fasi.map((f) => ({
      id: f.id as string, nome: (f.name as string) ?? "Fase", stato: (f.status as string) ?? "da_iniziare",
      percentuale: n(f.percentuale), inizio: (f.start_date as string) ?? null, fine: (f.end_date as string) ?? null,
      economia: economia.perFase.get(f.id as string)!,
    })).filter((f) => !!f.economia),
    senzaFase: economia.senzaFase,
    quadro,
    totaliQuadro: quadro ? totaliQuadro(quadro) : null,
    ritenutaBanca: opzioni.ritenutaBanca ?? null,
    cassaSenzaFattura: [
      ...personePagate
        .filter((r) => r.is_paid === true && typeof r.paid_date === "string" && n(r.total_cost) > 0)
        .map((r) => ({ data: r.paid_date as string, importo: n(r.total_cost), voce: "manodopera" as const })),
      ...commercialiPagati
        .filter((r) => r.is_paid === true && typeof r.paid_date === "string")
        .map((r) => ({
          data: r.paid_date as string,
          importo: calculateStoredCommissionNet(r.commission_amount as number | null, r.deduction_amount as number | null),
          voce: "provvigione" as const,
        }))
        .filter((r) => r.importo > 0),
    ],
  };
}
