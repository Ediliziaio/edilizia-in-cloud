import { StimaManodopera } from "./StimaManodopera";
import { CostoPreventivoOrigine } from "./CostoPreventivoOrigine";
import { ProiezioneCommessa, type ContestoProiezione } from "./ProiezioneCommessa";
import { ImportiClienteCommessa } from "./ImportiClienteCommessa";
import { importiClienteCommessa } from "@/lib/orders/importiClienteCommessa";
import { Button } from "@/components/ui/button";
import { ConsumiAcquisti } from "./ConsumiAcquisti";
import { AttesaConto, VistaConto, type Lettura } from "./LetturaConto";
import { useAffidabilitaConto } from "@/hooks/useAffidabilitaConto";
import { useMerceDaFatturare } from "@/hooks/useMerceDaFatturare";
import { costiRegistrati, maturatoMenoCosti } from "@/lib/orders/baseMargine";
import { type ModalitaCostoFinanziaria } from "@/lib/finanziamenti/costoFinanziaria";
import { useState } from "react";
import { RefreshCw, Banknote, Calculator, ChevronRight, ClipboardCheck, CreditCard, FileText, Hourglass, ReceiptEuro, Scale, Table2, TrendingUp, type LucideIcon } from "lucide-react";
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
import { VisteElenco } from "@/components/orders/BarraElenco";
import { PannelloNumeri, NotaRiquadro, RiquadroNumero, usePannelloRidotto, type ColoreCerchio, type DatiCerchio, type Vuoto } from "@/components/orders/RiquadroNumero";

/** «Con IVA / Senza IVA» in Economia: resta com'era l'ultima volta su questo dispositivo. */
const CHIAVE_IVA = "commessa-numeri-con-iva";
const leggiConIva = () => { try { return localStorage.getItem(CHIAVE_IVA) === "1"; } catch { return false; } };

