import { costoDaSottrarreAlSaldo, type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
export type CommissionType = "fixed" | "percentage_sold" | "percentage_collected" | "percentage_margin";
export type CompensationMode = "only_commission" | "fixed_plus_commission" | "fixed_only";
export type VariableCompensationStatus =
  | "estimated"
  | "matured"
  | "held"
  | "approval"
  | "payable"
  | "paid"
  | "disputed";
export type CommissionMarginRisk = "healthy" | "watch" | "warning" | "critical";

export interface CommissionCalculationInput {
  commissionType?: string | null;
  commissionValue?: number | string | null;
  totalAmount?: number | string | null;
  collectedAmount?: number | string | null;
  marginAmount?: number | string | null;
  deductionAmount?: number | string | null;
  compensationMode?: string | null;
}

export interface InstallmentLike {
  /** Fattura importata: distinta dalla fattura interna anche a parità di UUID. */
  invoice_id?: string | null;
  documento_fiscale_id?: string | null;
  documento_quota_lorda?: number | null;
  position?: number;
  type?: string | null;
  amount?: number | string | null;
  is_paid?: boolean | null;
  paid_date?: string | null;
  fattura?: { id?: string; importo_pagato?: number | string | null; stato?: string | null } | null;
}

/** Variante approvata, IVA esclusa, col giorno dell'approvazione (AAAA-MM-GG). */
export interface VarianteDatata {
  importo: number | string | null;
  il: string | null;
}

export interface VariableCompensationStatusInput {
  commissionType?: string | null;
  grossAmount?: number | string | null;
  deductionAmount?: number | string | null;
  netAmount?: number | string | null;
  soldAmount?: number | string | null;
  collectedAmount?: number | string | null;
  isPaid?: boolean | null;
  paidDate?: string | null;
  paymentExpectedDate?: string | null;
  errorCount?: number | string | null;
  hasHold?: boolean | null;
  hasManualAdjustment?: boolean | null;
  today?: Date;
}

export interface VariableCompensationStatusInfo {
  status: VariableCompensationStatus;
  label: string;
  hint: string;
}

export interface CommissionBreakdownInput {
  commissionType?: string | null;
  commissionValue?: number | string | null;
  soldAmount?: number | string | null;
  collectedAmount?: number | string | null;
  grossAmount?: number | string | null;
  deductionAmount?: number | string | null;
  incentivesAmount?: number | string | null;
  netAmount?: number | string | null;
}

export interface CommissionBreakdownLine {
  label: string;
  amount: number;
  kind: "base" | "bonus" | "malus" | "net";
}

export interface CommissionMarginImpactInput {
  revenueNet?: number | string | null;
  variableCosts?: number | string | null;
  commissionNet?: number | string | null;
}

export interface CommissionMarginImpact {
  marginBeforeCommission: number;
  marginAfterCommission: number;
  marginAfterPercent: number;
  risk: CommissionMarginRisk;
}

function money(value: number | string | null | undefined): number {
  const n = Number(value ?? 0);
  return Number.isFinite(n) ? n : 0;
}

function positiveMoney(value: number | string | null | undefined): number {
  return Math.max(0, money(value));
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function dateOnly(value: Date): Date {
  const date = new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

function parseIsoDate(value?: string | null): Date | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  date.setHours(0, 0, 0, 0);
  return date;
}

export function calculateCommissionGross(input: CommissionCalculationInput): number {
  if (input.compensationMode === "fixed_only") return 0;

  const value = positiveMoney(input.commissionValue);
  const totalAmount = positiveMoney(input.totalAmount);
  const collectedAmount = positiveMoney(input.collectedAmount);
  const marginAmount = positiveMoney(input.marginAmount);
  switch (input.commissionType) {
    case "fixed":
      return roundMoney(value);
    case "percentage_sold":
      return roundMoney(totalAmount * (value / 100));
    case "percentage_collected":
      return roundMoney(collectedAmount * (value / 100));
    case "percentage_margin":
      return roundMoney(marginAmount * (value / 100));
    default:
      return 0;
  }
}

export function calculateCommissionNet(input: CommissionCalculationInput): number {
  return Math.max(0, roundMoney(calculateCommissionGross(input) - positiveMoney(input.deductionAmount)));
}

export function calculateStoredCommissionNet(
  commissionAmount?: number | string | null,
  deductionAmount?: number | string | null
): number {
  return Math.max(0, roundMoney(positiveMoney(commissionAmount) - positiveMoney(deductionAmount)));
}

export function deriveVariableCompensationStatus(input: VariableCompensationStatusInput): VariableCompensationStatusInfo {
  const gross = positiveMoney(input.grossAmount);
  const deduction = positiveMoney(input.deductionAmount);
  const net = input.netAmount == null ? calculateStoredCommissionNet(gross, deduction) : positiveMoney(input.netAmount);
  const soldAmount = positiveMoney(input.soldAmount);
  const collectedAmount = positiveMoney(input.collectedAmount);
  const errorCount = positiveMoney(input.errorCount);
  const expectedDate = parseIsoDate(input.paymentExpectedDate);
  const today = dateOnly(input.today ?? new Date());

  if (input.isPaid || input.paidDate) {
    return { status: "paid", label: "Pagata", hint: "Compenso gia liquidato." };
  }

  if (input.hasHold) {
    return { status: "held", label: "Bloccata", hint: "Compenso trattenuto da una regola o da una condizione aperta." };
  }

  if (errorCount > 0 && deduction > 0) {
    return { status: "disputed", label: "Contestata", hint: "Sono presenti errori o malus che riducono il compenso." };
  }

  if (input.hasManualAdjustment && net > 0) {
    return { status: "approval", label: "Da approvare", hint: "Sono presenti rettifiche da verificare prima della liquidazione." };
  }

  if (input.commissionType === "percentage_collected" && collectedAmount <= 0 && soldAmount > 0) {
    return { status: "estimated", label: "Stimata", hint: "Il compenso dipende dagli incassi e non e ancora maturato." };
  }

  if (net <= 0) {
    return { status: "held", label: "Azzerata", hint: "Il netto pagabile e pari a zero." };
  }

  if (expectedDate && expectedDate > today) {
    return { status: "matured", label: "Maturata", hint: "Importo maturato, con liquidazione pianificata piu avanti." };
  }

  return { status: "payable", label: "Pagabile", hint: "Importo pronto per la prossima liquidazione." };
}

export function buildCommissionBreakdown(input: CommissionBreakdownInput): CommissionBreakdownLine[] {
  const gross = positiveMoney(input.grossAmount);
  const deduction = positiveMoney(input.deductionAmount);
  const incentives = positiveMoney(input.incentivesAmount);
  const net = input.netAmount == null ? calculateStoredCommissionNet(gross + incentives, deduction) : positiveMoney(input.netAmount);

  return [
    { label: "Base calcolata", amount: gross, kind: "base" },
    { label: "Premi e rettifiche positive", amount: incentives, kind: "bonus" },
    { label: "Malus e decurtazioni", amount: -deduction, kind: "malus" },
    { label: "Netto pagabile", amount: net, kind: "net" },
  ];
}

export function calculateCommissionMarginImpact(input: CommissionMarginImpactInput): CommissionMarginImpact {
  const revenueNet = positiveMoney(input.revenueNet);
  const variableCosts = positiveMoney(input.variableCosts);
  const commissionNet = positiveMoney(input.commissionNet);
  const marginBeforeCommission = roundMoney(revenueNet - variableCosts);
  const marginAfterCommission = roundMoney(marginBeforeCommission - commissionNet);
  const marginAfterPercent = revenueNet > 0 ? roundMoney((marginAfterCommission / revenueNet) * 100) : 0;

  let risk: CommissionMarginRisk = "healthy";
  if (marginAfterCommission < 0) risk = "critical";
  else if (marginAfterPercent < 10) risk = "warning";
  else if (marginAfterPercent < 20) risk = "watch";

  return { marginBeforeCommission, marginAfterCommission, marginAfterPercent, risk };
}

export function grossToNetAmount(grossAmount: number | string | null | undefined, vatRate?: number | string | null): number {
  const gross = money(grossAmount);
  const vat = money(vatRate);
  return gross / (1 + vat / 100);
}

/** One amount per row: shared by the total and the dated cash timeline. */
export function calculateInstallmentCollections({
  installments,
  totalAmount,
  vatRate,
  totaleLordo,
  financingCost = 0,
  financingCostMode,
  includeFinancing = false,
  varianti,
}: {
  installments: InstallmentLike[];
  totalAmount: number | string | null | undefined;
  vatRate: number | string | null | undefined;
  /** Totale pattuito con IVA calcolata per aliquota, comprese le varianti. */
  totaleLordo?: number;
  financingCost?: number | string | null;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  includeFinancing?: boolean;
  /**
   * Le varianti approvate già comprese in totalAmount, con la data. Il saldo pagato conta solo
   * quelle approvate fino al giorno del pagamento (come rate_importi nel database): una variante
   * successiva resta da incassare.
   */
  varianti?: ReadonlyArray<VarianteDatata>;
}): number[] {
  // Intermediate SALs also use `balance`. Only the LAST balance is a residual.
  const finalBalance = installments.reduce<number>((last, i, index) =>
    i.type === "balance" && (last < 0 || (i.position ?? index) >= (installments[last].position ?? last)) ? index : last, -1);
  const otherInstallments = installments
    .filter((_, index) => index !== finalBalance)
    .reduce((sum, i) => sum + money(i.amount), 0);
  const saldo = finalBalance < 0 ? null : installments[finalBalance];
  const variantiDopo = saldo?.is_paid && saldo.paid_date && varianti
    ? varianti.reduce((sum, v) => (v.il && v.il > (saldo.paid_date as string).slice(0, 10) ? sum + money(v.importo) : sum), 0)
    : 0;
  // Al centesimo prima di sottrarre, come le rate e il database.
  const moltiplicatore = 1 + money(vatRate) / 100;
  const totalGross = roundMoney(totaleLordo == null
    ? (money(totalAmount) - variantiDopo) * moltiplicatore
    : totaleLordo - variantiDopo * moltiplicatore);
  const rawBalance = roundMoney(totalGross - otherInstallments - costoDaSottrarreAlSaldo(money(financingCost), financingCostMode));
  // Se il piano chiuso differisce di un centesimo per arrotondamento IVA,
  // conserva il saldo registrato. Non inventare un centesimo di incasso.
  const pagato = money(saldo?.amount);
  const pianoChiuso = saldo?.is_paid && pagato > 0 && !varianti?.length && !money(financingCost)
    && installments.every(i => i.is_paid && i.type !== "financing" && i.fattura?.importo_pagato == null);
  const balanceAmount = pianoChiuso && Math.abs(Math.round(rawBalance * 100) - Math.round(pagato * 100)) === 1
    ? pagato : Math.max(0, rawBalance);
  // Trattenuto: costo sulla sola erogazione; separato: nessuna riduzione.
  // Solo nel legacy l'eventuale costo non assorbito dal saldo passa all'erogazione.
  const financingRows = installments.filter(i => i.type === "financing");
  // Non inventare una ripartizione temporale del costo fra più erogazioni.
  if (financingCostMode === "trattenuto" && money(financingCost) > 0 && financingRows.length !== 1) {
    throw new Error("La trattenuta richiede una singola erogazione identificata nel piano.");
  }
  if (financingCostMode === "trattenuto" && money(financingCost) > money(financingRows[0]?.amount)) {
    throw new Error("Il costo trattenuto supera la quota finanziata.");
  }
  const avanzo = financingCostMode === "trattenuto" ? money(financingCost)
    : financingCostMode === "separato" || finalBalance < 0 ? 0
    : Math.min(Math.max(0, -rawBalance), money(financingCost));
  const countedInvoices = new Set<string>();
  return installments.map((i, index) => {
    if (!includeFinancing && i.type === "financing") return 0;
    // Partial invoice collections are actual cash even when is_paid is false.
    // Explicit zero is authoritative; never replace it with a paid flag.
    if (i.fattura?.importo_pagato != null) {
      if (i.documento_quota_lorda == null && i.fattura.id && countedInvoices.has(i.fattura.id)) return 0;
      if (i.documento_quota_lorda == null && i.fattura.id) countedInvoices.add(i.fattura.id);
      const pagato = roundMoney(positiveMoney(i.fattura.importo_pagato));
      // Rata pagata e fattura incassata a meno di un centesimo di arrotondamento: vale la rata,
      // come rate_incassi nel database, così non resta un centesimo «da incassare».
      if (i.is_paid) {
        const dovuto = roundMoney(index === finalBalance ? balanceAmount
          : i.type === "financing" ? Math.max(0, positiveMoney(i.amount) - avanzo) : positiveMoney(i.amount));
        if (Math.abs(dovuto - pagato) <= 0.011) return dovuto;
      }
      return pagato;
    }
    if (!i.is_paid) return 0;
    if (index === finalBalance) return roundMoney(balanceAmount);
    return roundMoney(i.type === "financing" ? Math.max(0, positiveMoney(i.amount) - avanzo) : positiveMoney(i.amount));
  });
}

export function calculateCollectedGrossFromInstallments(args: Parameters<typeof calculateInstallmentCollections>[0]): number {
  return roundMoney(calculateInstallmentCollections(args).reduce((sum, amount) => sum + amount, 0));
}

export function calculateCollectedNetFromInstallments(args: Parameters<typeof calculateInstallmentCollections>[0]): number {
  return grossToNetAmount(calculateCollectedGrossFromInstallments(args), args.vatRate);
}
