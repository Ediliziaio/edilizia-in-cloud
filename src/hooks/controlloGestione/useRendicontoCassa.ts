/**
 * Dati del rendiconto di cassa (scheda Cash Flow del Controllo di gestione).
 *
 * Una lettura per anno, senza ricariche al ritorno sulla finestra:
 *  - prima nota dell'anno, con la categoria della spesa collegata e il tipo della rata;
 *  - per l'anno in corso e i futuri: i movimenti attesi del Previsionale, dalla STESSA cache della
 *    pagina /azienda/previsionale (chiave ["cashflow","ledger",azienda,oggi]), più mutui e voci manuali;
 *  - per gli anni passati: solo il saldo dei conti di oggi e il totale registrato dopo l'anno
 *    (una RPC aggregata), per ricostruire il saldo all'indietro.
 * Le ipotesi (scaduti, stime) si applicano nel componente: cambiarle non rilegge niente.
 */
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { allPaymentRows } from "@/hooks/useSupplierPayments";
import { loadForecastDataset } from "@/hooks/useForecastLedger";
import { loadOpeningBalance } from "@/lib/finance/caricaPrevisionale";
import {
  dayKey,
  toCents,
  type BankRow,
  type ForecastMovement,
} from "@/lib/finance/forecastLedger";
import { uniscMovimentiBanca, type MovimentoBancaCassa } from "@/lib/controlloGestione/movimentiBancaCassa";
import {
  costruisciRendiconto,
  IPOTESI_INIZIALI,
  type MovimentoRegistrato,
  type MutuoCG,
  type RendicontoCassa,
  type VoceManualeRendiconto,
} from "@/lib/controlloGestione/rendicontoCassa";

export interface DatiRendicontoCassa {
  today: string;
  saldoOggiCents: number | null;
  saldoFonte: "banca" | "prima-nota" | "nessuna";
  saldoAggiornatoAl: string | null;
  /** Saldo dei conti alla sua data, se è vecchio: `saldoOggiCents` è questo più i movimenti registrati dopo. */
  saldoBancaCents?: number | null;
  saldoDopoCents?: number;
  saldoDopoMovimenti?: number;
  avvisoSaldo?: string;
  registrati: MovimentoRegistrato[];
  flussoDopoAnnoCents: number | null;
  previsti: ForecastMovement[] | null;
  manuali: VoceManualeRendiconto[];
  mutui: MutuoCG[];
  /** Fonti non lette: i numeri riguardano solo il resto. */
  fontiNonLette: string[];
  /** Movimenti di banca entrati nel consuntivo senza essere in prima nota. */
  daBanca: number;
  /** Movimenti da verificare per una possibile doppia registrazione. */
  bancaForseDoppi: { numero: number; cents: number };
  /** Movimenti di banca non ancora in prima nota: riconoscono i previsti già pagati in anticipo. */
  bancaNonRegistrati?: MovimentoBancaCassa[];
}

interface RigaPrimaNota {
  id: string;
  direction: string;
  amount: number | string | null;
  entry_date: string;
  category: string | null;
  description: string | null;
  supplier_id: string | null;
  order_item_id: string | null;
  order_id: string | null;
  invoice_id: string | null;
  documento_fiscale_id: string | null;
  installment_id: string | null;
  bank_transaction_id: string | null;
  account_label: string | null;
  cost: { category: string | null } | null;
  installment: { type: string | null } | null;
  supplier: { name: string | null } | null;
}

// Tabelle e join non ancora tutti nei tipi generati.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