interface Props {
  salIvato?: number | null;
  leggiConsumi?: boolean;
  proiezione?: ContestoProiezione;
  andamento?: boolean;
  avanzamentoPct?: number | null;
  letturaConto?: Lettura;
  onOpenStatement?: () => void;
  /** Porta dove si scrive l'importo della commessa. Assente per chi non può modificarla. */
  onSetAmount?: () => void;
  /** Chi guarda può completare il budget: il dato che manca si propone, altrimenti si dice e basta. */
  puoCompletare?: boolean;
  /** Letti e assenti: solo allora si può dire «Nessun SAL» o «Nessuna fattura collegata». */
  salAssenti?: boolean;
  fattureAssenti?: boolean;
  /** Fuori dalla Panoramica: una riga sola, che si apre con un clic. */
  suUnaRiga?: boolean;
  chiusa?: boolean;
  quadro?: { pagato: number; daPagare: number; pagamentoScaduto: number } | null;
  fatture?: { fatturato: number | null; residuo: number | null; incassato: number | null } | null;
  rateSal?: {incassato:number; residuo:number} | null;
  salConfermato?: number | null;
  /** Commessa chiusa senza SAL e fatturata per intero: il margine finale si calcola sul contratto. */
  fatturataPerIntero?: boolean;
  /**
   * Contratti di subappalto firmati e non ancora maturati, senza IVA (subappaltiNonMaturati sul
   * quadro dei pagamenti che la pagina ha già caricato). null = non ancora noto.
   */
  subappaltiNonMaturati?: number | null;
  onOpenOrders?: () => void;
  onOpenCosts?: () => void;
  onOpenSal?: () => void;
  origineBudget?: { azienda: string; preventivo: string; ambito: string };
  onOpenLabor?: () => void;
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
const quota = (parte: number | null | undefined, totale: number | null | undefined) =>
  parte != null && totale != null && totale > 0 ? (parte / totale) * 100 : null;
/** Il cerchio di un margine: la percentuale esatta dentro, rosso in perdita, ambra se i dati sono parziali. */
const cerchioMargine = (nome: string, pct: number | null | undefined, parziale: boolean): DatiCerchio => ({
  nome, valore: pct ?? null, testo: pct == null ? undefined : pctTesto(pct), colore: pct != null && pct < 0 ? "rosso" : parziale ? "ambra" : "verde",
});

export function OrderFinancialOverview(props: Props) {
  return props.letturaConto && props.canViewAmounts && props.canViewCosts && props.canViewMargins
    ? <ContoVerificato key={JSON.stringify([props.orderId, props.letturaConto.ambitoEconomico, props.andamento])} {...props} /> : <Numeri {...props} />;
}

function ContoVerificato(props: Props) {
  const merce = useMerceDaFatturare(props.letturaConto?.foto ? undefined : props.orderId, props.letturaConto?.ambitoEconomico);
  const controlli = useAffidabilitaConto(props.orderId);
  return <Numeri {...props} merce={props.letturaConto?.foto?.merce ?? merce.data} controlli={controlli} />;
}

function Numeri(props: Props & {
  merce?: ReturnType<typeof useMerceDaFatturare>["data"];
  controlli?: ReturnType<typeof useAffidabilitaConto>;
}) {
  const t = useT();
  const { totalAmount, vatRate, items, canViewAmounts, canViewMargins } = props;
  const [consumi, mostraConsumi] = useState(false);
  const [cassa, setCassa] = useState(false);
  const [ivaScelta, setIvaScelta] = useState(leggiConIva);
  const cambiaIva = (v: boolean) => { setIvaScelta(v); try { localStorage.setItem(CHIAVE_IVA, v ? "1" : "0"); } catch { /* senza memoria vale per questa pagina */ } };
  const conIva = ivaScelta && canViewAmounts;
  const mostraCassa = canViewAmounts && (cassa || !canViewMargins);
  const canViewCosts = props.canViewCosts ?? canViewMargins;
  const ambito = props.letturaConto?.ambitoEconomico;
  const contesto: [string?, Lettura["foto"]?] = ambito ? [ambito, props.letturaConto?.foto] : [];
  const { aggiornatoIl, actual, quality, isPending, isError } = useOrderEconomicsBase(props.orderId, totalAmount, items, canViewMargins, ...contesto);
  const impegni = useImpegniAcquisti(props.orderId, canViewMargins && canViewCosts, ambito, props.letturaConto?.foto?.acquisti);
  const impegno = impegni.data?.impegno ?? 0;
  const conImpegni = impegno > 0.005;
  const distinzioneDisponibile = canViewCosts && impegni.isSuccess;
  const previsto = useCostoPrevistoCommessa(props.orderId, canViewMargins);
  const quadro = canViewCosts ? props.quadro : null;
  if (!canViewAmounts && !canViewMargins) return null;

  // La quadratura di cassa e la disponibilità delle stime cambiano durante le
  // riletture. Solo identità, permessi e commessa devono azzerare la vista.
  const chiaveVista = JSON.stringify([props.letturaConto?.ambitoEconomico, props.orderId, props.leggiConsumi, canViewAmounts, canViewMargins, canViewCosts]);
  if (props.letturaConto && props.letturaConto.stato !== "pronto") {
    const avviso = <AttesaConto lettura={props.letturaConto} />;
    return props.letturaConto.stato === "attesa" ? <VistaConto key={chiaveVista} attesa>{avviso}</VistaConto> : avviso;
  }
  const registrati = costiRegistrati(actual.costs, actual.purchases, impegni.data);
  if (props.controlli && impegni.isSuccess && registrati == null && !isPending && !isError) return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border p-4 text-sm">
      {t("Impegni da riconciliare")}
      <button type="button" className="min-h-10 underline" onClick={props.onOpenOrders}>{t("Acquisti")}</button>
      <button type="button" className="min-h-10 underline" onClick={() => void props.letturaConto?.aggiorna()}>{t("Aggiorna")}</button>
    </div>
  );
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
  // Con IVA cambiano solo gli importi del cliente: contratto e SAL. Costi e margini restano senza, come nei conti.
  // Con l'IVA mista il SAL prende l'aliquota media del contratto, come in Fatture e incassi, e lo dice.
  const importi = importiClienteCommessa({ pattuito: totalAmount, salIvato: props.salIvato, aliquota: vatRate, lordoMisto: props.totalePattuitoConIvaMista }, ricavo, props.salConfermato);
  const contrattoConIva = importi.contratto?.lordo;
  const contrattoLordo = conIva && contrattoConIva != null;
  const salLordo = conIva && importi.sal?.lordo != null;
  const imposta = (v: number | null | undefined) => v == null ? undefined : `${t("IVA")} ${formatCurrency(v)}`;
  const alternativaSal = !importi.sal || importi.sal.lordo == null ? undefined :
    `${salLordo ? t("Imponibile") : t("Con IVA")} ${!salLordo && importi.sal.media ? "≈ " : ""}${formatCurrency(salLordo ? importi.sal.netto : importi.sal.lordo)}`;
  const payments = paymentOverview(props.cashTotalGross, props.collectedGross, props.installments);
  const paymentReady = !props.installmentsLoading && !props.installmentsError;

