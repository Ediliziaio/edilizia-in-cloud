import { type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { format, parseISO } from "date-fns";
import { dateFnsCampo, intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency, percentualeSincera } from "@/lib/formatters";
import { calculateGrossFromNet } from "@/lib/vatUtils";
import { useOrderEconomicsBase } from "@/hooks/useOrderEconomicsBase";
import { useImpegniAcquisti } from "@/hooks/useImpegniAcquisti";
import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { confrontoSal, saldoCassa, scartoDocumenti, pianoQuadrato } from "@/lib/orders/consuntivoCommessa";
import type { RataEsposizione } from "@/hooks/useEsposizioneCommessa";
import type { EconItem } from "@/lib/orders/economics";
import { numeriCommessa } from "@/lib/orders/numeriCommessa";
import { paymentOverview } from "@/lib/orders/paymentOverview";
import type { VarianteDatata } from "@/lib/commissions";

interface Props {
  onOpenStatement?: () => void;
  chiusa?: boolean;
  quadro?: { pagato: number; daPagare: number; pagamentoScaduto: number } | null;
  fatture?: { fatturato: number | null; residuo: number | null; incassato: number | null } | null;
  rateSal?: {incassato:number; residuo:number} | null;
  salConfermato?: number | null;
  /**
   * Contratti di subappalto firmati e non ancora maturati, senza IVA (subappaltiNonMaturati sul
   * quadro dei pagamenti che la pagina ha già caricato). null = non ancora noto.
   */
  subappaltiNonMaturati?: number | null;
  onOpenOrders?: () => void;
  onOpenCosts?: () => void;
  onOpenSal?: () => void;
  onOpenBudget?: () => void;
  orderId: string;
  totalAmount: number;
  vatRate: number;
  totalePattuitoConIvaMista?: number;
  items: EconItem[];
  itemsLoading?: boolean;
  itemsError?: boolean;
  installments: (RataEsposizione & { expected_date?: string | null })[];
  installmentsLoading?: boolean;
  installmentsError?: boolean;
  collectedGross: number;
  cashTotalGross: number;
  /** Per il «da pagare»: lo stesso calcolo della cassa della commessa. */
  financingCost?: number;
  financingCostMode?: ModalitaCostoFinanziaria | null;
  varianti?: ReadonlyArray<VarianteDatata>;
  canViewAmounts: boolean;
  canViewMargins: boolean;
  /** Il «da pagare» si vede col permesso sui costi (come la cassa); se manca vale quello sui margini. */
  canViewCosts?: boolean;
  onOpenEconomics: () => void;
  onOpenPayments: () => void;
}

const pctTesto = (n: number | null) => (n == null ? "" : `${percentualeSincera(n)}%`);

export function OrderFinancialOverview(props: Props) {
  const t = useT();
  const { totalAmount, vatRate, items, canViewAmounts, canViewMargins } = props;
  const [cassa, setCassa] = useState(false);
  const mostraCassa = canViewAmounts && (cassa || !canViewMargins);
  const canViewCosts = props.canViewCosts ?? canViewMargins;
  const { actual, quality, isPending, isError } = useOrderEconomicsBase(props.orderId, totalAmount, items, canViewMargins);
  const impegni = useImpegniAcquisti(props.orderId, canViewMargins && canViewCosts);
  const impegno = impegni.data?.impegno ?? 0;
  const conImpegni = impegno > 0.005;
  const distinzioneDisponibile = canViewCosts && impegni.isSuccess;
  const previsto = useCostoPrevistoCommessa(props.orderId, canViewMargins);
  const quadro = canViewCosts ? props.quadro : null;
  if (!canViewAmounts && !canViewMargins) return null;

  const loading = isPending || props.itemsLoading;
  const error = isError || props.itemsError;
  const realeReady = !loading && !error && quality.canShowMargin;
  const costiReady = !loading && !error;
  const previstoReady = !previsto.isLoading && !previsto.isError;
  // Il ricavo della vista (contratto + varianti approvate), lo stesso del margine reale:
  // previsto, stima e percentuali stanno sulla stessa base. Finché la vista non c'è, il contratto.
  const ricavo = actual.revenue > 0 ? actual.revenue : totalAmount;
  const numeri = numeriCommessa({
    ricavo,
    costoPrevistoLavorazioni: previsto.costo,
    lavorazioniSenzaPrevisto: previsto.lavorazioniSenzaPrevisto,
    provvigioni: actual.commissions,
    costiReali: actual.costs,
    margineReale: actual.margin,
    impegniNonMaturati: canViewCosts ? props.subappaltiNonMaturati ?? 0 : 0,
  });
  const grossAmount = props.totalePattuitoConIvaMista ?? calculateGrossFromNet(totalAmount, vatRate).grossAmount;
  const etichettaIva = props.totalePattuitoConIvaMista == null
    ? t("IVA {aliquota}%", { aliquota: vatRate.toLocaleString(intlCampo(), { maximumFractionDigits: 2 }) })
    : t("IVA mista 10% e 22%");
  const payments = paymentOverview(props.cashTotalGross, props.collectedGross, props.installments);
  const paymentReady = !props.installmentsLoading && !props.installmentsError;

  const realeHint = error
    ? t("Costi non disponibili")
    : loading
      ? t("Caricamento costi…")
      : quality.status === "ready" ? t("Sui costi registrati") : quality.issues[0]?.label ?? quality.label;
  const budgetCompleto = previstoReady && !!numeri.previsto && !previsto.senzaFaseIncompleto && previsto.lavorazioniSenzaPrevisto === 0;
  const fine = budgetCompleto && realeReady ? numeri.aFinire : null;
  const spesoPct = fine?.spesoPct ?? 0;
  const scarto = budgetCompleto ? numeri.scostamento : null;
  // 18/12/2026: un subappalto firmato è costo certo anche a maturato zero. Se porta i costi oltre
  // il previsto, o se il previsto è incompleto, il margine previsto da solo promette troppo: sotto
  // si scrive dove si arriva a fine lavori («al massimo» quando manca il budget di qualche lavorazione).
  const fineConSubappalti = costiReady && previstoReady && ricavo > 0 && numeri.aFinire && numeri.aFinire.impegniNonMaturati > 0.005 ? numeri.aFinire : null;
  const avvisoFine = fineConSubappalti && (!budgetCompleto || fineConSubappalti.oltrePrevisto) ? fineConSubappalti : null;
  const scartoFatture = canViewAmounts ? scartoDocumenti(props.fatture) : null;
  const saldo = !scartoFatture && quadro && paymentReady && canViewAmounts ? saldoCassa(props.collectedGross, quadro.pagato) : null;
  const confronto = realeReady && canViewAmounts && canViewCosts && distinzioneDisponibile
    ? confrontoSal(props.salConfermato ?? null, actual.costs, impegno) : null;
  const finaleVerificabile = quality.status === "ready" && impegno === 0 &&
    actual.revenue > 0 && props.salConfermato != null &&
    Math.round(props.salConfermato * 100) === Math.round(actual.revenue * 100);
  const costiHint = !costiReady
    ? realeHint
    : numeri.reale.costi === 0 ? t("Nessun costo registrato")
    : !fine || scarto == null
      ? t("Sui costi registrati")
    : scarto > 0.5
      ? t("Oltre il previsto di {importo}", { importo: formatCurrency(scarto) })
      : t(conImpegni ? "Coperto da costi e impegni il {percentuale}% del previsto · restano {importo}" : "Speso il {percentuale}% del previsto · restano {importo}", { percentuale: spesoPct, importo: formatCurrency(fine.residuo) });
  const previstoHint = !previstoReady
    ? previsto.isError ? t("Lavorazioni non disponibili") : t("Caricamento lavorazioni…")
    : !numeri.previsto
      ? t("Nessuna lavorazione ha un costo previsto")
      : previsto.senzaFaseIncompleto ? t("Voci senza fase da completare")
      : numeri.previsto.lavorazioniSenzaPrevisto > 0
        ? t("Budget incompleto · {n} di {totale} lavorazioni da verificare", { n: numeri.previsto.lavorazioniSenzaPrevisto, totale: previsto.lavorazioni })
        : t("Dalle lavorazioni e dalle provvigioni");
  const margineIgnoto = !budgetCompleto || !costiReady || ricavo <= 0;
  const toneMargine = (m: number, parziale: boolean) => (m < 0 ? "text-red-700 dark:text-red-300" : parziale ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300");

  // Ogni riga è indipendente dai permessi sulle altre.
  const perRiga = (canViewAmounts ? 1 : 0) + (canViewMargins ? 2 : 0);
  const colonne = perRiga === 3
    ? "grid-cols-1 sm:grid-cols-[6.5rem_repeat(3,minmax(0,1fr))]"
    : perRiga === 2 ? "grid-cols-2 sm:grid-cols-[6.5rem_repeat(2,minmax(0,1fr))]" : "grid-cols-1 sm:grid-cols-[6.5rem_minmax(0,1fr)]";

  return (
    <section aria-label={t("Riepilogo economico commessa")} className="commessa-financial-overview overflow-hidden rounded-2xl eic-riepilogo dark:bg-card px-3 py-2.5 max-sm:p-2">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t("La commessa in numeri")}</h2>
        <div className="flex flex-wrap items-center gap-2">
        {props.onOpenStatement && canViewAmounts && canViewMargins && canViewCosts && <button type="button" onClick={props.onOpenStatement} aria-haspopup="dialog" className="rounded-md border border-slate-300 dark:border-white/30 px-3 py-1 text-xs font-medium hover:bg-orange-50 dark:hover:bg-white/10">{t("Conto economico")}</button>}
        {canViewAmounts && canViewMargins && <div className="flex items-center gap-1 rounded-md bg-slate-100 dark:bg-black/20 p-0.5">
          {[false,true].map(v=><button key={String(v)} type="button" aria-pressed={mostraCassa === v}
            onClick={()=>setCassa(v)} className="rounded px-3 py-1 text-xs font-medium text-muted-foreground aria-pressed:bg-orange-50 dark:aria-pressed:bg-orange-500/15 aria-pressed:text-orange-700 dark:aria-pressed:text-orange-300">
            {v ? t("Cassa") : t("Economia")}{v && !!scartoFatture && <span className="ml-1 text-orange-700 dark:text-orange-300" aria-label={t("Da riconciliare")}>!</span>}
          </button>)}
        </div>}
        </div>
      </div>
      <div role="table" aria-label={mostraCassa ? t("Fatture e cassa") : t("Previsto e reale")} className="grid gap-1.5">
        {!mostraCassa ? <>
        <div className={`hidden sm:grid gap-2 text-[11px] uppercase tracking-wide text-muted-foreground ${colonne}`} aria-hidden="true">
          <span />
          {canViewAmounts && <span className="px-2.5">{t("Ricavi")}</span>}
          {canViewMargins && <><span className="px-2.5">{t("Costi")}</span><span className="px-2.5">{t("Margine")}</span></>}
        </div>
        <div role="row" className={`grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={t("Previsto")} sotto={t("Imponibile")} />
          {canViewAmounts && (
            <Cella label={t("Contratto")} value={formatCurrency(ricavo)} hint={`${t("IVA inclusa {importo}", { importo: formatCurrency(grossAmount) })} · ${etichettaIva}${Math.abs(actual.approvedVariations) > 0.005 ? ` · ${t("varianti {segno}{importo}", { segno: actual.approvedVariations > 0 ? "+" : "−", importo: formatCurrency(Math.abs(actual.approvedVariations)) })}` : ""}`} onClick={props.onOpenPayments} />
          )}
          {canViewMargins && <>
            <Cella label={t("Costo previsto")} value={budgetCompleto && numeri.previsto ? formatCurrency(numeri.previsto.costo) : "—"} hint={previstoHint} onClick={props.onOpenBudget ?? props.onOpenEconomics} />
            <Cella
              label={t("Margine previsto")}
              value={previstoReady && numeri.previsto && !margineIgnoto ? formatCurrency(numeri.previsto.margine) : "—"}
              aside={previstoReady && numeri.previsto && !margineIgnoto ? pctTesto(numeri.previsto.marginePct) : undefined}
              hint={avvisoFine
                ? `${t("Contati {importo} di subappalti a contratto non ancora maturati", { importo: formatCurrency(avvisoFine.impegniNonMaturati) })}${budgetCompleto ? "" : ` · ${t("Completa il budget nelle lavorazioni")}`}`
                : previstoReady && numeri.previsto && !margineIgnoto ? t("Se i costi restano quelli previsti") : budgetCompleto ? t("Verifica i dati economici") : t("Completa il budget nelle lavorazioni")}
              evidenza={avvisoFine
                ? t(budgetCompleto ? "A fine lavori ≈ {importo} · {percentuale}" : "A fine lavori al massimo {importo} · {percentuale}", { importo: formatCurrency(avvisoFine.margine), percentuale: pctTesto(avvisoFine.marginePct) })
                : undefined}
              evidenzaTono={avvisoFine && avvisoFine.margine < 0 ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300"}
              evidenzaSempre
              tone={previstoReady && numeri.previsto && !margineIgnoto ? toneMargine(numeri.previsto.margine, numeri.previsto.lavorazioniSenzaPrevisto > 0 || !!avvisoFine) : "text-[color:var(--blu)]"}
              onClick={avvisoFine ? props.onOpenEconomics : !budgetCompleto && props.onOpenBudget ? props.onOpenBudget : props.onOpenEconomics}
            />
          </>}
        </div>

        <div role="row" className={`grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={props.chiusa ? t("Consuntivo") : t("Reale")} sotto={t("Imponibile")} />
          {canViewAmounts && <Cella label={t("Ultimo SAL confermato")} value={props.salConfermato != null ? formatCurrency(props.salConfermato) : "—"}
            hint={props.rateSal ? t("Rate SAL · incassato {incassato} · residuo {residuo}", {incassato:formatCurrency(props.rateSal.incassato),residuo:formatCurrency(props.rateSal.residuo)}) : t("Cumulativo approvato o firmato")} onClick={props.onOpenSal ?? props.onOpenPayments} apri />}
            <Cella
              label={distinzioneDisponibile ? t("Costi registrati") : t("Costi e impegni")}
              value={costiReady && (!distinzioneDisponibile || impegno <= actual.costs || !conImpegni) ? formatCurrency(distinzioneDisponibile ? actual.costs - impegno : actual.costs) : "—"}
              hint={distinzioneDisponibile && conImpegni && impegno > actual.costs ? t("Impegni da riconciliare") : costiHint}
              progresso={fine ? Math.min(100, spesoPct) : undefined}
              progressoNome={conImpegni ? t("Previsto coperto da costi e impegni") : t("Previsto già speso")}
              progressoColore={fine ? (spesoPct > 100 ? "bg-red-400" : spesoPct > 90 ? "bg-amber-400" : "bg-sky-400") : undefined}
              onClick={props.onOpenEconomics}
            />
            <Cella label={props.chiusa ? t("Margine finale") : t("Margine su SAL")} value={confronto && (!props.chiusa || finaleVerificabile) ? formatCurrency(confronto.margine) : "—"}
              aside={confronto && (!props.chiusa || finaleVerificabile) ? pctTesto(confronto.pct) : undefined}
              hint={props.chiusa && !finaleVerificabile ? t("Verifica SAL finale e costi") : !realeReady ? realeHint : !confronto ? t("Verifica SAL e costi") : quality.status === "partial" ? t("Dati parziali · SAL meno costi registrati") : t("SAL meno costi registrati, esclusi ordini aperti")}
              tone={confronto ? toneMargine(confronto.margine, quality.status === "partial") : "text-[color:var(--blu)]"}
              onClick={props.onOpenEconomics}/>
        </div>
        </> : <>
        {canViewAmounts && (canViewMargins || props.fatture) && <div role="row" className={`grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={t("Cliente")} sotto={t("IVA inclusa")} />
          {canViewMargins && <Cella label={t("Contratto")} value={formatCurrency(grossAmount)} hint={t("Imponibile {importo}",{importo:formatCurrency(totalAmount)})} onClick={props.onOpenPayments}/>}
          <Cella label={t("Fatturato")} value={props.fatture?.fatturato != null ? formatCurrency(props.fatture.fatturato) : "—"}
            hint={props.fatture?.incassato != null ? t("Incassato su fatture {importo}", {importo:formatCurrency(props.fatture.incassato)}) : t("Fatture collegate")} onClick={props.onOpenPayments}/>
          {canViewMargins && <Cella label={t("Da incassare su fatture")} value={props.fatture?.residuo != null ? formatCurrency(props.fatture.residuo) : "—"}
            hint={t("Esclude il contratto ancora da fatturare")} onClick={props.onOpenPayments}/>}
        </div>}
        {(canViewAmounts || canViewCosts) && <div role="row" className={`grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={t("Cassa")} sotto={t("IVA inclusa")} />
          {canViewAmounts && (
            <Cella
              label={t("Incassato")}
              value={paymentReady ? formatCurrency(props.collectedGross) : props.installmentsError ? t("Non disponibile") : "…"}
              aside={scartoFatture ? (pianoQuadrato(props.fatture, props.collectedGross) ? t("Da piano rate · da riconciliare") : t("Da riconciliare")) : paymentReady ? t(payments.status) : undefined}
              hint={scartoFatture ? t("Scarto documenti {importo} · verifica note di credito e incassi", {importo:formatCurrency(scartoFatture)}) : !paymentReady ? "" : payments.excess > 0.01
                ? t("Eccedenza {importo}", { importo: formatCurrency(payments.excess) })
                : payments.remaining <= 0.01 && props.cashTotalGross > 0
                  ? t("Tutto incassato")
                  : `${t("Residuo contratto {importo}", { importo: formatCurrency(payments.remaining) })}${payments.nextDate ? ` · ${t(payments.overdue ? "scaduta il {data}" : "prossima {data}", { data: format(parseISO(payments.nextDate), "d MMM", { locale: dateFnsCampo() }) })}` : ""}`}
              tone={payments.overdue || payments.excess > 0.01 ? "text-red-700 dark:text-red-300" : payments.status === "Saldato" ? "text-emerald-700 dark:text-emerald-300" : "text-[color:var(--blu)]"}
              progresso={paymentReady && !scartoFatture ? payments.percent : undefined}
              progressoNome={t("Percentuale incassata")}
              progressoColore={payments.overdue ? "bg-amber-400" : "bg-emerald-400"}
              onClick={props.onOpenPayments}
              apri
            />
          )}
          {canViewCosts && canViewMargins && <>
            <Cella label={t("Pagato")} value={quadro ? formatCurrency(quadro.pagato) : "—"}
              hint={quadro ? t("Da pagare {importo}", {importo:formatCurrency(quadro.daPagare)}) : t("Pagamenti da verificare")}
              evidenza={quadro && quadro.pagamentoScaduto > 0 ? t("Scaduto {importo}",{importo:formatCurrency(quadro.pagamentoScaduto)}) : undefined}
              onClick={props.onOpenCosts ?? props.onOpenEconomics} apri />
            {canViewAmounts && <Cella label={t("Saldo di cassa")} value={saldo == null ? "—" : formatCurrency(saldo)}
              tone={saldo == null ? "text-foreground" : saldo < 0 ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}
              hint={saldo == null ? t("Verifica incassi e pagamenti") : saldo < 0 ? t("Uscite superiori agli incassi") : t("Incassato meno pagato")} onClick={props.onOpenPayments}/>}
          </>}
        </div>}
        </>}
      </div>
      {!mostraCassa && conImpegni && distinzioneDisponibile && <button className="mt-1 text-xs text-muted-foreground underline" type="button" onClick={props.onOpenOrders ?? props.onOpenCosts ?? props.onOpenEconomics}>{t("Ordini aperti · imponibile {importo}", {importo:formatCurrency(impegno)})}</button>}
    </section>
  );
}


function Etichetta({ titolo, sotto }: { titolo: string; sotto: string }) {
  return (
    <div role="rowheader" className="col-span-full flex items-center gap-2 px-1 sm:col-span-1 sm:col-start-1 sm:flex-col sm:items-start sm:justify-center sm:gap-0">
      <span className="text-sm font-semibold text-foreground">{titolo}</span>
      <span className="text-[11px] text-muted-foreground">{sotto}</span>
    </div>
  );
}

function Cella({ label, value, aside, hint, dettaglio, tone = "text-[color:var(--blu)]", evidenza, evidenzaTitolo, evidenzaTono = "text-orange-700 dark:text-orange-300", evidenzaSempre, progresso, progressoNome, progressoColore = "bg-emerald-400", onClick, apri }: {
  label: string; value: string; aside?: string; hint: string; dettaglio?: string; tone?: string;
  evidenza?: string; evidenzaTitolo?: string; evidenzaTono?: string;
  /** L'evidenza resta anche su telefono: è un avviso, non un dettaglio. */
  evidenzaSempre?: boolean;
  progresso?: number; progressoNome?: string; progressoColore?: string;
  onClick: () => void; apri?: boolean;
}) {
  const t = useT();
  return (
    <button type="button" role="cell" onClick={onClick} aria-label={t("Apri dettagli: {voce}", { voce: label })}
      className="commessa-summary-card flex flex-col justify-start min-w-0 rounded-xl border border-slate-200 dark:border-white/15 bg-slate-50/70 dark:bg-white/5 px-2.5 py-1.5 text-left  transition-colors hover:bg-orange-50/60 dark:hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-300 focus-visible:ring-offset-2 focus-visible:ring-offset-background max-sm:flex-row max-sm:flex-wrap max-sm:items-baseline max-sm:gap-x-2 max-sm:rounded-lg max-sm:px-2 max-sm:py-1">
      <span className="flex w-full items-center gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground max-sm:mr-auto max-sm:w-auto max-sm:text-[11px] max-sm:normal-case max-sm:tracking-normal max-sm:leading-tight">
        {label}{apri && <ArrowUpRight className="ml-auto h-3.5 w-3.5 max-sm:hidden" aria-hidden />}
      </span>
      <span className="mt-0.5 flex flex-wrap items-baseline gap-x-2 max-sm:mt-0 max-sm:justify-end">
        <span className={`commessa-summary-value text-base font-bold leading-tight tabular-nums max-sm:text-[14px] break-words ${tone}`}>{value}</span>
        {aside && <span className={`text-xs font-semibold tabular-nums max-sm:text-[11px] ${tone}`}>{aside}</span>}
      </span>
      {evidenza && <span title={evidenzaTitolo} className={`mt-1 block max-sm:mt-0 max-sm:w-full text-xs font-semibold tabular-nums ${evidenzaTono} ${evidenzaSempre ? "" : "max-sm:hidden"}`}>{evidenza}</span>}
      {progresso !== undefined && (
        <span role="progressbar" aria-label={progressoNome} aria-valuenow={Math.round(progresso)} aria-valuemin={0} aria-valuemax={100}
          className="mt-1.5 block h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-white/15 max-sm:mt-1 max-sm:w-full">
          <span className={`block h-full rounded-full ${progressoColore}`} style={{ width: `${progresso}%` }} />
        </span>
      )}
      {hint && <span className="commessa-summary-note mt-1 block text-[11px] leading-snug text-muted-foreground max-sm:mt-0 max-sm:w-full">{hint}</span>}
      {dettaglio && <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground tabular-nums max-sm:hidden">{dettaglio}</span>}
    </button>
  );
}