async function leggiConsuntivoCassa(companyId: string, anno: number, today: string): Promise<DatiRendicontoCassa> {
  const annoOggi = Number(today.slice(0, 4));
  const futuro = anno >= annoOggi;
  const fontiNonLette: string[] = [];
  const facoltativo = async <T,>(label: string, fn: () => Promise<T>, vuoto: T): Promise<T> => {
    try {
      return await fn();
    } catch {
      fontiNonLette.push(label);
      return vuoto;
    }
  };

  const primaNota = allPaymentRows<RigaPrimaNota>((from, to) =>
    db
      .from("prima_nota_entries")
      // Annotata `string` di proposito: tre embed su una tabella larga fanno esplodere
      // l'inferenza coi tipi generati (TS2589); le righe sono già `RigaPrimaNota`.
      .select(
        "id,direction,amount,entry_date,category,description,supplier_id,order_item_id,order_id,invoice_id,documento_fiscale_id,installment_id,bank_transaction_id,account_label,cost:company_costs(category),installment:order_installments(type),supplier:suppliers(name)" as string,
      )
      .eq("company_id", companyId)
      .gte("entry_date", `${anno}-01-01`)
      .lt("entry_date", `${anno + 1}-01-01`)
      .order("id")
      .range(from, to),
  );

  const saldoStorico = futuro
    ? null
    : (async () => {
        const [banche, dopo] = await Promise.all([
          facoltativo("Conti bancari", async () => {
            const { data, error } = await db
              .from("bank_accounts_operativi")
              .select("id,current_balance,available_balance,currency,balance_updated_at,is_manual")
              .eq("company_id", companyId)
              .eq("is_active", true);
            if (error) throw error;
            return (data ?? []) as BankRow[];
          }, [] as BankRow[]),
          facoltativo("Prima nota dopo l'anno", async () => {
            const [{ data: d1, error: e1 }, { data: d2, error: e2 }] = await Promise.all([
              db.rpc("get_prima_nota_saldo", { p_company_id: companyId, p_from_date: `${anno + 1}-01-01`, p_to_date: today }),
              db.rpc("get_prima_nota_saldo", { p_company_id: companyId, p_to_date: today }),
            ]);
            if (e1 || e2) throw e1 ?? e2;
            return { dopo: toCents(d1?.saldo), totale: toCents(d2?.saldo), righe: Number(d2?.entry_count) || 0 };
          }, null as { dopo: number; totale: number; righe: number } | null),
        ]);
        let opening = await loadOpeningBalance(db, companyId, today, banche);
        // Senza conti, come il Previsionale: il saldo è quello della prima nota.
        if (!banche.length && dopo && dopo.righe > 0)
          opening = { cents: dopo.totale, source: "prima-nota", updatedAt: today };
        return { opening, dopo: dopo?.dopo ?? null };
      })();

  const manuali = futuro
    ? facoltativo("Voci manuali CdG", () =>
        allPaymentRows<VoceManualeRendiconto>((from, to) =>
          db
            .from("cg_cash_flow_manuali")
            .select("id,anno,mese,tipo,categoria,descrizione,importo,ricorrente")
            .eq("company_id", companyId)
            .gte("anno", annoOggi)
            .lte("anno", anno)
            .order("id")
            .range(from, to),
        ), [] as VoceManualeRendiconto[])
    : Promise.resolve([] as VoceManualeRendiconto[]);

  // Comprende anche i movimenti bancari assenti dalla prima nota.
  const banca = facoltativo("Movimenti di banca", async () => {
    const { data, error } = await db.rpc("cassa_rendiconto_banca", { p_company: companyId, p_anno: anno });
    if (error) throw error;
    return (data ?? { movimenti: [], dopo_anno_cents: 0 }) as { movimenti: MovimentoBancaCassa[]; dopo_anno_cents: number };
  }, { movimenti: [] as MovimentoBancaCassa[], dopo_anno_cents: 0 });

  const [righe, storico, vociManuali, movimentiBanca] = await Promise.all([
    primaNota,
    saldoStorico,
    manuali,
    banca,
  ]);

  const registrati: MovimentoRegistrato[] = righe.map((r) => ({
    id: r.id,
    direction: r.direction,
    amount: r.amount,
    entry_date: r.entry_date,
    category: r.category,
    description: r.description,
    costCategory: r.cost?.category ?? null,
    installmentType: r.installment?.type ?? null,
    supplierId: r.supplier_id,
    supplierName: r.supplier?.name ?? null,
    orderItemId: r.order_item_id,
    invoiceId: r.invoice_id,
    documentoFiscaleId: r.documento_fiscale_id,
    installmentId: r.installment_id,
    orderId: r.order_id,
    bankTransactionId: r.bank_transaction_id,
    accountLabel: r.account_label,
  }));
  const unione = uniscMovimentiBanca(registrati, movimentiBanca.movimenti);

  const opening = storico?.opening ?? { cents: null, source: "nessuna" as const, updatedAt: null };
  return {
    today,
    saldoOggiCents: opening.cents,
    saldoFonte: opening.source,
    saldoAggiornatoAl: opening.updatedAt,
    saldoBancaCents: opening.bancaCents ?? null,
    saldoDopoCents: opening.dopoCents ?? 0,
    saldoDopoMovimenti: opening.dopoMovimenti ?? 0,
    avvisoSaldo: opening.warning,
    registrati: unione.registrati,
    // Il saldo degli anni passati si ricostruisce anche coi movimenti di banca dopo l'anno.
    flussoDopoAnnoCents: storico && storico.dopo != null ? storico.dopo + Number(movimentiBanca.dopo_anno_cents ?? 0) : null,
    daBanca: unione.daBanca,
    bancaForseDoppi: unione.forseDoppi,
    bancaNonRegistrati: movimentiBanca.movimenti.filter((m) => !m.in_prima_nota),
    previsti: null,
    manuali: vociManuali,
    mutui: [],
    fontiNonLette: fontiNonLette.sort(),
  };
}