  const realeHint = error
    ? t("Costi non disponibili")
    : loading
      ? t("Caricamento costi…")
      : quality.status === "ready" ? t("Sui costi registrati") : quality.issues[0]?.label ?? quality.label;
  const n = previsto.senzaBudgetPersonale;
  const manodopera = n == null
    ? quality.issues.find(i => i.code === "labor_without_budget")?.label
    : n > 0 ? t(n === 1 ? "1 assegnazione di manodopera senza costo previsto" : "{n} assegnazioni di manodopera senza costo previsto", { n }) : null;
  const verificaFasi = props.controlli?.esito?.controlli.find(c => c.codice === "lavorazioni_senza_previsto");
  const budgetCompleto = !manodopera && !verificaFasi && previstoReady && !!numeri.previsto && !previsto.senzaFaseIncompleto && previsto.lavorazioniSenzaPrevisto === 0;
  const fine = budgetCompleto && realeReady ? numeri.aFinire : null;
  // «Costi registrati» parla solo di costi registrati: gli ordini aperti si leggono in testata, con la loro cifra.
  // Prima il cerchio li contava e la stessa cifra diceva 70% qui e 64% nelle altre schede (23/12/2026).
  const soloRegistrati = distinzioneDisponibile && impegno <= actual.costs;
  const speso = soloRegistrati ? actual.costs - impegno : actual.costs;
  const spesoPct = fine && numeri.previsto ? Math.round((speso / numeri.previsto.costo) * 100) : 0;
  const scarto = budgetCompleto ? numeri.scostamento : null;
  // 18/12/2026: un subappalto firmato è costo certo anche a maturato zero. Se porta i costi oltre
  // il previsto, o se il previsto è incompleto, il margine previsto da solo promette troppo: sotto
  // si scrive dove si arriva a fine lavori («al massimo» quando manca il budget di qualche lavorazione).
  const fineConSubappalti = costiReady && previstoReady && ricavo > 0 && numeri.aFinire && numeri.aFinire.impegniNonMaturati > 0.005 ? numeri.aFinire : null;
  const avvisoFine = fineConSubappalti && (!budgetCompleto || fineConSubappalti.oltrePrevisto) ? fineConSubappalti : null;
  const scartoFatture = canViewAmounts ? scartoDocumenti(props.fatture) : null;
  const saldo = !scartoFatture && quadro && paymentReady && canViewAmounts ? saldoCassa(props.collectedGross, quadro.pagato) : null;
  const baseMargine = props.salConfermato ?? (props.chiusa && props.fatturataPerIntero && actual.revenue > 0 ? actual.revenue : null);
  const confronto = realeReady && canViewAmounts && canViewCosts && distinzioneDisponibile
    ? confrontoSal(baseMargine, actual.costs, impegno) : null;
  const m = props.merce;
  const verifiche = props.controlli;
  const daVerificare = !!verifiche && (!m || m.bolle > 0 || m.bolleFuori > 0 || m.righeSenzaValore > 0 ||
    verifiche.parziale || verifiche.isError || verifiche.isLoading || !verifiche.esito ||
    verifiche.esito.nonControllati.length > 0 || verifiche.esito.controlli.some(c => c.gravita === "margine" || c.codice === "oda_ricevuti_senza_fattura"));
  const stima = realeReady && registrati != null ? maturatoMenoCosti({ contratto: actual.revenue,
    costi: registrati, avanzamentoPct: props.avanzamentoPct }) : null;
  const finaleVerificabile = !daVerificare && (!verifiche || props.subappaltiNonMaturati === 0) && quality.status === "ready" && impegno === 0 &&
    actual.revenue > 0 && baseMargine != null &&
    Math.round(baseMargine * 100) === Math.round(actual.revenue * 100);
  const blocco = verifiche?.esito?.controlli.find(c => c.gravita === "margine" || c.codice === "oda_ricevuti_senza_fattura");
  const motivoFinale = !costiReady ? realeHint
    : blocco ? t(blocco.frase, blocco.parametri)
    : m && (m.bolle > 0 || m.bolleFuori > 0 || m.righeSenzaValore > 0) ? t("DDT da verificare · importi non sommati")
    : conImpegni && distinzioneDisponibile ? t("Ordini aperti · imponibile {importo}", { importo: formatCurrency(impegno) })
    : props.subappaltiNonMaturati && props.subappaltiNonMaturati > 0 && canViewCosts
      ? t("Contati {importo} di subappalti a contratto non ancora maturati", { importo: formatCurrency(props.subappaltiNonMaturati) })
    : quality.issues[0]?.label ?? t("Verifica SAL finale e costi");
  const costiHint = !costiReady
    ? realeHint
    : numeri.reale.costi === 0 ? t("Nessun costo registrato")
    : !fine || scarto == null
      ? t("Sui costi registrati")
    : scarto > 0.5
      ? t("Oltre il previsto di {importo}", { importo: formatCurrency(scarto) })
      : t(conImpegni && !soloRegistrati ? "Coperto da costi e impegni il {percentuale}% del previsto · restano {importo}" : "Speso il {percentuale}% del previsto · restano {importo}",
        { percentuale: spesoPct, importo: formatCurrency(fine.residuo + (actual.costs - speso)) });
  const previstoHint = !previstoReady
    ? previsto.isError ? t("Lavorazioni non disponibili") : t("Caricamento lavorazioni…")
    : !numeri.previsto
      ? t("Nessuna lavorazione ha un costo previsto")
      : previsto.senzaFaseIncompleto ? t("Voci senza fase da completare")
      : numeri.previsto.lavorazioniSenzaPrevisto > 0
        ? t("Budget incompleto · {n} di {totale} lavorazioni da verificare", { n: numeri.previsto.lavorazioniSenzaPrevisto, totale: previsto.lavorazioni })
        : manodopera ? t("Manodopera senza costo previsto")
        : verificaFasi ? t("Lavorazioni da verificare") : t("Dalle lavorazioni e dalle provvigioni");
  const margineIgnoto = !budgetCompleto || !costiReady || ricavo <= 0;
  const toneMargine = (m: number, parziale: boolean) => (m < 0 ? "text-red-700 dark:text-red-300" : parziale ? "text-amber-700 dark:text-amber-300" : "text-emerald-700 dark:text-emerald-300");

  // I cerchi: solo parti di un intero. Un importo che manca lascia il cerchio vuoto, mai uno zero.
  const delContratto = t("% del contratto");
  const conQuota = (pct: number | null, nota: string) => pct == null ? nota : t("{perc} del contratto", { perc: `${Math.round(pct)}%` });
  const costoSulContratto = canViewAmounts && budgetCompleto && numeri.previsto ? quota(numeri.previsto.costo, ricavo) : null;
  const salSulContratto = quota(props.salConfermato, ricavo);
  const fatturatoSulContratto = quota(props.fatture?.fatturato, grossAmount);
  // Il colore guarda anche gli ordini aperti: sono soldi già impegnati.
  const coloreSpeso: ColoreCerchio = (fine?.spesoPct ?? 0) > 100 ? "rosso" : (fine?.spesoPct ?? 0) > 90 ? "ambra" : "blu";
  const margineSalVisibile = !!confronto && (!props.chiusa || finaleVerificabile);
  const marginePrevistoVisibile = previstoReady && !!numeri.previsto && !margineIgnoto;

