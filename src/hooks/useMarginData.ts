// ============================================================================
// useMarginData — analisi margini commesse (MarginTab, PuntoDiPareggio)
// ============================================================================
// FONTE UNICA: v_ordine_marginalita — la stessa vista di scheda commessa e
// Controllo di Gestione. Prima questo hook rifaceva i conti per conto suo
// scorporando l'IVA da purchase_price/total_cost (che per convenzione sono
// GIÀ imponibili in tutta l'app): terzo margine diverso sulle stesse commesse.
// Ora un margine solo, ovunque.
// ============================================================================
import { partiPerCategoria } from "@/lib/costi/partiPerCategoria";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { loadArchivedOrderIds } from "@/lib/orders/archivedOrderScope";
import { readAllOrderRows } from "@/lib/orders/listScope";
import { leggiEconomiaCommesse } from "@/lib/economiaCommesse";
import { dataVendita, fatturatoMedioMensile } from "@/lib/dataVendita";
import { useAuth } from "@/contexts/AuthContext";
import { recurrenceMultiplier } from "@/lib/forecastTypes";
import { queryKeys } from "@/lib/queryKeys";
import { costoMensileVero } from "@/lib/costoPersonale";
import { quotaNonRipartita } from "@/lib/controlloGestione/strutturaCommessa";
import { useParametriCostoPersonale } from "@/hooks/useParametriCostoPersonale";
import { percentuale, rapporto } from "@/lib/kpi/definizioniComuni";
import { costiFissiPareggio, manodoperaInternaMensile, servonoDateVendita, type FixedCostBreakdown } from "@/lib/kpi/costiFissiPareggio";

export type { FixedCostBreakdown };

/**
 * Se il punto di pareggio si può calcolare (18/12/2026).
 * - `calcolabile`: margine positivo e costi fissi noti.
 * - `margine_non_positivo`: le commesse valutabili perdono (o sono a zero): dividere i
 *   costi fissi per un margine ≤ 0 non dà un pareggio. Prima usciva «0 €», e il
 *   riquadro diventava verde («sopra il break-even») proprio per chi perde su ogni commessa.
 * - `dati_mancanti`: nessuna commessa con ricavo e costi, o nessun costo fisso.
 */
export type StatoPareggio = "calcolabile" | "margine_non_positivo" | "dati_mancanti";

export function statoPareggio(marginePerc: number | null, costiFissiMensili: number): StatoPareggio {
  if (marginePerc === null || !(costiFissiMensili > 0)) return "dati_mancanti";
  return marginePerc > 0 ? "calcolabile" : "margine_non_positivo";
}

export interface OrderMargin {
  orderId: string;
  orderCode: string | null;
  customerName: string;
  description: string;
  totalAmount: number; // imponibile (preventivo + variazioni approvate)
  vatRate: number;
  grossRevenue: number; // lordo con IVA (indicativo)
  itemsCostNet: number; // acquisti ODA + materiali da scorta + errori + costi diretti
  teamsCostNet: number; // manodopera interna + squadre esterne
  commissions: number;
  totalVariableCosts: number; // = consuntivo della vista
  grossMargin: number;
  marginPercent: number;
}

export interface MarginData {
  isLoading: boolean;
  isError: boolean;
  orders: OrderMargin[];
  // KPIs
  avgMarginEur: number;
  avgMarginPercent: number;
  /** Lo stesso margine %, `null` se nessuna commessa ha ricavo e costi (in `avgMarginPercent` è 0). */
  marginePercentuale: number | null;
  /** Se il pareggio esiste: con margine ≤ 0 `breakEvenRevenue` resta 0 ma NON vuol dire «pareggio a zero». */
  statoPareggio: StatoPareggio;
  minMarginOrder: OrderMargin | null;
  maxMarginOrder: OrderMargin | null;
  stdDeviation: number;
  // Fixed costs
  /** Costi fissi per categoria, SENZA le voci di personale: il personale è `personale`. */
  fixedCosts: FixedCostBreakdown[];
  totalFixedCostsMonthly: number;
  /** Costo mensile vero dei dipendenti attivi (anagrafica), prima di togliere le commesse. */
  salariesMonthly: number;
  /**
   * Il personale nei costi fissi, contato una volta sola (21/12/2026, `costiFissiPareggio`):
   * lordo (anagrafica, o voci di personale se manca), quota già nelle commesse, residuo.
   */
  personale: {
    daAnagrafica: boolean;
    lordo: number;
    vociEscluse: number;
    quotaNelleCommesse: number;
    residuo: number;
  };
  // Break even
  breakEvenRevenue: number;
  breakEvenAnnual: number;
  breakEvenMonthOfYear: number; // 1-12 = mese da cui guadagni per te; >12 = non raggiunto
  currentMonthlyRevenue: number;
  breakEvenDelta: number;
  // Company context
  companyId: string | null;
}