function conDatiPrevisti(base: DatiRendicontoCassa, dataset: Awaited<ReturnType<typeof loadForecastDataset>>): DatiRendicontoCassa {
  const { opening } = dataset;
  return {
    ...base,
    saldoOggiCents: opening.cents,
    saldoFonte: opening.source,
    saldoAggiornatoAl: opening.updatedAt,
    saldoBancaCents: opening.bancaCents ?? null,
    saldoDopoCents: opening.dopoCents ?? 0,
    saldoDopoMovimenti: opening.dopoMovimenti ?? 0,
    avvisoSaldo: opening.warning,
    previsti: dataset.movements,
    mutui: dataset.loans ?? [],
    fontiNonLette: [...dataset.issues, ...base.fontiNonLette].sort(),
  };
}

/** Il rendiconto con le ipotesi di partenza della pagina, per «Scarica tutto». */
export async function leggiRendicontoCassa(companyId: string, anno: number): Promise<RendicontoCassa> {
  const today = dayKey(new Date());
  const [base, dataset] = await Promise.all([
    leggiConsuntivoCassa(companyId, anno, today),
    anno >= Number(today.slice(0, 4)) ? loadForecastDataset(companyId, today) : null,
  ]);
  return costruisciRendiconto({ ...(dataset ? conDatiPrevisti(base, dataset) : base), anno, ipotesi: IPOTESI_INIZIALI });
}

export function useRendicontoCassa(anno: number, attivo = true) {
  const companyId = useEffectiveCompanyId();
  const today = dayKey(new Date());
  const conPrevisione = anno >= Number(today.slice(0, 4));
  // Il consuntivo vive separato dalle fonti previsionali, così una fonte
  // lenta non ritarda i movimenti già contabilizzati.
  const consuntivo = useQuery({
    queryKey: ["cg", "rendiconto-cassa", anno, companyId, today] as const,
    enabled: attivo && !!companyId,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    queryFn: () => leggiConsuntivoCassa(companyId!, anno, today),
  });

  const previsione = useQuery({
    queryKey: ["cashflow", "ledger", companyId, today],
    queryFn: () => loadForecastDataset(companyId!, today),
    enabled: attivo && !!companyId && conPrevisione,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const base = consuntivo.data;
  const dataset = conPrevisione ? previsione.data : undefined;
  const data = useMemo<DatiRendicontoCassa | undefined>(() => {
    if (!conPrevisione) return base;
    if (!base || !dataset) return undefined;
    return conDatiPrevisti(base, dataset);
  }, [base, dataset, conPrevisione]);

  const error = consuntivo.error ?? (conPrevisione ? previsione.error : null);
  return {
    data,
    anteprima: !data && !error && anno === Number(today.slice(0, 4)) && base &&
      !base.fontiNonLette.length ? base : undefined,
    isLoading: !error && (consuntivo.isLoading || (conPrevisione && previsione.isLoading)),
    isError: !!error,
    error,
    refetch: () => {
      if (consuntivo.isError) void consuntivo.refetch();
      if (conPrevisione && previsione.isError) void previsione.refetch();
    },
  };
}