  // Un dato che manca non è un trattino: se chi guarda può metterlo si legge cosa fare, se dipende da altri
  // numeri si legge che è da calcolare. Il trattino resta solo finché si carica o se la lettura fallisce.
  const daCalcolare: Vuoto = { testo: t("Da calcolare") };
  const senzaImporto: Vuoto | undefined = ricavo <= 0 ? { testo: t("Importo da definire"), daFare: !!props.onSetAmount } : undefined;
  const parziale = previstoReady && costiReady && canViewCosts && !budgetCompleto && numeri.previsto
    ? t("{importo} · Parziale", { importo: formatCurrency(numeri.previsto.costo) }) : null;
  const senzaBudget: Vuoto | undefined = previstoReady && !budgetCompleto && !parziale ? { testo: props.puoCompletare ? t("Completa il budget") : t("Da completare"), daFare: props.puoCompletare } : undefined;
  const senzaMargine = previstoReady && costiReady && (!numeri.previsto || margineIgnoto) ? daCalcolare : undefined;
  const senzaSal: Vuoto | undefined = props.salConfermato == null && props.salAssenti ? { testo: t("Nessun SAL") } : undefined;
  const senzaMargineSal = costiReady && distinzioneDisponibile && !(confronto && margineSalVisibile) ? daCalcolare : undefined;
  const senzaFatture: Vuoto | undefined = !props.fatture && props.fattureAssenti ? { testo: t("Nessuna fattura") } : undefined;

  // Ogni riga è indipendente dai permessi sulle altre.
  const perRiga = (canViewAmounts ? 1 : 0) + (canViewMargins ? 2 : 0);
  const colonne = perRiga === 3
    ? "grid-cols-1 sm:grid-cols-[6.5rem_repeat(3,minmax(0,1fr))]"
    : perRiga === 2 ? "grid-cols-2 sm:grid-cols-[6.5rem_repeat(2,minmax(0,1fr))]" : "grid-cols-1 sm:grid-cols-[6.5rem_minmax(0,1fr)]";