interface MarginViewRow {
  id: string;
  order_code: string | null;
  description: string | null;
  cliente_nome: string | null;
  created_at: string | null;
  preventivo_totale: number | null;
  consuntivo: number | null;
  costo_acquisti: number | null;
  costo_materiali_magazzino: number | null;
  costo_errori: number | null;
  costo_manodopera: number | null;
  costo_provvigioni: number | null;
  costo_diretto: number | null;
  margine: number | null;
  margine_perc: number | null;
  /** Squadre esterne al netto IVA: la parte di costo_manodopera che NON è personale nostro. */
  costo_squadre_esterne?: number;
}

/**
 * @param opzioni.conVendutoMensile `false` per chi usa solo margine, costi fissi e pareggio
 *   (gli indicatori guida in cima al Cruscotto). Il venduto medio mensile chiede le date di
 *   TUTTE le commesse e di tutte le rate dell'azienda: serve solo al riquadro del punto di
 *   pareggio, che sta in una scheda chiusa all'apertura. Senza, `currentMonthlyRevenue`,
 *   `breakEvenDelta` e `breakEvenMonthOfYear` sono calcolati sulla data di creazione e non
 *   vanno mostrati (18/12/2026, tappa 8). Il riquadro lo chiama senza opzioni: numeri invariati.
 */
export function useMarginData(opzioni: { conVendutoMensile?: boolean } = {}): MarginData {
  const conVendutoMensile = opzioni.conVendutoMensile !== false;
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id || null;

  // 1. Marginalità per commessa dalla vista condivisa (ultimi 24 mesi)
  const { data: ordersRaw, isLoading: loadingOrders, isError: errOrders } = useQuery({
    queryKey: queryKeys.margin.orders(companyId),
    queryFn: async (): Promise<MarginViewRow[]> => {
      const cutoff = new Date();
      cutoff.setMonth(cutoff.getMonth() - 24);
      const archivedIds = await loadArchivedOrderIds(companyId!);
      // 08/11/2026: tutte le commesse dei 24 mesi, a pagine. Prima il limite di 500 righe
      // si fermava alle ultime 500 e il margine medio del pareggio era il loro.
      // 14/11/2026: prima la vista v_ordine_marginalita, che ricalcola TUTTE le commesse a ogni
      // lettura (oltre 3 s, e il Cruscotto andava in 500). Ora gli id da orders e l'economia
      // solo di quelle, con gli stessi diritti (economia_commesse).
      const archiviate = new Set(archivedIds);
      const ordini = await readAllOrderRows<{ id: string }>((from, to) => supabase.from("orders")
        .select("id")
        .eq("company_id", companyId!)
        .neq("order_type", "interna") // un lavoro per sé non è una vendita
        .is("deleted_at", null)
        .gte("created_at", cutoff.toISOString())
        .order("id")
        .range(from, to));
      const righe = await leggiEconomiaCommesse<MarginViewRow & { company_id?: string }>(
        ordini.map((o) => o.id).filter((id) => !archiviate.has(id)),
      );
      const mie = righe.filter((r) => !r.company_id || r.company_id === companyId);
      // 21/12/2026: costo_manodopera = ore interne (order_employees) + squadre esterne al netto
      // IVA. Per non contare due volte gli stipendi serve la sola parte interna: le squadre si
      // leggono a parte, con la stessa formula della vista, e solo per chi ha manodopera.
      const conManodopera = mie.filter((r) => (Number(r.costo_manodopera) || 0) > 0).map((r) => r.id);
      const esterne = new Map<string, number>();
      for (let i = 0; i < conManodopera.length; i += 100) {
        const { data, error } = await supabase
          .from("order_external_teams")
          .select("order_id, total_cost, vat_rate")
          .in("order_id", conManodopera.slice(i, i + 100));
        if (error) throw error;
        for (const t of data ?? []) {
          const netto = (Number(t.total_cost) || 0) / (1 + (Number(t.vat_rate) || 0) / 100);
          esterne.set(t.order_id, (esterne.get(t.order_id) ?? 0) + netto);
        }
      }
      return mie
        .map((r) => ({ ...r, costo_squadre_esterne: esterne.get(r.id) ?? 0 }))
        .sort((a, b) => String(b.created_at ?? "").localeCompare(String(a.created_at ?? "")));
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  // 1b. In che mese è stata venduta ogni commessa (08/11/2026): la data più antica che porta
  // con sé, non solo created_at. Chi importa lo storico crea tutto in un giorno (vedi dataVendita).
  // 23/12/2026: le date servono anche agli indicatori guida (`conVendutoMensile: false`) se
  // l'azienda ha ore interne sulle commesse: il pareggio toglie quelle ore sulla finestra del
  // venduto, e deve uscire uguale nei due riquadri. Senza ore interne la sottrazione è zero e
  // gli indicatori non le leggono (la lettura tolta il 18/12 per l'apertura del Cruscotto).
  const dateNecessarie = conVendutoMensile || servonoDateVendita(ordersRaw ?? []);
  const { data: giorniVendita, isLoading: loadingGiorni, isError: errGiorni } = useQuery({
    queryKey: [...queryKeys.margin.orders(companyId), "giorni-vendita"],
    queryFn: async (): Promise<Map<string, string | null>> => {
      type Ordine = { id: string; created_at: string | null; work_start_date: string | null; deposit_expected_date: string | null; deposit_paid_date: string | null };
      type Rata = { order_id: string; expected_date: string | null; paid_date: string | null };
      const [ordini, rate] = await Promise.all([
        readAllOrderRows<Ordine>((from, to) => supabase.from("orders")
          .select("id, created_at, work_start_date, deposit_expected_date, deposit_paid_date")
          .eq("company_id", companyId!).neq("order_type", "interna").is("deleted_at", null).order("id").range(from, to)),
        // Solo le date, da una funzione: order_installments passa dalla vista dei diritti
        // per rata, lenta su tutto il database (14/11/2026).
        (supabase as any).rpc("cruscotto_date_rate", { p_company_id: companyId! })
          .then(({ data, error }: { data: Rata[] | null; error: unknown }) => { if (error) throw error; return data ?? []; }) as Promise<Rata[]>,
      ]);
      const dateRate = new Map<string, string[]>();
      for (const r of rate) {
        const d = [r.expected_date, r.paid_date].filter((x): x is string => !!x);
        dateRate.set(r.order_id, [...(dateRate.get(r.order_id) ?? []), ...d]);
      }
      return new Map(ordini.map((o) => [o.id, dataVendita(o, dateRate.get(o.id))]));
    },
    enabled: !!companyId && !!ordersRaw && dateNecessarie,
    staleTime: 5 * 60 * 1000,
  });

  // 2. Fixed company costs (amount è GIÀ imponibile: niente scorporo)
  const { data: fixedCostsRaw, isLoading: loadingFixedCosts, isError: errFixedCosts } = useQuery({
    queryKey: queryKeys.margin.fixedCosts(companyId),
    queryFn: async () => {
      // A pagine (08/11/2026): oltre mille costi fissi PostgREST tagliava in silenzio.
      return readAllOrderRows((from, to) => supabase
        .from("company_costs")
        .select("id, amount, category, recurrence, recurrence_end_date, allocations, quota_magazzino, ripartizione_categorie")
        .eq("company_id", companyId!)
        .eq("cost_type", "fixed")
        // Un costo con order_id è già nel consuntivo diretto della commessa:
        // ripeterlo nel break-even/struttura lo conterebbe due volte. Lo stesso
        // vale per la quota ripartita sulle commesse (quotaNonRipartita).
        .is("order_id", null)
        .or(`recurrence_end_date.is.null,recurrence_end_date.gte.${new Date().toLocaleDateString("en-CA")}`)
        .order("id")
        .range(from, to));
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });

  const { data: parametriCosto } = useParametriCostoPersonale();

  // 3. Active employees (salaries + oneri, come nel resto dell'app)
  const { data: employees, isLoading: loadingEmployees, isError: errEmployees } = useQuery({
    queryKey: queryKeys.margin.employees(companyId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from("employees")
        .select("gross_salary, inps_rate, role_type, qualifica, area, profilo_costo")
        .eq("company_id", companyId!)
        .eq("is_active", true);
      if (error) throw error;
      return data;
    },
    enabled: !!companyId,
    staleTime: 5 * 60 * 1000,
  });


  // --- Calculations ---

  // Per-order margin: numeri PRESI dalla vista, non ricalcolati.
  const orders: OrderMargin[] = (ordersRaw || []).map((v) => {
    const totalAmount = Number(v.preventivo_totale) || 0;
    const itemsCostNet =
      (Number(v.costo_acquisti) || 0)
      + (Number(v.costo_materiali_magazzino) || 0)
      + (Number(v.costo_errori) || 0)
      + (Number(v.costo_diretto) || 0);
    const teamsCostNet = Number(v.costo_manodopera) || 0;
    const commissions = Number(v.costo_provvigioni) || 0;
    const totalVariableCosts = Number(v.consuntivo) || 0;
    const grossMargin = Number(v.margine) || 0;
    const marginPercent = Number(v.margine_perc) || 0;

    return {
      orderId: v.id,
      orderCode: v.order_code,
      customerName: v.cliente_nome?.trim() || "N/D",
      description: v.description || "",
      totalAmount,
      vatRate: 22,
      grossRevenue: totalAmount * 1.22,
      itemsCostNet,
      teamsCostNet,
      commissions,
      totalVariableCosts,
      grossMargin,
      marginPercent,
    };
  });

  // Sort by margin % ascending (worst first)
  orders.sort((a, b) => a.marginPercent - b.marginPercent);

  // KPIs — solo le commesse con un ricavo E almeno un costo registrato: una
  // commessa senza costi non ha un margine del 100%, ha un consuntivo non
  // ancora iniziato (stessa regola di margineCantieriAperti). Contandole, la
  // Demo dava 70% di margine e un pareggio sottostimato di un terzo.
  const ordersWithRevenue = orders.filter(o => o.totalAmount > 0 && o.totalVariableCosts > 0);
  const totalRevenueAll = ordersWithRevenue.reduce((s, o) => s + o.totalAmount, 0);
  const totalMarginAll = ordersWithRevenue.reduce((s, o) => s + o.grossMargin, 0);
  // Margine sui totali, con la divisione comune (`percentuale`): `null` senza commesse valutabili.
  const marginePercentuale = percentuale(totalMarginAll, totalRevenueAll);
  const avgMarginPercent = marginePercentuale ?? 0;
  const avgMarginEur = ordersWithRevenue.length > 0
    ? ordersWithRevenue.reduce((s, o) => s + o.grossMargin, 0) / ordersWithRevenue.length
    : 0;

  const minMarginOrder = ordersWithRevenue.length > 0 ? ordersWithRevenue[0] : null;
  const maxMarginOrder = ordersWithRevenue.length > 0 ? ordersWithRevenue[ordersWithRevenue.length - 1] : null;

  // Standard deviation
  const stdDeviation = ordersWithRevenue.length > 1
    ? Math.sqrt(
        ordersWithRevenue.reduce((s, o) => s + Math.pow(o.marginPercent - avgMarginPercent, 2), 0) /
          ordersWithRevenue.length
      )
    : 0;

  // Fixed costs aggregation (normalize to monthly using shared utility).
  // company_costs.amount è imponibile per convenzione: usarlo così com'è —
  // lo scorporo IVA di prima SOTTOSTIMAVA i costi fissi del break-even.
  const partiMensili = (fixedCostsRaw || []).flatMap(cost => {
    const monthly = quotaNonRipartita(cost.amount, cost.allocations, cost.quota_magazzino) * recurrenceMultiplier(cost.recurrence);
    return partiPerCategoria(cost, monthly);
  });

  // Costo vero del mese (stessa formula della pagina Costi): mensilità aggiuntive,
  // contributi, Cassa Edile e TFR del tipo di dipendente.
  const salariesMonthly = (employees || []).reduce((s, e) => s + costoMensileVero(e, parametriCosto), 0);

  // Personale una volta sola (21/12/2026). Il margine % qui sopra è già al netto delle ore
  // interne dei rapportini: prima i costi fissi aggiungevano lo stipendio di TUTTI i
  // dipendenti, e in più le voci «Stipendi/Personale» dei costi fissi. Ora (costiFissiPareggio):
  // una sola fonte di personale (anagrafica, altrimenti le voci), meno la media mensile delle
  // ore interne caricate sulle commesse nella STESSA finestra di 12 mesi del venduto, senza
  // scendere sotto zero. Le squadre esterne restano fuori dalla sottrazione: non sono stipendi.
  // Finché le date di vendita servono e non ci sono, il pareggio non si mostra (null).
  const manodoperaInterna = manodoperaInternaMensile(ordersRaw ?? [], giorniVendita);
  const dateMancanti = manodoperaInterna === null;
  const isLoading = loadingOrders || loadingFixedCosts || loadingEmployees
    || (dateNecessarie && loadingGiorni) || (dateMancanti && !errGiorni);
  const isError = errOrders || errFixedCosts || errEmployees || (dateMancanti && errGiorni);
  const costiFissi = costiFissiPareggio({ parti: partiMensili, stipendiAnagrafica: salariesMonthly, manodoperaInternaMensile: manodoperaInterna ?? 0 });
  const fixedCosts: FixedCostBreakdown[] = costiFissi.fixedCosts;
  const totalFixedCostsMonthly = costiFissi.totale;

  // Break even
  const pareggio: StatoPareggio = dateMancanti ? "dati_mancanti" : statoPareggio(marginePercentuale, totalFixedCostsMonthly);
  const breakEvenRevenue = pareggio === "calcolabile"
    ? rapporto(totalFixedCostsMonthly, avgMarginPercent / 100) ?? 0
    : 0;

  // Fatturato medio mensile degli ultimi 12 mesi (08/11/2026). Prima: created_at, e una
  // finestra che partiva dalla commessa più vecchia, minimo un mese. Chi aveva importato un
  // anno intero in un giorno risultava fatturare in un mese quello che aveva fatto in dodici.
  // Ora ogni commessa ha il suo mese di vendita (dataVendita) e la finestra è di 12 mesi pieni
  // se ci sono commesse più vecchie; più corta solo per un'azienda nata da meno di un anno.
  const importoPerCommessa = new Map((ordersRaw || []).map((r) => [r.id, Number(r.preventivo_totale) || 0]));
  const currentMonthlyRevenue = giorniVendita
    ? fatturatoMedioMensile([...giorniVendita.entries()].map(([id, giorno]) => ({ giorno, importo: importoPerCommessa.get(id) ?? 0 })))
    : fatturatoMedioMensile((ordersRaw || []).map((r) => ({ giorno: r.created_at ? r.created_at.slice(0, 10) : null, importo: Number(r.preventivo_totale) || 0 })));

  // Senza un pareggio calcolabile non c'è nemmeno una distanza dal pareggio: 0, non «+venduto».
  const breakEvenDelta = pareggio === "calcolabile" ? currentMonthlyRevenue - breakEvenRevenue : 0;

  // Annual break-even & break-even month of year (based on ACTUAL revenue pace)
  const breakEvenAnnual = breakEvenRevenue * 12;
  const monthlyContribution = currentMonthlyRevenue * (avgMarginPercent / 100);
  const breakEvenMonthOfYear = monthlyContribution > 0
    ? Math.min(13, Math.ceil((totalFixedCostsMonthly * 12) / monthlyContribution))
    : 13; // 13 = non raggiunto nell'anno

  return {
    isLoading,
    isError,
    orders,
    avgMarginEur,
    avgMarginPercent,
    marginePercentuale,
    statoPareggio: pareggio,
    minMarginOrder,
    maxMarginOrder,
    stdDeviation,
    fixedCosts,
    totalFixedCostsMonthly,
    salariesMonthly,
    personale: {
      daAnagrafica: salariesMonthly > 0,
      lordo: costiFissi.personaleLordo,
      vociEscluse: costiFissi.vociPersonaleEscluse,
      quotaNelleCommesse: costiFissi.quotaNelleCommesse,
      residuo: costiFissi.personaleResiduo,
    },
    breakEvenRevenue,
    breakEvenAnnual,
    breakEvenMonthOfYear,
    currentMonthlyRevenue,
    breakEvenDelta,
    companyId,
  };
}