  const andamento = props.andamento && verifiche && !mostraCassa;
  const maturato = andamento && (
      <ImportiClienteCommessa importi={props.suUnaRiga ? importi : { contratto: null, sal: null }}>
        {stima != null && <RiquadroNumero icona={TrendingUp} label={t("Margine stimato sul lavoro eseguito")}
          tono={toneMargine(stima, daVerificare || quality.status !== "ready")} value={formatCurrency(stima)} aside={t("Senza IVA")}>
          <NotaRiquadro>{t("Contratto")} {formatCurrency(actual.revenue)} × {percentualeSincera(props.avanzamentoPct!)}% − {t("Costi registrati")} {formatCurrency(registrati!)}</NotaRiquadro>
        </RiquadroNumero>}
      </ImportiClienteCommessa>
  );
  const azioni = andamento && (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs max-sm:w-full">
        {!!aggiornatoIl && <time className="mr-auto px-1 text-muted-foreground" dateTime={new Date(aggiornatoIl).toISOString()}>{t("Ultimo aggiornamento")} · {new Date(aggiornatoIl).toLocaleString(intlCampo(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>}
        {conImpegni && <Button type="button" size="sm" variant="ghost" className="h-auto min-h-9 max-w-full whitespace-normal text-xs sm:hidden" onClick={props.onOpenOrders ?? props.onOpenEconomics}>{t("Ordini aperti · imponibile {importo}", { importo: formatCurrency(impegno) })}</Button>}
        <Button type="button" size="sm" variant="outline" className="h-9 text-xs sm:hidden" onClick={props.onOpenStatement ?? props.onOpenEconomics}><Table2 aria-hidden="true" />{t("Conto economico")}</Button>
        <Button type="button" size="sm" variant="ghost" className="h-9 text-xs" onClick={() => void props.letturaConto?.aggiorna()}><RefreshCw aria-hidden="true" />{t("Aggiorna")}</Button>
      </div>
  );
  const altreAnomalie = quality.issues.filter(i => i.code !== "labor_without_budget");
  const verificaBudget = previstoReady && costiReady && !budgetCompleto;
  const dettaglioFasi = verificaFasi || previsto.lavorazioniSenzaPrevisto > 0 || previsto.senzaFaseIncompleto || !numeri.previsto;
  const dettagli = andamento && verifiche && (
    <section aria-label={t("Importi")} className="border-t text-xs">
      <div className="space-y-2 pt-2">{maturato}{azioni}</div>
      {verificaBudget && <details className="mt-1 rounded-lg border border-amber-200 bg-amber-50/60 px-3 text-xs dark:border-amber-800 dark:bg-amber-950/20">
        <summary className="cursor-pointer py-3 font-semibold text-amber-900 dark:text-amber-200">
          {t("Budget da completare")} · {t("Verifica dati")}
        </summary>
        <div className="space-y-2 pb-2">
          {previsto.previsto && <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums">
            {([["Materiali", previsto.previsto.materiali], ["Manodopera", previsto.previsto.manodopera], ["Ditte", previsto.previsto.ditte], ["Provvigioni", actual.commissions]] as const)
              .map(([nome, valore]) => valore > 0 && <span key={nome}>{t(nome)} <strong>{formatCurrency(valore)}</strong></span>)}
          </div>}
          {props.origineBudget && <CostoPreventivoOrigine {...props.origineBudget} lavori={previsto.costo} />}
          {dettaglioFasi && <div className="border-t pt-2">
            <strong>{verificaFasi ? t(verificaFasi.frase, verificaFasi.parametri) : previstoHint}</strong>
            {verificaFasi && <p>{t(verificaFasi.spiegazione)}</p>}
            <ul className="mt-1 list-disc ps-4">
              {previsto.perLavorazione?.filter(f => verificaFasi?.ids.includes(f.id) || f.costoPrevisto <= 0 || f.costoIncompleto)
                .map(f => <li key={f.id}>{f.nome}</li>)}
            </ul>
            {props.onOpenBudget && <button type="button" className="min-h-10 font-semibold text-primary underline" onClick={props.onOpenBudget}>
              {props.puoCompletare ? t("Completa lavorazioni") : t("Vedi lavorazioni")}
            </button>}
          </div>}
          {manodopera && <div className="flex flex-wrap items-center justify-between gap-x-3 border-t">
            <strong>{manodopera}</strong>
            {props.onOpenLabor && <button type="button" className="min-h-10 font-semibold text-primary underline" onClick={props.onOpenLabor}>
              {props.puoCompletare ? t("Completa manodopera") : t("Vedi manodopera")}
            </button>}
          </div>}
        </div>
      </details>}
      {(altreAnomalie.length > 0 || daVerificare || (!verificaBudget && quality.status !== "ready")) &&
        <p role="status" className="mt-1 text-amber-800 dark:text-amber-300">{t("Dati parziali")} · {altreAnomalie[0]?.label ?? t("Verifica SAL e costi")}</p>}
      {!!props.letturaConto?.foto?.acquisti.rientri && <p className="mt-1 text-xs text-muted-foreground">
        {t("Rientro in magazzino")} · −{formatCurrency(props.letturaConto.foto.acquisti.rientri)} · {t("Senza IVA")}
      </p>}
      {m && (m.bolle > 0 || m.bolleFuori > 0 || m.righeSenzaValore > 0) && <button type="button" className="block min-h-10 text-left underline" onClick={props.onOpenOrders}>
        {t("DDT da verificare · importi non sommati")} · {m.righeSenzaValore ? "≥ " : ""}{formatCurrency(m.importo + m.importoFuori)}
      </button>}
      {props.leggiConsumi && !!impegni.data?.dettaglio?.length && <details className="mt-1 border-t text-xs" onToggle={e => mostraConsumi(e.currentTarget.open)}>
        <summary className="cursor-pointer py-3">{t("Materiali")} · {t("Stima")} · {t("Consumo")} / {t("Da fatturare")} / {t("Residuo")}</summary>
        {consumi && <ConsumiAcquisti orderId={props.orderId} ordini={impegni.data.dettaglio} />}
      </details>}
      {verifiche.esito?.controlli.filter(c => !verificaBudget || c.codice !== "lavorazioni_senza_previsto").map(c => <details key={c.codice} className="mt-1 border-t text-xs">
        <summary className="cursor-pointer py-3">{t(c.frase, c.parametri)} · {c.importo == null ? t("Da verificare") : (c.importoStimato ? "≈ " : "") + formatCurrency(c.importo)}</summary>
        <p>{t(c.spiegazione)}</p>
        <button type="button" className="min-h-10 underline" onClick={props.onOpenStatement ?? props.onOpenEconomics}>{t("Conto economico")}</button>
      </details>)}
    </section>
  );

  return (
    <VistaConto key={chiaveVista} attesa={false}>
    <PannelloNumeri appendice={props.proiezione ? null : dettagli} label={t("Riepilogo economico commessa")} className="commessa-financial-overview" suUnaRiga={props.suUnaRiga}
      testata={(riduci) => <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 sm:gap-x-4">
        <h2 className="text-sm font-semibold">{t("La commessa in numeri")}</h2>
        {!mostraCassa && conImpegni && distinzioneDisponibile && <button type="button" onClick={props.onOpenOrders ?? props.onOpenCosts ?? props.onOpenEconomics}
          className="inline-flex min-h-6 items-center gap-0.5 text-xs font-semibold tabular-nums text-[color:var(--blu)] underline-offset-2 hover:underline max-sm:order-last max-sm:px-1">{t("Ordini aperti · imponibile {importo}", {importo:formatCurrency(impegno)})}<ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></button>}
        <div className="ml-auto flex max-w-full flex-wrap items-center justify-end gap-2">
        {props.onOpenStatement && canViewAmounts && canViewMargins && canViewCosts && <button type="button" onClick={props.onOpenStatement} aria-haspopup="dialog" title={t("Conto economico")} className="inline-flex h-8 items-center rounded-lg border border-slate-300 bg-white px-3 text-xs font-medium hover:border-slate-400 max-sm:w-8 max-sm:justify-center max-sm:px-0 dark:border-white/30 dark:bg-transparent"><Table2 className="h-3.5 w-3.5 sm:hidden" aria-hidden="true" /><span className="max-sm:sr-only">{t("Conto economico")}</span></button>}
      {props.andamento && verifiche && props.proiezione && props.letturaConto?.foto && realeReady && registrati != null &&
        <ProiezioneCommessa dettagli={dettagli} {...props.proiezione} key={props.letturaConto.ambitoEconomico + props.orderId}
          ordine={props.orderId} ambito={props.letturaConto.ambitoEconomico ?? ""} foto={props.letturaConto.foto}
          avanzamento={props.chiusa ? 100 : props.avanzamentoPct ?? null} ricavo={actual.revenue} registrati={registrati}
          budget={budgetCompleto ? numeri.previsto?.costo ?? null : null}
          saldo={saldo} consumi={!!props.leggiConsumi} parziale={!!daVerificare || quality.status !== "ready"} />}
        {canViewAmounts && !mostraCassa && <VisteElenco label={t("Importi: con o senza IVA")} valore={conIva ? "con" : "senza"} onCambia={v => cambiaIva(v === "con")}
          viste={[{ id: "con", nome: t("Con IVA") }, { id: "senza", nome: t("Senza IVA") }]} />}
        {canViewAmounts && canViewMargins && <VisteElenco label={t("La commessa in numeri")} valore={mostraCassa ? "cassa" : "economia"} onCambia={v => setCassa(v === "cassa")}
          viste={[{ id: "economia", nome: t("Economia") }, { id: "cassa", nome: t("Cassa"), avviso: scartoFatture ? t("Da riconciliare") : undefined }]} />}
        {riduci}
        </div>
      </div>}>
      <div role="table" aria-label={mostraCassa ? t("Fatture e cassa") : t("Previsto e reale")} className="numeri-riga grid gap-1.5">
        {!mostraCassa ? <>
        <div role="row" className={`numeri-voci grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={t("Previsto")} sotto={conIva && canViewMargins ? t("Costi e margini senza IVA") : t("Imponibile")} />
          {canViewAmounts && (
            <Cella icona={FileText} aside={imposta(importi.contratto?.iva)} label={contrattoLordo ? t("Contratto con IVA") : t("Contratto")} value={formatCurrency(contrattoLordo ? contrattoConIva : ricavo)} vuoto={senzaImporto} hint={senzaImporto ? (props.onSetAmount ? t("Inserisci il totale concordato per il contratto.") : "") : `${contrattoLordo ? t("Imponibile {importo}", { importo: formatCurrency(ricavo) }) : contrattoConIva == null ? t("Importo da verificare") : t("IVA inclusa {importo}", { importo: formatCurrency(contrattoConIva) })} · ${etichettaIva}${Math.abs(actual.approvedVariations) > 0.005 ? ` · ${t("lavori extra {segno}{importo}", { segno: actual.approvedVariations > 0 ? "+" : "−", importo: formatCurrency(Math.abs(actual.approvedVariations)) })}` : ""}`} onClick={senzaImporto && props.onSetAmount ? props.onSetAmount : props.onOpenPayments} />
          )}
          {canViewMargins && <>
            <Cella icona={Calculator} label={t("Costo previsto")} secondario vuoto={senzaBudget} tone={parziale ? "text-amber-800 dark:text-amber-300" : undefined} value={parziale ?? (budgetCompleto && numeri.previsto ? formatCurrency(numeri.previsto.costo) : "—")} hint={conQuota(costoSulContratto, previstoHint)}
              cerchio={canViewAmounts ? { nome: `${t("Costo previsto")} · ${delContratto}`, valore: costoSulContratto, colore: (costoSulContratto ?? 0) > 100 ? "rosso" : "blu" } : undefined} quotaRidotta={null} onClick={props.onOpenBudget ?? props.onOpenEconomics} />
            <Cella
              icona={TrendingUp}
              label={t("Margine previsto")}
              secondario
              vuoto={senzaMargine}
              value={previstoReady && numeri.previsto && !margineIgnoto ? formatCurrency(numeri.previsto.margine) : "—"}
              cerchio={cerchioMargine(t("Margine previsto"), marginePrevistoVisibile ? numeri.previsto?.marginePct : null, !!avvisoFine)}
              hint={avvisoFine
                ? `${t("Contati {importo} di subappalti a contratto non ancora maturati", { importo: formatCurrency(avvisoFine.impegniNonMaturati) })}${budgetCompleto ? "" : ` · ${t("Completa il budget nelle lavorazioni")}`}`
                : previstoReady && numeri.previsto && !margineIgnoto ? t("Se i costi restano quelli previsti") : budgetCompleto ? t("Verifica i dati economici") : t("Completa il budget nelle lavorazioni")}
              evidenza={avvisoFine
                ? t(budgetCompleto && !props.proiezione ? "A fine lavori ≈ {importo} · {percentuale}" : "A fine lavori al massimo {importo} · {percentuale}", { importo: formatCurrency(avvisoFine.margine), percentuale: pctTesto(avvisoFine.marginePct) })
                : undefined}
              evidenzaTono={avvisoFine && avvisoFine.margine < 0 ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300"}
              evidenzaSempre
              cifraRidotta={avvisoFine ? { testo: `${budgetCompleto ? "≈" : "≤"} ${formatCurrency(avvisoFine.margine)}`, tono: avvisoFine.margine < 0 ? "text-red-700 dark:text-red-300" : "text-amber-700 dark:text-amber-300" } : undefined}
              tone={previstoReady && numeri.previsto && !margineIgnoto ? toneMargine(numeri.previsto.margine, numeri.previsto.lavorazioniSenzaPrevisto > 0 || !!avvisoFine) : "text-[color:var(--blu)]"}
              onClick={avvisoFine ? props.onOpenEconomics : !budgetCompleto && props.onOpenBudget ? props.onOpenBudget : props.onOpenEconomics}
            />
          </>}
        </div>

        <div role="row" className={`numeri-voci grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={props.chiusa ? t("Consuntivo") : t("Reale")} sotto={conIva ? t("Costi e margini senza IVA") : t("Imponibile")} />
          {canViewAmounts && <Cella icona={ClipboardCheck} aside={imposta(importi.sal?.iva)} evidenza={alternativaSal} evidenzaSempre evidenzaTono="text-foreground"
            label={salLordo ? t("SAL confermato con IVA") : t("Ultimo SAL confermato")} secondario vuoto={senzaSal}
            cerchio={{ nome: `${t("Ultimo SAL confermato")} · ${delContratto}`, valore: salSulContratto, colore: "blu", avanzamento: true }} value={props.salConfermato == null ? "—" : formatCurrency(salLordo ? importi.sal!.lordo! : props.salConfermato)}
            hint={props.rateSal ? t("Rate SAL IVA inclusa · incassato {incassato} · residuo {residuo}", {incassato:formatCurrency(props.rateSal.incassato),residuo:formatCurrency(props.rateSal.residuo)}) : importi.sal?.media ? t("IVA alla media del contratto") : conQuota(salSulContratto, t("Cumulativo approvato o firmato"))} onClick={props.onOpenSal ?? props.onOpenPayments} />}
            <Cella
              icona={ReceiptEuro}
              label={distinzioneDisponibile ? t("Costi registrati") : t("Costi e impegni")}
              value={costiReady && (!distinzioneDisponibile || impegno <= actual.costs || !conImpegni) ? formatCurrency(distinzioneDisponibile ? actual.costs - impegno : actual.costs) : "—"}
              hint={distinzioneDisponibile && conImpegni && impegno > actual.costs ? t("Impegni da riconciliare") : costiHint}
              cerchio={{ nome: conImpegni && !soloRegistrati ? t("Previsto coperto da costi e impegni") : t("Previsto già speso"), valore: fine ? spesoPct : null, colore: coloreSpeso, avanzamento: true }}
              onClick={props.onOpenEconomics}
            />
            <Cella icona={TrendingUp} label={props.chiusa ? t("Margine finale") : t("Margine su SAL")} vuoto={senzaMargineSal} value={confronto && margineSalVisibile ? formatCurrency(confronto.margine) : "—"}
              cerchio={cerchioMargine(props.chiusa ? t("Margine finale") : t("Margine su SAL"), margineSalVisibile ? confronto?.pct : null, quality.status === "partial")}
              hint={props.chiusa && !finaleVerificabile ? motivoFinale : !realeReady ? realeHint : !confronto ? t("Verifica SAL e costi") : props.salConfermato == null ? t("Contratto fatturato meno costi registrati") : quality.status === "partial" ? t("Dati parziali · SAL meno costi registrati") : t("SAL meno costi registrati, esclusi ordini aperti")}
              tone={confronto && margineSalVisibile ? toneMargine(confronto.margine, quality.status === "partial") : "text-[color:var(--blu)]"}
              onClick={props.onOpenEconomics}/>
        </div>
        </> : <>
        {canViewAmounts && (canViewMargins || props.fatture) && <div role="row" className={`numeri-voci grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={t("Cliente")} sotto={t("IVA inclusa")} />
          {canViewMargins && <Cella icona={FileText} label={t("Contratto")} secondario value={formatCurrency(grossAmount)} vuoto={senzaImporto} hint={senzaImporto ? (props.onSetAmount ? t("Inserisci il totale concordato per il contratto.") : "") : t("Imponibile {importo}",{importo:formatCurrency(totalAmount)})} onClick={senzaImporto && props.onSetAmount ? props.onSetAmount : props.onOpenPayments}/>}
          <Cella icona={ReceiptEuro} label={t("Fatturato")} secondario vuoto={senzaFatture}
            cerchio={{ nome: `${t("Fatturato")} · ${delContratto}`, valore: fatturatoSulContratto, avanzamento: true }} value={props.fatture?.fatturato != null ? formatCurrency(props.fatture.fatturato) : "—"}
            hint={props.fatture?.incassato != null ? t("Incassato su fatture {importo}", {importo:formatCurrency(props.fatture.incassato)}) : t("Fatture collegate")} onClick={props.onOpenPayments}/>
          {canViewMargins && <Cella icona={Hourglass} label={t("Da incassare su fatture")} secondario vuoto={senzaFatture}
            cerchio={{ nome: t("Da incassare su fatture"), valore: quota(props.fatture?.residuo, props.fatture?.fatturato) }} value={props.fatture?.residuo != null ? formatCurrency(props.fatture.residuo) : "—"}
            hint={t("Esclude il contratto ancora da fatturare")} onClick={props.onOpenPayments}/>}
        </div>}
        {(canViewAmounts || canViewCosts) && <div role="row" className={`numeri-voci grid gap-1.5 sm:gap-2 ${colonne}`}>
          <Etichetta titolo={t("Cassa")} sotto={t("IVA inclusa")} />
          {canViewAmounts && (
            <Cella
              icona={Banknote}
              label={t("Incassato")}
              value={paymentReady ? formatCurrency(props.collectedGross) : props.installmentsError ? t("Non disponibile") : "…"}
              aside={scartoFatture ? (pianoQuadrato(props.fatture, props.collectedGross) ? t("Da piano rate · da riconciliare") : t("Da riconciliare")) : paymentReady && payments.status !== "Incassato parzialmente" && payments.status !== "Da incassare" ? t(payments.status) : undefined}
              hint={scartoFatture ? t("Scarto documenti {importo} · verifica note di credito e incassi", {importo:formatCurrency(scartoFatture)}) : !paymentReady ? "" : payments.excess > 0.01
                ? t("Eccedenza {importo}", { importo: formatCurrency(payments.excess) })
                : payments.remaining <= 0.01 && props.cashTotalGross > 0
                  ? t("Tutto incassato")
                  : `${t("Residuo contratto {importo}", { importo: formatCurrency(payments.remaining) })}${payments.nextDate ? ` · ${t(payments.overdue ? "scaduta il {data}" : "prossima {data}", { data: format(parseISO(payments.nextDate), "d MMM", { locale: dateFnsCampo() }) })}` : ""}`}
              tone={payments.overdue || payments.excess > 0.01 ? "text-red-700 dark:text-red-300" : payments.status === "Saldato" ? "text-emerald-700 dark:text-emerald-300" : "text-[color:var(--blu)]"}
              cerchio={paymentReady && !scartoFatture ? { nome: t("Percentuale incassata"), valore: payments.percent, colore: payments.overdue ? "ambra" : "verde", avanzamento: true }
                : { nome: t("Percentuale incassata"), valore: null }}
              onClick={props.onOpenPayments}
            />
          )}
          {canViewCosts && canViewMargins && <>
            <Cella icona={CreditCard} label={t("Pagato")}
              cerchio={{ nome: t("Pagato"), valore: quadro ? quota(quadro.pagato, quadro.pagato + quadro.daPagare) : null, colore: quadro && quadro.pagamentoScaduto > 0 ? "ambra" : "blu", avanzamento: true }} value={quadro ? formatCurrency(quadro.pagato) : "—"}
              hint={quadro ? t("Da pagare {importo}", {importo:formatCurrency(quadro.daPagare)}) : t("Pagamenti da verificare")}
              evidenza={quadro && quadro.pagamentoScaduto > 0 ? t("Scaduto {importo}",{importo:formatCurrency(quadro.pagamentoScaduto)}) : undefined}
              onClick={props.onOpenCosts ?? props.onOpenEconomics} />
            {canViewAmounts && <Cella icona={Scale} label={t("Saldo di cassa")} value={saldo == null ? "—" : formatCurrency(saldo)} vuoto={scartoFatture ? { testo: t("Da riconciliare") } : undefined}
              tone={saldo == null ? "text-foreground" : saldo < 0 ? "text-red-700 dark:text-red-300" : "text-emerald-700 dark:text-emerald-300"}
              hint={saldo == null ? t("Verifica incassi e pagamenti") : saldo < 0 ? t("Uscite superiori agli incassi") : t("Incassato meno pagato")} onClick={props.onOpenPayments}/>}
          </>}
        </div>}
        </>}
      </div>
      {!mostraCassa && canViewAmounts && canViewCosts && canViewMargins && previstoReady && costiReady && previsto.riconciliaPaghe &&
        <StimaManodopera ordine={props.orderId} piano={previsto} ricavo={ricavo} costi={actual.costs}
          budget={budgetCompleto ? numeri.previsto?.costo ?? null : null} impegniExtra={props.subappaltiNonMaturati ?? 0}
          verificato={realeReady && distinzioneDisponibile && !daVerificare} registrati={registrati ?? null} sal={baseMargine} chiusa={!!props.chiusa} />}
    </PannelloNumeri>
    </VistaConto>
  );
}


function Etichetta({ titolo, sotto }: { titolo: string; sotto: string }) {
  if (usePannelloRidotto()) return null;
  return (
    <div role="rowheader" className="col-span-full flex items-center gap-2 px-1 sm:col-span-1 sm:col-start-1 sm:flex-col sm:items-start sm:justify-center sm:gap-0">
      <span className="text-sm font-bold text-foreground">{titolo}</span>
      <span className="text-[11px] text-muted-foreground">{sotto}</span>
    </div>
  );
}

function Cella({ icona, label, value, vuoto, aside, hint, tone, evidenza, evidenzaTono = "text-orange-700 dark:text-orange-300", evidenzaSempre, cifraRidotta, quotaRidotta, cerchio, secondario, onClick }: {
  icona: LucideIcon; label: string; value: string; vuoto?: Vuoto; aside?: string; secondario?: boolean; hint: string; tone?: string;
  evidenza?: string; evidenzaTono?: string;
  /** L'evidenza resta anche su telefono: è un avviso, non un dettaglio. */
  evidenzaSempre?: boolean;
  cifraRidotta?: { testo: string; tono: string };
  quotaRidotta?: DatiCerchio | null;
  cerchio?: DatiCerchio;
  onClick: () => void;
}) {
  const t = useT();
  return (
    <RiquadroNumero ruolo="cell" icona={icona} label={label} value={value} vuoto={vuoto} aside={aside} tono={tone} cerchio={cerchio} secondario={secondario} cifraRidotta={cifraRidotta} quotaRidotta={quotaRidotta}
      dettaglio={[aside, evidenza, hint].filter(Boolean).join(" · ")}
      onClick={onClick} nomeAzione={t("Apri dettagli: {voce}", { voce: label })}>
      {evidenza && <span className={`mt-0.5 block text-xs font-semibold tabular-nums ${evidenzaTono} ${evidenzaSempre ? "" : "max-sm:hidden"}`}>{evidenza}</span>}
      {hint && <NotaRiquadro>{hint}</NotaRiquadro>}
    </RiquadroNumero>
  );
}
