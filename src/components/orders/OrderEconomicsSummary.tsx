import { OfficeSelect } from "./OfficeSelect";
import { CriterioRipartoAzienda } from "@/components/orders/CriterioRipartoAzienda";
import { ManodoperaConto } from "./StimaManodopera";
import { importiClienteCommessa, type BaseIvaCommessa } from "@/lib/orders/importiClienteCommessa";
import { AttesaConto, VistaConto, type Lettura } from "./LetturaConto";
import { costiRegistrati, maturatoMenoCosti } from "@/lib/orders/baseMargine";
import { verificaPersonale } from "@/lib/orders/operaiConto";
import { OperaiConto } from "./OperaiConto";
import { RiepilogoAcquisti, FasiConto } from "./DettagliOperativi";
import { totaliQuadro } from "@/lib/orders/quadroPagamenti";
import { Flussi, type IndicatoriCommessa } from "./StrumentiPrevisione";
import { QuadroCantiere } from "./QuadroCantiere";
import { LottiCommessa } from "./LottiCommessa";
import { confrontoSal, quotaSimulata, simulaStruttura } from "@/lib/orders/consuntivoCommessa";
import { useImpegniAcquisti } from "@/hooks/useImpegniAcquisti";
import { useAuth } from "@/contexts/AuthContext";
import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useOrderEconomicsBase } from "@/hooks/useOrderEconomicsBase";
import { useOrderControlTasks } from "@/hooks/useOrderControlTasks";
import { useCompanyStructure } from "@/hooks/controlloGestione/useCompanyStructure";
import { residuoSubappaltiNetto } from "@/lib/orders/quadroPagamenti";
import { calculateOrderStructureImpact, strutturaResidua, mesiStruttura } from "@/lib/controlloGestione/strutturaCommessa";
import { fmtMesi } from "@/lib/controlloGestione/tempoCommessa";
import { useCostoPrevistoCommessa } from "@/hooks/useCostoPrevistoCommessa";
import { leggiSalIncluso, scartoDiretti, useCostiDirettiPerTipo, useCostiDirettiPerVoce } from "@/hooks/useCostiDirettiPerTipo";
import { useMerceDaFatturare } from "@/hooks/useMerceDaFatturare";
import { maturatoDaTotaleConImpegni, type PrevisioneAFinire } from "@/lib/orders/previsioneAFinire";
import { contoEconomicoCommessa, dividiAcquisti, type VoceConto } from "@/lib/orders/contoEconomicoCommessa";
import { ContoEconomicoMacroVoci } from "@/components/orders/ContoEconomicoMacroVoci";
import { BarraControlliCommessa, type AvvisoCommessa } from "./BarraControlliCommessa";
import { PrevisioneFineLavori } from "@/components/orders/PrevisioneFineLavori";
import { useQuadroPagamenti } from "@/components/orders/QuadroPagamentiCommessa";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { caricaDossierEconomico } from "@/lib/orders/dossierEconomico";
import type { TrattenutaConto } from "@/lib/orders/ritenutaCommessa";
import { htmlContoEconomico } from "@/lib/orders/contoEconomicoHtml";
import { costiSchedaPersona } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { toast } from "sonner";
import type { OrderControlCheck } from "@/lib/orders/controlWorkflow";
import { CostiSostenuti } from "./CostiSostenuti";
import { OrdiniTardivi } from "./OrdiniTardivi";
import { oltreFine, verificheMargine } from "@/lib/orders/verificheMargine";
import { formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { AvvisiStruttura } from "@/components/costi/MesiStruttura";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { TestataSezione } from "./SezioneCommessa";
import { Skeleton } from "@/components/ui/skeleton";

import { TrendingUp, TrendingDown, AlertTriangle, CheckCircle2, Circle, ArrowRight, Loader2, Download } from "lucide-react";

/**
 * OrderEconomicsSummary — conto economico "a colpo d'occhio" in cima alla commessa.
 *
 * Legge ricavi, costi e margine dalla stessa vista usata dal Controllo di
 * Gestione. Il preventivo articoli resta un confronto pianificato; non viene
 * usato per sostituire il consuntivo ufficiale.
 *
 */

interface EconItem {
  name?: string;
  purchase_price?: number | null;
  quantity: number;
  vat_rate?: number | null;
}

interface OrderEconomicsSummaryProps {
  aperturaConto?: import("./PrevisioneFineLavori").PrevisioneFineLavoriProps["aperturaConto"];
  quoteId?: string | null;
  salConfermato?: number | null;
  /** Chiusa, senza SAL e fatturata per intero: il ricavo di oggi è il contratto. */
  fatturataPerIntero?: boolean;
  fattureVerificate?: boolean;
  /** La trattenuta della banca sui bonifici per i bonus: costo senza fattura, solo qui. */
  trattenuta?: TrattenutaConto | null;
  orderId: string;
  totalAmount: number;
  vatRate: number;
  items: EconItem[];
  collectedAmount: number; // NET già incassato (usato per margini/provvigioni)
  /** Cassa LORDA (IVA inclusa) = stesso numero del piano rate. Se presenti, la barra
   *  "Incassato / Da incassare" li usa al posto del netto, così non c'è un incassato
   *  diverso da quello mostrato in "€ Riepilogo" e "Avanzamento incassi". I margini
   *  sopra restano netti (non vengono toccati). */
  cashCollected?: number;
  cassaIncerta?: boolean;
  cashTotal?: number;
  /** true mentre la query order_items del genitore è in corso: evita di mostrare
   *  un "Margine 100% / Costi 0" fuorviante prima che i costi articoli arrivino. */
  itemsLoading?: boolean;
  /** Avanzamento fisico (media % fasi lavorazione). Con ≥15% sblocca la
   *  proiezione del margine a fine lavori: costi a finire = consuntivo/avanzamento. */
  letturaConto?: Lettura;
  baseIva?: BaseIvaCommessa;
  stimaAbilitata?: boolean;
  avanzamentoPct?: number | null;
  workStartDate?: string | null;
  workEndDate?: string | null;
  /** Stato di evasione: «completed» chiude il cantiere anche con l'avanzamento sotto il 100%. */
  fulfillmentStatus?: string | null;
  /** Fase della commessa: l'ultima operativa e quelle di supporto chiudono il cantiere. */
  currentStatusId?: string | null;
}

/** Percentuale it-IT a 1 decimale: 36,1 (virgola, non punto). */

export function OrderEconomicsSummary({
  aperturaConto,
  quoteId,
  salConfermato: salDocumentato = null,
  fatturataPerIntero = false,
  fattureVerificate,
  trattenuta = null,
  orderId,
  totalAmount,
  vatRate,
  items,
  collectedAmount,
  cashCollected,
  cassaIncerta,
  cashTotal,
  itemsLoading = false,
  letturaConto, stimaAbilitata, baseIva,
  avanzamentoPct = null,
  workStartDate = null,
  workEndDate = null,
  fulfillmentStatus = null,
  currentStatusId = null,
}: OrderEconomicsSummaryProps) {
  const t = useT();
  void vatRate; // tenuto per parità d'interfaccia col conto economico esistente

  const {
    actual,
    quality: baseQuality,
    vehicleCosts,
    vehicleCostsError,
    isPending: basePending,
    isError: baseError,
    employees,
  } = useOrderEconomicsBase(orderId, totalAmount, items, true, letturaConto?.ambitoEconomico, letturaConto?.foto);
  const previsto = useCostoPrevistoCommessa(orderId, true);
  const direttiPerTipo = useCostiDirettiPerTipo(orderId, true);
  // La voce di un costo la decide il suo conto (scelta dell'azienda, poi di serie), non più solo il fornitore.
  const direttiPerVoce = useCostiDirettiPerVoce(orderId, true);
  const permessi = usePermissions();
  const dettaglioPersonale = costiSchedaPersona(permessi).canViewCosts && (permessi.canViewEmployees || permessi.canViewPersone);
  // Senza «Venduto e importi» contratto e varianti non arrivano: si mostra «—», non 0,00 €.
  const importiRiservati = permessi.canViewOrderAmounts === false;
  const scarto = scartoDiretti(actual.directCosts, direttiPerVoce.data);
  const maturato = useQuery({
    queryKey: ["company-costs", "sal-incluso", orderId, scarto],
    enabled: scarto > 0 && !!permessi.canViewCosts && !!permessi.canViewSubappaltatori && !!permessi.canViewSubappaltatoriAmministrazione,
    queryFn: () => leggiSalIncluso(orderId, scarto),
  });
  const salIncluso = maturato.isEnabled ? maturato.data ?? 0 : 0;
  const { data: merceCache, isError: erroreMerce, refetch: rileggiMerce } = useMerceDaFatturare(letturaConto?.foto ? undefined : orderId, letturaConto?.ambitoEconomico);
  const daFatturare = letturaConto?.foto?.merce ?? merceCache;
  const merceNonLetta = !letturaConto?.foto && erroreMerce;
  const { effectiveCompany, user } = useAuth();
  const aziendaId = effectiveCompany?.id;
  const puoLeggereBudget = !permessi.isLoading && permessi.canViewMargins && permessi.canViewCosts &&
    permessi.canViewOrderAmounts && permessi.canViewPreventivi && !!quoteId && !!aziendaId && !!user?.id;
  const preventivo = useQuery({
    queryKey: ["ce-budget-struttura", aziendaId, user?.id, orderId, quoteId],
    enabled: puoLeggereBudget,
    queryFn: async () => {
      const { data, error } = await supabase.from("quotes")
        .select("totale_overhead, quote_number")
        .eq("company_id", aziendaId!).eq("id", quoteId!).is("deleted_at", null)
        .in("status", ["accettata", "convertita"]).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const offerta = puoLeggereBudget && preventivo.isSuccess ? preventivo.data : null;
  const budgetPreventivo = offerta?.totale_overhead ?? null;
  const structure = useCompanyStructure(permessi.canViewMargins && permessi.canViewCosts);
  const storico = structure.data?.storico?.perOrdine.get(orderId) ?? null;
  // Chiusa senza SAL ma fatturata per intero: il ricavo di oggi è il contratto. Il SAL resta scritto com'è, assente.
  const baseContratto = salDocumentato === null && fatturataPerIntero && actual.revenue > 0;
  const salConfermato = baseContratto ? actual.revenue : salDocumentato;
  const lavoriTerminati = (avanzamentoPct ?? 0) >= 100 || fulfillmentStatus === "completed" ||
    !!(currentStatusId && structure.data?.statiChiusi?.has(currentStatusId));
  const mensileSimulazione = storico?.totale != null && storico.mesi > 0 && lavoriTerminati
    ? storico.totale / storico.mesi : (structure.data?.mensili?.get(orderId) ?? structure.data?.monthlyPerActiveOrder);
  const structureImpact = useMemo(
    () => calculateOrderStructureImpact({
      storico,
      directMargin: actual.margin,
      revenue: actual.revenue,
      monthlyPerActiveOrder: (structure.data?.mensili?.get(orderId) ?? structure.data?.monthlyPerActiveOrder) ?? null,
      workStartDate,
      workEndDate,
      progressPercent: avanzamentoPct,
      fulfillmentStatus,
      currentStatusId,
      statiChiusi: structure.data?.statiChiusi,
      today: structure.data?.today ?? "",
    }),
    [orderId, storico, actual.margin, actual.revenue, avanzamentoPct, currentStatusId, fulfillmentStatus, structure.data, workEndDate, workStartDate],
  );
  const manodoperaIncompleta = previsto.senzaBudgetPersonale == null
    ? baseQuality.issues.some(issue => issue.code === "labor_without_budget")
    : previsto.senzaBudgetPersonale > 0;
  const budgetIncompleto = manodoperaIncompleta || previsto.isError || previsto.senzaFaseIncompleto || previsto.lavorazioniSenzaPrevisto > 0 || !previsto.costo;
  // Previsione a fine lavori: gli ODA aperti già dentro il consuntivo e i
  // subappalti a contratto non ancora maturati, tenuti fuori dal maturato.
  const impegniOda = useImpegniAcquisti(orderId, !!permessi.canViewCosts, letturaConto?.ambitoEconomico, letturaConto?.foto?.acquisti);
  const ordiniPerVoce = useMemo(() => dividiAcquisti(impegniOda.data?.dettaglio ?? [], actual.purchases), [impegniOda.data, actual.purchases]);
  const calcolaConto = useMemo(() => (acquisti: number, perVoce: Partial<Record<VoceConto, number>>) => contoEconomicoCommessa({
    ricavi: actual.revenue,
    ricaviBudget: actual.baseRevenue,
    salConfermato,
    avanzamentoPct,
    consuntivo: {
      acquisti,
      acquistiPerVoce: perVoce,
      magazzino: actual.warehouseMaterials,
      manodopera: actual.labor,
      persone: employees.reduce((s, e) => s + (Number(e.total_cost) || 0), 0),
      provvigioni: actual.commissions,
      rimborsi: actual.mileageReimbursements,
      errori: actual.errors,
      salIncluso,
      diretti: actual.directCosts,
      direttiPerTipo: direttiPerTipo.data ?? {},
      direttiPerVoce: direttiPerVoce.data,
    },
    previsto: budgetIncompleto ? null : { ...previsto.previsto, provvigioni: actual.commissions },
    struttura: {
      budgetPreventivo,
      mensile: (structure.data?.mensili?.get(orderId) ?? structure.data?.monthlyPerActiveOrder) ?? null,
      // Una commessa collegata a un preventivo non deve ereditare il budget corrente in caso di accesso negato.
      mesiPrevisti: quoteId ? null : mesiStruttura(workStartDate, workEndDate),
      quotaStorica: structureImpact.allocatedStructure,
      mesiMaturati: structureImpact.months,
    },
  }), [orderId, actual, budgetPreventivo, quoteId, salIncluso, budgetIncompleto, salConfermato, avanzamentoPct, employees, direttiPerTipo.data, previsto.previsto, structure.data, structureImpact.allocatedStructure, structureImpact.months, workEndDate, workStartDate, direttiPerVoce.data]);
  const conto = useMemo(() => calcolaConto(actual.purchases, ordiniPerVoce.tutto), [calcolaConto, actual.purchases, ordiniPerVoce]);
  const verifiche = useMemo(() => verificaPersonale(previsto.fonti?.allAssignments ?? [],
    previsto.fonti?.phases ?? [], direttiPerVoce.personale ?? []),
    [previsto.fonti?.allAssignments, previsto.fonti?.phases, direttiPerVoce.personale]);
  const daControllare = verifiche.filter(q => q.verifica).reduce((s,q) => s + Math.round(q.importo * 100), 0);
  const controlloPersonale = permessi.canViewCosts && daControllare > 0
    ? "Manodopera da verificare · " + formatCurrency(daControllare/100) +
      " di costi registrati oltre alle ore. Apri la manodopera per verificare eventuali duplicati. Il totale include entrambe le fonti."
    : undefined;
  const origineBudget = budgetPreventivo != null ? "Budget da preventivo " + offerta?.quote_number
    : conto.struttura.preventivo != null ? "Budget stimato sulla quota mensile corrente"
    : "Budget di struttura non disponibile";
  // Da dove arriva ogni macro-voce del consuntivo: la riga si apre e lo mostra.
  // Nessun numero nuovo — sono le stesse fonti che compongono il totale.
  const costoSquadre = actual.labor - conto.risorseDedicate.consuntivo;
  const dettagliVoci = useMemo(() => {
    // Le fatture e i costi diretti si contano per voce, come il conto: dal conto di costo.
    const perVoce = direttiPerVoce.data ?? {};
    const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const vivi = (righe: Array<{ id: string; label: string; value: number; nota?: string }>) =>
      righe.filter((r) => Math.abs(r.value) >= 0.005);
    // Quanto degli acquisti è rimasto in Materiali lo dice il conto, non una seconda divisione.
    const inMateriali = n(conto.righe.find(r => r.key === "materiali")?.consuntivo) - n(actual.warehouseMaterials) - n(perVoce.materiali);
    const divisi = Math.abs(inMateriali - n(actual.purchases)) >= 0.005;
    const ordini = (voce: VoceConto) => divisi ? n(ordiniPerVoce.tutto[voce]) : 0;
    const terzi = (voce: "noleggi" | "professionisti") => ordini(voce) === 0 ? [] : vivi([
      { id: "acquisti", label: t("Acquisti e ordini ai fornitori"), value: ordini(voce) },
      { id: "fatture-" + voce, label: t("Fatture e costi diretti"), value: n(perVoce[voce]) },
    ]);
    const materiali = vivi([
      { id: "acquisti", label: t("Acquisti e ordini ai fornitori"), value: inMateriali },
      { id: "magazzino", label: t("Scarichi di magazzino"), value: n(actual.warehouseMaterials) },
      { id: "fatture-materiali", label: t("Fatture e costi di materiali"), value: n(perVoce.materiali) },
    ]);
    // Ripartiamo solo quanto è già nel conto. Una squadra coperta da una
    // fattura può comparire nell'anagrafica senza contribuire al costo.
    const squadre = costoSquadre;
    const sub = n(conto.righe.find(r => r.key === "subappalti")?.consuntivo);
    const salNellaVoce = sub - squadre - n(perVoce.subappalti) - ordini("subappalti");
    const ditte = vivi([
      { id: "acquisti", label: t("Acquisti e ordini ai fornitori"), value: ordini("subappalti") },
      { id: "ditte", label: t("Ditte esterne (squadre assegnate)"), value: squadre },
      { id: "sal-incluso", label: t("SAL maturati non coperti da fatture o squadre"), value: salNellaVoce },
      { id: "fatture-subappalti", label: t("Fatture e costi di subappalto"), value: n(perVoce.subappalti) },
    ]);
    return {
      ...(materiali.length > 0 ? { materiali } : {}),
      ...(ditte.length > 1 || salNellaVoce >= 0.005 || ordini("subappalti") !== 0 ? { subappalti: ditte } : {}),
      ...(terzi("noleggi").length > 0 ? { noleggi: terzi("noleggi") } : {}),
      ...(terzi("professionisti").length > 0 ? { professionisti: terzi("professionisti") } : {}),
    };
  }, [costoSquadre, actual.purchases, actual.warehouseMaterials, conto.righe, direttiPerVoce.data, ordiniPerVoce, t]);
  const quadroCache = useQuadroPagamenti(orderId, !letturaConto?.foto);
  const quadroPagamenti = letturaConto?.foto
    ? { data: letturaConto.foto.quadro, isSuccess: true, isError: false, isLoading: false }
    : quadroCache;
  const subappaltiDaMaturare = useMemo(() => residuoSubappaltiNetto(quadroPagamenti.data?.uscite ?? []), [quadroPagamenti.data]);
  const ricaviPrevisione = useMemo(() => ({
    budget: actual.baseRevenue,
    // Con i SAL (regola del main): vale l'ultimo confermato; senza nessun SAL confermato il maturato
    // non si inventa. Solo le commesse senza SAL restano sulla stima dall'avanzamento.
    maturati: salConfermato === undefined ? (avanzamentoPct == null ? null : conto.ricavoMaturato) : salConfermato === null ? null : conto.ricavoMaturato,
    finali: actual.revenue,
  }), [actual.baseRevenue, actual.revenue, avanzamentoPct, conto.ricavoMaturato, salConfermato]);
  const strutturaPrevisione = useMemo(() => ({
    budget: conto.struttura.preventivo,
    maturata: conto.struttura.consuntivo,
    futura: strutturaResidua(workStartDate, workEndDate, structure.data?.today ?? "",
      (structure.data?.mensili?.get(orderId) ?? structure.data?.monthlyPerActiveOrder) ?? null,
      lavoriTerminati),
  }), [orderId, conto.struttura, workStartDate, workEndDate, structure.data, lavoriTerminati]);
  // «Scarica conto economico»: macro-voci, fasi, incassi e pagamenti in un documento da stampare o salvare in PDF.

  const quality = { ...baseQuality, canShowMargin: baseQuality.canShowMargin && permessi.canViewMargins };
  const impegno = permessi.canViewCosts && impegniOda.isSuccess ? impegniOda.data.impegno : null;
  const registrati = costiRegistrati(actual.costs, actual.purchases, impegniOda.data);
  const importiCliente = baseIva && permessi.canViewOrderAmounts
    ? importiClienteCommessa(baseIva, actual.revenue, salDocumentato) : undefined;
  const stimaOperativa = stimaAbilitata && quality.canShowMargin && permessi.canViewOrderAmounts && permessi.canViewCosts && registrati != null
    ? maturatoMenoCosti({ contratto: actual.revenue, costi: registrati, avanzamentoPct }) : null;
  const confronto = quality.canShowMargin ? confrontoSal(salConfermato, actual.costs, impegno) : null;
  // Il PDF già prodotto non deve restare aperto dopo una revoca o un cambio commessa.
  const ambitoPdf = [aziendaId, user?.id, orderId, dettaglioPersonale, permessi.actionPermissionsRevision, permessi.canViewCosts, quality.canShowMargin, permessi.canViewOrderAmounts].join("|");
  const [documento, setDocumento] = useState<{ html: string; nome: string; ambito: string } | null>(null);
  const [preparando, setPreparando] = useState(false);
  const previsioneMostrata = useRef<PrevisioneAFinire | null>(null);
  const suPrevisione = useCallback((p: PrevisioneAFinire | null) => { previsioneMostrata.current = p; }, []);
  const scaricaConto = async () => {
    if (preparando) return;
    setPreparando(true);
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      const [dossier, azienda] = await Promise.all([
        caricaDossierEconomico(db, orderId, {
          strutturaMensile: (structure.data?.mensili?.get(orderId) ?? structure.data?.monthlyPerActiveOrder) ?? null,
          conUscite: permessi.canViewCosts,
          acquistiPerVoce: ordiniPerVoce.tutto,
          consuntivoAttuale: !basePending && !baseError && permessi.canViewCosts && permessi.canViewOrderAmounts ? actual : undefined,
          quadroAttuale: permessi.canViewOrderPayables && quadroPagamenti.isSuccess ? quadroPagamenti.data : undefined,
        }),
        db.from("orders").select("company_id").eq("id", orderId).maybeSingle()
          .then(async (r: { data: { company_id: string } | null }) => r.data?.company_id
            ? (await db.from("companies").select("name, logo_url").eq("id", r.data.company_id).maybeSingle()).data
            : null),
      ]);
      const contoStampa = impegno != null && impegno > 0
        ? calcolaConto(maturatoDaTotaleConImpegni(actual.purchases, impegno), ordiniPerVoce.registrato)
        : conto;
      const html = htmlContoEconomico({ ...dossier, conto: contoStampa }, { ragione_sociale: azienda?.name ?? "", logo_url: azienda?.logo_url ?? null },
        { previsione: quality.canShowMargin && permessi.canViewCosts && permessi.canViewOrderAmounts ? previsioneMostrata.current : undefined,
          strutturaPerCategoria: storico?.voci, origineBudget, esclusi: structure.data?.storico?.esclusi,
          importiCliente, stimaOperativa, impegnoAcquisti: impegno, verificaPersonale: controlloPersonale, baseSal: salConfermato, baseContratto, trattenuta: permessi.canViewCosts ? trattenuta : null, mostraMargini: !!confronto && impegno === 0, mostraIncassi: permessi.canViewOrderAmounts && !cassaIncerta, importiRiservati });
      setDocumento({ html, ambito: ambitoPdf, nome: `conto-economico-${dossier.ordine.codice ?? orderId.slice(0, 8)}` });
    } catch (e) {
      console.error("[conto economico] documento non preparato:", e);
      toast.error(t("Conto economico non generato: alcuni dati non sono stati letti."), {
        action: { label: t("Riprova"), onClick: () => void scaricaConto() },
      });
    } finally {
      setPreparando(false);
    }
  };

  const materialiPianificati = useMemo(() => (items ?? []).reduce(
    (s, i) => s + (Number(i.purchase_price) || 0) * (Number(i.quantity) || 0), 0,
  ), [items]);

  const controlChecks = useMemo<OrderControlCheck[]>(() => [
    {
      key: "revenue",
      label: t("Contratto valorizzato"),
      taskLabel: "Valorizza il contratto",
      done: actual.revenue > 0,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}/modifica`,
    },
    {
      key: "costs",
      label: t("Almeno un costo diretto registrato"),
      taskLabel: "Registra i costi diretti",
      done: actual.costs > 0,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}?tab=articoli`,
    },
    {
      key: "materials",
      label: t("Materiali previsti con acquisti o consumi registrati"),
      taskLabel: "Verifica gli acquisti dei materiali previsti",
      done: materialiPianificati <= 0 || actual.purchases + actual.warehouseMaterials > 0,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}?tab=articoli&vista_materiali=acquisti`,
    },
    {
      key: "dates",
      label: t("Data di inizio lavori impostata"),
      taskLabel: "Imposta la data di inizio lavori",
      done: Boolean(workStartDate),
      priority: "normale",
      fixTo: `/azienda/ordini/${orderId}?tab=panoramica&section=section-pianificazione`,
    },
    {
      key: "labor-budget",
      label: t("Costi previsti della manodopera definiti"),
      taskLabel: "Completa i costi previsti della manodopera",
      done: !manodoperaIncompleta,
      priority: "alta",
      fixTo: `/azienda/ordini/${orderId}?tab=costi&vista_costi=manodopera`,
    },
    {
      key: "vehicles",
      label: vehicleCosts.vehiclesUsed > 0 ? t("Costi dei mezzi configurati") : t("Nessun mezzo da valorizzare"),
      taskLabel: "Completa i costi dei mezzi",
      done: vehicleCosts.vehiclesUsed === 0 || vehicleCosts.vehiclesWithoutCost === 0,
      priority: "normale",
      fixTo: `/azienda/ordini/${orderId}?tab=panoramica`,
    },
    {
      key: "mileage",
      label: actual.pendingMileageReimbursementsCount > 0
        ? t("{n} rimborsi km da approvare", { n: actual.pendingMileageReimbursementsCount })
        : t("Rimborsi km verificati"),
      taskLabel: "Verifica i rimborsi chilometrici",
      done: actual.pendingMileageReimbursementsCount === 0,
      priority: "alta",
      fixTo: "/azienda/personale?tab=richieste",
    },
  ], [actual.costs, actual.purchases, actual.warehouseMaterials, actual.pendingMileageReimbursementsCount, actual.revenue, materialiPianificati, manodoperaIncompleta, orderId, vehicleCosts, workStartDate, t]);
  const controlWorkflow = useOrderControlTasks(orderId, controlChecks);
  const completedControlChecks = controlWorkflow.controls.filter((check) => check.resolved).length;

  const marginColor = !quality.canShowMargin || confronto && confronto.margine < 0 ? "text-red-700 dark:text-red-400" :
    !confronto || quality.status === "partial" ? "text-orange-800 dark:text-orange-300" : "text-primary";

  // Cassa: usa il LORDO (IVA inclusa) quando fornito → stesso incassato del piano rate
  // ("€ Riepilogo" / "Avanzamento incassi"). Fallback al netto per retro-compatibilità.
  const cashColl = cashCollected ?? collectedAmount;
  const cashTot = cashTotal ?? totalAmount;
  const quadro = quadroPagamenti.data;
  const indicatori: IndicatoriCommessa = {
    avanzamento: avanzamentoPct,
    budgetIncompleto,
    escluse: structure.data?.storico?.esclusi,
    // Solo per la lettura. Non alimentare le stime a finire con un piano incompleto.
    parziale: budgetIncompleto && !previsto.isError && !previsto.isLoading && previsto.costo > 0 &&
      permessi.canViewCosts && permessi.canViewOrderAmounts ? {
        materiali: previsto.previsto.materiali, manodopera: previsto.previsto.manodopera,
        subappalti: previsto.previsto.ditte, provvigioni: Math.max(0, actual.commissions || 0),
        costi: Math.round((previsto.costo + Math.max(0, actual.commissions || 0))*100)/100,
      } : undefined,
    consegneAperte: !!daFatturare && (daFatturare.importo > 0 || daFatturare.importoFuori > 0 || daFatturare.righeSenzaValore > 0),
    cassa: !cassaIncerta && permessi.canViewOrderAmounts && permessi.canViewOrderPayables && quadro ? totaliQuadro(quadro) : null,
    fatturato: quadro?.crediti_misura?.fatturato,
    // Gli importi lordi arrivano solo dalla pagina della commessa: senza, meglio niente che un netto scambiato per lordo.
    incassi: cassaIncerta || !permessi.canViewOrderAmounts || cashCollected == null || cashTotal == null ? null
      : { incassato: cashCollected, manca: Math.max(0, cashTotal - cashCollected), a: `/azienda/ordini/${orderId}?tab=finanza&vista_economia=pagamenti` },
  };

  // Finché una qualsiasi fonte di costo è in caricamento (articoli dal genitore,
  // o dipendenti/squadre/provvigioni/errori), i costi sarebbero parziali → il
  // margine apparirebbe gonfiato (es. "100%"). Mostriamo uno skeleton: la card
  // di testata non deve MAI lampeggiare numeri sbagliati.
  const costsLoading = maturato.isLoading || itemsLoading || basePending || previsto.isLoading || direttiPerTipo.isLoading || direttiPerVoce.isLoading;
  if (baseError || maturato.isError || direttiPerVoce.isError || direttiPerTipo.isError) return <Card id="section-conto-economico" className="scroll-mt-24 rounded-2xl shadow-none"><CardContent className="p-4 text-sm text-muted-foreground">{t("Conto economico non disponibile: impossibile caricare tutti i costi.")}</CardContent></Card>;
  const chiaveVista = JSON.stringify([letturaConto?.ambitoEconomico, orderId, permessi.isLoading,
    permessi.canViewCosts, permessi.canViewOrderAmounts, permessi.canViewMargins, permessi.canViewOrderPayables,
    permessi.canViewWarehouse, permessi.canViewEmployees, permessi.canViewBilling, permessi.canViewOrders,
    permessi.canViewSubappaltatori, permessi.canViewSubappaltatoriAmministrazione]);
  if (letturaConto && letturaConto.stato !== "pronto") {
    const avviso = <AttesaConto lettura={letturaConto} />;
    return letturaConto.stato === "attesa" ? <VistaConto key={chiaveVista} attesa>{avviso}</VistaConto> : avviso;
  }
  if (letturaConto && !basePending && permessi.canViewCosts && impegniOda.isSuccess && registrati == null)
    return <div role="alert" className="p-4">{t("Impegni da riconciliare")} <button type="button" className="underline" onClick={() => void letturaConto.aggiorna()}>{t("Aggiorna")}</button></div>;
  if (costsLoading) {
    return (
      <Card id="section-conto-economico" className="scroll-mt-24 rounded-2xl shadow-none">
        <CardHeader className="space-y-0 p-3 sm:px-4">
          <TestataSezione dettoSopra icona={<TrendingUp />} titolo={t("Conto economico")} azioni={<Skeleton className="h-9 w-44" />} />
        </CardHeader>
        <CardContent className="p-3 pt-0 sm:px-4 sm:pb-4">
          <div className="grid gap-4 md:grid-cols-[minmax(0,1fr)_240px] md:items-center xl:grid-cols-[minmax(0,1fr)_300px]">
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2 sm:gap-3">
                <Skeleton className="h-16 rounded-lg" />
                <Skeleton className="h-16 rounded-lg" />
                <Skeleton className="h-16 rounded-lg" />
              </div>
              <Skeleton className="h-2 w-full rounded-full" />
            </div>
            <div className="flex h-[160px] items-center justify-center">
              <Skeleton className="h-[140px] w-[140px] rounded-full" />
            </div>
          </div>


      </CardContent>
      </Card>
    );
  }

  // Mobile: i tre numeri, gli avvisi e le voci di costo in riga. Grafico,
  // pianificato/consuntivo e barra incassi (già in testata) al computer.
  return (
    <VistaConto key={chiaveVista} attesa={false}>
    <Card id="section-conto-economico" className="scroll-mt-24 rounded-2xl shadow-none">
      <CardHeader className="space-y-0 p-3 sm:px-4">
        <TestataSezione dettoSopra icona={!confronto ? <AlertTriangle /> : confronto.margine >= 0 ? <TrendingUp /> : <TrendingDown />} titolo={t("Conto economico")}
          avvisi={!confronto && <span className={cn("text-xs font-semibold tabular-nums", marginColor)}>{t("Margine da verificare")}</span>}
          azioni={<Button type="button" variant="outline" size="sm" className="max-sm:hidden" onClick={() => void scaricaConto()} disabled={preparando || structure.isFetching || preventivo.isFetching || impegniOda.isLoading}
            title={t("Conto per voce, fasi, incassi e pagamenti: da stampare o salvare in PDF")}>
            {preparando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}{t("Scarica conto economico")}
          </Button>} />
        {documento && documento.ambito === ambitoPdf && (
          <PrintPreviewModal htmlContent={documento.html} fileName={documento.nome} title={t("Conto economico della commessa")}
            open onOpenChange={(o) => { if (!o) setDocumento(null); }} />
        )}
      </CardHeader>
      <CardContent className="p-3 pt-0 sm:px-4 sm:pb-4">
        {/* Il dettaglio si apre sopra il conto senza spostarne le righe. */}
        {(() => {
          const totale = controlWorkflow.controls.length;
          // I controlli operativi non certificano la quadratura del conto economico.
          const esclusi = structure.data?.storico?.esclusi ?? 0;
          const operai = (previsto.fonti?.allAssignments ?? []).filter(a => a.source === "employee" && (a.hours ?? 0) > 0);
          const esito = verificheMargine({
            contratto: actual.revenue, costi: actual.costs, impegno,
            fasi: previsto.fonti?.phases ?? [], fine: workEndDate,
            dateOrdini: impegniOda.data?.dateOrdini ?? [],
          });
          const incassi = `/azienda/ordini/${orderId}?tab=finanza&vista_economia=pagamenti`;
          const scaduto = permessi.canViewOrderAmounts && !cassaIncerta && quadro ? totaliQuadro(quadro).incassoScaduto : 0;
          const salSenzaFattura = !!quadro && permessi.canViewOrderAmounts
            && quadro.sal_cliente.some(s => (s.stato === "approvato" || s.stato === "firmato") && s.incassato === false)
            && !(Number(quadro.crediti_misura?.fatturato) > 0) && quadro.rate.every(r => !r.fattura);
          const verificheAperte = [
            salSenzaFattura && { testo: t("SAL approvato senza una fattura collegata al piano pagamenti"), azione: t("Apri incassi"), a: incassi },
            ...(permessi.canViewCosts ? impegniOda.data?.annullate ?? [] : []).map(o => ({
              testo: t("Ordine {numero}: una fattura di {importo} è stata annullata e non risulta rifatta. È un reso o va rifatta?",
                { numero: o.numero ?? "—", importo: formatCurrency(o.importo) }),
              nota: t("Se è un reso non serve altro. Se va rifatta, il costo previsto è più basso del vero finché non arriva la nuova fattura."),
              azione: t("Apri ordine"), a: `/azienda/ordini-acquisto/${o.id}`,
            })),
            permessi.canViewOrderAmounts && esito.eccessoFasi > 0 &&
              t("Venduto delle fasi superiore al contratto di {importo}", { importo: formatCurrency(esito.eccessoFasi) }),
            merceNonLetta && t("Controllo merce non fatturata non disponibile"),
            permessi.canViewCosts && impegniOda.isError && "Impegni di acquisto non disponibili",
            permessi.canViewMargins && permessi.canViewCosts && permessi.canViewOrderAmounts && esito.rischioDaImpegni > 0 &&
              t("Rischio a finire · {importo} di impegni di acquisto inclusi nei costi", { importo: formatCurrency(esito.rischioDaImpegni) }),
            controlWorkflow.isError && "Controlli non disponibili",
            quality.status !== "ready" && quality.label,
            budgetIncompleto && "Budget incompleto",
            permessi.canViewCosts && (employees.some(e => e.unpriced) || operai.some(a => a.cost_consuntivo === 0)) &&
              t("Ore lavorate senza costo"),
            permessi.canViewOrderAmounts && permessi.canViewCosts && actual.costs > 0 && actual.revenue <= 0 &&
              t("Costi registrati senza valore contrattuale"),
            permessi.canViewCosts && (avanzamentoPct ?? 0) >= 100 && actual.costs === 0 &&
              t("Lavori al 100% senza costi registrati"),
            permessi.canViewMargins && !workStartDate && t("Data di inizio mancante per il riparto della struttura"),
            permessi.canViewCosts && operai.some(a => a.planned_hours == null) && t("Ore pianificate mancanti"),
            controlloPersonale && "Costi del personale da verificare",
            salIncluso > 0 && actual.labor - conto.risorseDedicate.consuntivo > 0.005 &&
              "Confronta squadre e SAL residui prima di confermare i costi",
            quadro?.sal_cliente.some(s => (s.stato === "approvato" || s.stato === "firmato") && s.importo_totale == null)
              && "Progressivi SAL da verificare",
            permessi.canViewOrderPayables && (cassaIncerta || quadroPagamenti.isError) && "Cassa da riconciliare",
            permessi.canViewMargins && !!workStartDate && (esclusi > 0 ? `Riparto parziale · ${esclusi} commesse escluse`
              : structure.isError || strutturaPrevisione.maturata == null ? "Quota struttura non disponibile" : null),
          ].filter((v): v is AvvisoCommessa => !!v);
          const oda = impegniOda.data?.dettaglio ?? [];
          const importoTardivi = oda.filter(o => oltreFine(o.issue_date, workEndDate)).reduce((s, o) => s + o.registrato + o.impegno, 0);
          const tardivi = permessi.canViewCosts ? esito.dopoFine : 0;
          return (
            <BarraControlliCommessa key={orderId} orderId={orderId}
              superati={completedControlChecks} totale={totale}
              attesa={controlWorkflow.isLoading} errore={controlWorkflow.isError}
              avvisi={verificheAperte} numeroOrdini={tardivi}
              importoOrdini={importoTardivi} scaduto={scaduto > 0.005 ? { importo: scaduto, a: incassi } : undefined}
              ordini={tardivi > 0 && workEndDate && impegniOda.data && (
                <OrdiniTardivi fine={workEndDate} ordini={impegniOda.data.dettaglio} link={!!permessi.canViewOrders}
                  orderId={orderId} margine={permessi.canViewMargins && permessi.canViewOrderAmounts && permessi.canViewWarehouse && quality.canShowMargin ? actual.revenue - actual.costs : null} />
              )}
              operativi={<>
                  {controlWorkflow.controlsToCreate.length > 0 && !controlWorkflow.isError && (
                    <button type="button" onClick={controlWorkflow.createMissing}
                      disabled={controlWorkflow.isCreating || controlWorkflow.isLoading}
                      className="inline-flex items-center gap-1 font-semibold text-orange-700 hover:underline disabled:opacity-60">
                      {controlWorkflow.isCreating && <Loader2 className="h-3 w-3 animate-spin" />}
                      {t("Metti in agenda ({n})", { n: controlWorkflow.controlsToCreate.length })}
                    </button>
                  )}
                <ul className="divide-y rounded-lg border px-3">
                  {controlWorkflow.controls.map((check) => {
                    const state = CONTROL_STATE[check.state];
                    const Icon = check.resolved ? CheckCircle2 : Circle;
                    return (
                      <li key={check.key} className="flex min-w-0 flex-wrap items-center gap-2 py-2">
                        <Icon className={cn("h-3 w-3 shrink-0", state.icon)} />
                        <span className="text-foreground">{check.label}</span>
                        <span className={cn("shrink-0 text-xs", state.text)}>· {t(state.label)}</span>
                        {!check.resolved && (
                          <Link to={check.state === "scheduled" ? "/azienda/attivita" : check.fixTo}
                            className="ml-auto inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-orange-700 hover:underline">
                            {check.state === "scheduled" ? t("Apri") : t("Sistema")}<ArrowRight className="h-3 w-3" />
                          </Link>
                        )}
                      </li>
                    );
                  })}
                </ul>
              {controlWorkflow.isError && (
                <p className="mt-1 text-[11px] text-orange-800 dark:text-orange-300">{t("Le attività non sono disponibili; i controlli automatici restano attivi.")}</p>
              )}
              </>}
            />
          );
        })()}

          {vehicleCostsError && (
          <p className="mt-3 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
            {t("La stima dei mezzi non è disponibile; ricavi, costi diretti e margine restano invariati.")}
          </p>
        )}

        {/* Conto economico per macro-voci: preventivo, consuntivo, incidenze,
            struttura e margine netto (contoEconomicoCommessa). */}
        <div className="mt-3">
          {preventivo.isError && puoLeggereBudget && <button type="button" className="text-xs text-primary" onClick={()=>void preventivo.refetch()}>Budget del preventivo non disponibile · Riprova</button>}
          {controlloPersonale && <p role="alert" className="mb-2 text-xs text-orange-800 font-medium">{controlloPersonale}</p>}
          {maturato.isError && <p role="alert">{t("Ripartizione SAL non disponibile. La differenza resta tra i costi da classificare.")}</p>}
          {quadroPagamenti.isError || impegniOda.isError || subappaltiDaMaturare == null ?
            <p role="alert">{t("Previsione sospesa. Verifica gli ordini e gli importi dei subappalti.")}</p>
          : quadroPagamenti.isLoading || impegniOda.isLoading ? <Skeleton className="h-24" /> :
          <PrevisioneFineLavori suPrevisione={suPrevisione} aperturaConto={aperturaConto} lavoriTerminati={lavoriTerminati} indicatori={permessi.canViewOrderAmounts && permessi.canViewCosts ? indicatori : undefined} key={aperturaConto?.chiave ?? orderId} quotaMensile={mensileSimulazione} orderId={orderId} righe={conto.righe} ricavi={ricaviPrevisione} struttura={strutturaPrevisione}
            fontiGrafico={aziendaId && permessi.canViewMargins && permessi.canViewCosts && permessi.canViewOrderAmounts && quality.canShowMargin ? {
              azienda:aziendaId, ordine:orderId, ambito:ambitoPdf, personale:!!dettaglioPersonale,
              ordini:permessi.canViewWarehouse && permessi.canViewOrderPayables && impegniOda.isSuccess
                ? (impegniOda.data?.dettaglio ?? []).flatMap(o=>o.issue_date ? [{giorno:o.issue_date,valore:o.subtotal == null ? null : Number(o.subtotal)}] : []) : [],
              sal:permessi.canViewOrderPayables && quadroPagamenti.isSuccess ? (quadro?.sal_cliente ?? [])
                .filter(s=>s.data_emissione && (s.stato==="firmato" || s.stato==="approvato"))
                .sort((a,b)=>(a.numero_sal??0)-(b.numero_sal??0))
                .map(s=>({giorno:s.data_emissione!,valore:s.importo_totale})) : [],
            } : undefined}
            verifica={previsto.fonti && previsto.riconciliaPaghe && dettaglioPersonale && permessi.isAdmin &&
              permessi.canViewOrderAmounts && permessi.canViewCosts && quality.canShowMargin &&
              !previsto.isError && !previsto.isLoading ? {
                ordine: orderId, piano: previsto, merce: merceNonLetta ? undefined : daFatturare,
                mesi: storico?.mesi ?? null, registrati: registrati ?? null, sal: salConfermato ?? null,
                anomalie: [
                  ...quality.issues.filter(i=>i.code!=="labor_without_budget").map(i=>i.label),
                  ...(fattureVerificate===false || cassaIncerta ? [t("Fatture emesse")+" · "+t("Da verificare")] : []),
                  ...(materialiPianificati>0 && actual.purchases+actual.warehouseMaterials<=0 ? [t("Verifica materiali")] : []),
                  ...(vehicleCosts.vehiclesWithoutCost>0 ? [t("Noleggi e mezzi")+" · "+t("Da verificare")] : []),
                  ...(actual.pendingMileageReimbursementsCount>0 ? [t("{n} rimborsi km da approvare",{n:actual.pendingMileageReimbursementsCount})] : []),
                  ...(controlloPersonale ? [controlloPersonale] : []),
                ],
              } : undefined}
            riepilogoAcquisti={permessi.canViewCosts && permessi.canViewWarehouse && impegniOda.data && (
              <RiepilogoAcquisti orderId={orderId} netto={actual.purchases}
                registrato={impegniOda.data.registrato} impegno={impegniOda.data.impegno} />
            )}
            elencoCosti={!permessi.isLoading && permessi.canViewCosts && permessi.canViewOrderAmounts &&
              permessi.canViewOrderPayables && quality.canShowMargin ? (v,raggruppa) => {
                if (v.key === "materiali" && !permessi.canViewWarehouse) return null;
                if (v.key === "subappalti" && (!permessi.canViewSubappaltatori || !permessi.canViewSubappaltatoriAmministrazione)) return null;
                const riga = conto.righe.find(r => r.key === v.key);
                if (!riga || v.consuntivo == null) return null;
                return <CostiSostenuti raggruppa={raggruppa} orderId={orderId} voce={riga.key} totale={v.consuntivo}
                  fonti={previsto.fonti} ordini={impegniOda.data?.dettaglio ?? []} link={!!permessi.canViewOrders} fatturazione={!!permessi.canViewBilling}
                  squadre={costoSquadre} sal={dettagliVoci.subappalti?.find(r => r.id === "sal-incluso")?.value ?? 0} />;
              } : undefined}
            approfondimenti={previsto.fonti && permessi.canViewCosts ? {
              manodopera: dettaglioPersonale && (
                previsto.isError ? <p role="alert">Dettaglio operai non disponibile.</p> :
                previsto.isLoading ? <Skeleton className="h-8" /> :
                <>
                {previsto.riconciliaPaghe && permessi.isAdmin && permessi.canViewMargins && permessi.canViewOrderAmounts &&
                  <ManodoperaConto ordine={orderId} piano={previsto} ricavo={actual.revenue} costi={actual.costs}
                    budget={budgetIncompleto ? null : previsto.costo} impegniExtra={subappaltiDaMaturare}
                    merce={daFatturare} verificato={quality.canShowMargin && impegniOda.isSuccess && !merceNonLetta}
                    registrati={registrati ?? null} sal={salConfermato ?? null} baseContratto={baseContratto} chiusa={lavoriTerminati} />}
                <OperaiConto fonti={previsto.fonti} verifiche={verifiche} mostraCedolini={!!permessi.isAdmin}
                  totale={conto.righe.find(r => r.key === "manodopera")?.consuntivo ?? 0}
                  personale={direttiPerVoce.data?.manodopera ?? 0} />
                </>
              ),
            } : undefined}
            perFase={previsto.fonti && dettaglioPersonale && permessi.canViewCosts && permessi.canViewOrderAmounts && permessi.canViewEmployees &&
              permessi.canViewWarehouse && permessi.canViewSubappaltatoriAmministrazione && quality.canShowMargin
              ? totale => <FasiConto contratto={actual.revenue} orderId={orderId} fonti={previsto.fonti} totale={totale}/> : undefined}
            righeSubappalti={permessi.canViewCosts && permessi.canViewOrderAmounts && quality.canShowMargin &&
              permessi.canViewSubappaltatori && permessi.canViewSubappaltatoriAmministrazione && permessi.canViewOrderPayables
              ? (voce, colonne, celle) => <LottiCommessa orderId={orderId} voce={voce} colonne={colonne} celle={celle}
                  modifica={!!permessi.canEditOrders && !permessi.solaLettura} />
              : undefined}
            periodoStruttura={quality.canShowMargin && permessi.canViewCosts && permessi.canViewOrderAmounts &&
              storico?.periodo && structure.data ? {
                ...storico.periodo,
                elenco: structure.data.speseFisse ?? [],
              } : undefined}
            spese={quality.canShowMargin && permessi.canViewCosts && permessi.canViewOrderAmounts
              ? storico?.spese : undefined}
            riparto={quality.canShowMargin && permessi.canViewCosts && permessi.canViewOrderAmounts
              ? storico?.voci : undefined}
            dettagliTotali={{
              ricavi: <>
                <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs">
                  <span>{t("Contratto iniziale")} <strong>{importiRiservati ? "—" : formatCurrency(actual.baseRevenue)}</strong></span>
                  <span>{t("SAL confermato")} <strong>{salDocumentato == null ? "—" : formatCurrency(salDocumentato)}</strong></span>
                  {baseContratto && !importiRiservati && <span>{t("Contratto fatturato")} <strong>{formatCurrency(actual.revenue)}</strong></span>}
                </div>
                {actual.approvedVariations !== 0 && (
                  <p className="text-xs text-muted-foreground">
                    {t("Lavori extra approvati inclusi nei ricavi:")}{" "}
                    <strong className={actual.approvedVariations >= 0 ? "text-emerald-600" : "text-red-600"}>
                      {actual.approvedVariations > 0 ? "+" : ""}{formatCurrency(actual.approvedVariations)}
                    </strong>
                  </p>
                )}

                {cassaIncerta ? <p className="text-sm text-orange-800">{t("Incassi da riconciliare · verifica fatture e note di credito")}</p> :
                  indicatori.cassa ? <Flussi dati={indicatori}/> : permessi.canViewOrderAmounts &&
                    <p className="text-xs">Incassato {formatCurrency(cashColl)} · residuo contratto {formatCurrency(Math.max(0,cashTot-cashColl))}</p>}
              </>,
              costi: <>
                    {/* Merce consegnata e non ancora fatturata: fuori dal margine di proposito.
                        È una spesa già certa che il consuntivo non conosce finché la fattura non arriva. */}
                    {merceNonLetta && (
                      <p role="alert" className="text-xs text-orange-800 dark:text-orange-300">
                        {t("Controllo merce non fatturata non disponibile")}{" · "}
                        <button type="button" className="underline" onClick={() => void rileggiMerce()}>{t("Riprova")}</button>
                      </p>
                    )}
                    {!!daFatturare && (daFatturare.importo > 0 || daFatturare.righeSenzaValore > 0) && (
                      <p className="text-xs text-muted-foreground">
                        {t("Consegnato in cantiere, fattura non ancora arrivata:")}{" "}
                        <strong className="text-foreground">{formatCurrency(daFatturare.importo)}</strong>
                        {" "}<span>{daFatturare.bolle === 1
                          ? t("(1 bolla, fuori dal margine)")
                          : t("({n} bolle, fuori dal margine)", { n: daFatturare.bolle })}</span>
                        {daFatturare.righeSenzaValore > 0 && (
                          <>{" "}<span className="text-orange-800 dark:text-orange-300">
                            {daFatturare.righeSenzaValore === 1
                              ? t("1 riga senza prezzo: il totale è per difetto.")
                              : t("{n} righe senza prezzo: il totale è per difetto.", { n: daFatturare.righeSenzaValore })}
                          </span></>
                        )}
                      </p>
                    )}

                    {/* La fattura è arrivata ma il suo costo non è su questa commessa: quasi sempre una
                        fattura che copre più cantieri, che un costo solo non sa dividere. Senza questa riga
                        il materiale spariva da tutte e due le parti — non nel margine, non nell'attesa
                        (simulato su Demo 2 il 09/12/2026; sui dati veri erano 15 fatture, circa 21.300 €). */}
                    {!!daFatturare && daFatturare.importoFuori > 0 && (
                      <p className="text-xs text-orange-800 dark:text-orange-300">
                        {t("Fattura arrivata, ma il costo non è su questa commessa:")}{" "}
                        <strong>{formatCurrency(daFatturare.importoFuori)}</strong>
                        {" "}<span>{daFatturare.bolleFuori === 1
                          ? t("(1 bolla da sistemare)")
                          : t("({n} bolle da sistemare)", { n: daFatturare.bolleFuori })}</span>
                      </p>
                    )}

                    {quality.status !== "ready" && quality.issues.length > 0 && (
                      <p className="flex items-start gap-1.5 text-xs text-orange-800 dark:text-orange-300">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          <strong>{quality.label}</strong>: {quality.issues.map((issue) => issue.label).join(" · ")}.
                          {!quality.canShowMargin && t(" Il margine resta nascosto finché non esiste almeno un costo registrato.")}
                        </span>
                      </p>
                    )}
                    {actual.errors > 0 && (
                      <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {t("Errori/perdite registrati: {importo} — incidono sul margine.", { importo: formatCurrency(actual.errors) })}
                      </p>
                    )}
                    {confronto && confronto.margine < 0 && (
                      <p className="flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        {baseContratto ? t("I costi registrati superano il contratto fatturato.") : t("I costi registrati superano il SAL confermato.")}
                      </p>
                    )}
                  <details className="max-md:hidden">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground hover:text-foreground">{t("Confronto col previsto a questo punto dei lavori (vista precedente)")}</summary>
                    <div className="mt-2"><ContoEconomicoMacroVoci importiCliente={importiCliente} baseSal={salConfermato} baseContratto={baseContratto} conto={conto} mostraMargini={!!confronto && impegno === 0} trattenuta={permessi.canViewCosts ? trattenuta : null} mezziStimati={vehicleCosts.dataVisible && vehicleCosts.vehiclesUsed > 0 ? vehicleCosts : null} dettagli={dettagliVoci} /></div>
                  </details>

              </>,
              struttura: <>
                {structure.data?.criterio && <CriterioRipartoAzienda criterio={structure.data.criterio} />}
                <p className="text-xs font-medium">{origineBudget}{conto.struttura.preventivo != null && " · " + formatCurrency(conto.struttura.preventivo)}</p>
                {structure.isLoading && <Skeleton className="h-8" />}
                {quality.canShowMargin && structure.data && storico?.totale == null && structure.data.fixedCostsMonthly === 0 && (
                  <p className="mt-2 text-sm text-orange-800">{t("Nessuna spesa fissa residua in struttura. Verifica affitti, ufficio e magazzino prima di usare la stima.")}</p>
                )}
                {quality.canShowMargin && structure.data?.storico && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Stima sulle date lavori. {t("Retribuzioni del periodo, aliquote attuali. I mesi chiusi restano congelati.")} Spese fisse dalla data documento o scadenza.
                    In assenza di data iniziale il costo copre tutto il periodo.
                    {structure.data.storico.esclusi > 0 && <strong className="text-orange-800"> Riparto parziale · {structure.data.storico.esclusi} commesse escluse per date mancanti o incoerenti.</strong>}
                  </p>
                )}
                {quality.canShowMargin && structure.data && <AvvisiStruttura dati={structure.data} />}
                {quality.canShowMargin && !structure.isLoading && (!storico || storico.totale == null) && (
                  <p className="mt-2 text-sm">{structure.isError ? t("Struttura non disponibile") : !storico ? t("Verifica le date di inizio e fine lavori.") : t("Nessun costo di struttura disponibile per il periodo.")}</p>
                )}
                {quality.canShowMargin && storico && storico.totale != null && (
                  <details className="mt-3 rounded-lg border p-3 text-sm">
                    <summary className="cursor-pointer font-semibold">Ripartizione mensile · {formatCurrency(storico.totale)}</summary>
                    <p className="my-2">Ogni giorno la quota di struttura è divisa tra i cantieri attivi. L’intervallo indica il minimo e il massimo giornaliero.</p>
                    <table className="w-full text-right tabular-nums">
                      <thead><tr><th className="text-left">Mese</th><th>Giorni</th><th>Cantieri</th><th>Quota</th></tr></thead>
                      <tbody>{storico.righe.map(r => <tr key={r.mese} className="border-t">
                        <td className="py-1 text-left">{r.mese}{r.calcolataIl && <span className="block text-xs text-muted-foreground">{t("Congelato il {data}", { data: new Date(r.calcolataIl).toLocaleDateString(intlCampo()) })}</span>}</td><td>{r.giorni}</td><td>{r.min === r.max ? r.min : r.min + "–" + r.max}</td><td>{formatCurrency(r.quota)}</td>
                      </tr>)}</tbody>
                    </table>
                  </details>
                )}

              </>,
              margineDopo: permessi.canViewCosts && permessi.canViewOrderAmounts && quality.canShowMargin && (
                <div className="ce23">
                    {!!structure.data?.storico?.esclusi && (
                      <p className="my-1 text-xs text-orange-800">Riparto parziale · {structure.data.storico.esclusi} commesse escluse per date mancanti o incoerenti.</p>
                    )}
                    <details>
                      <summary className="cursor-pointer text-xs font-medium">{baseContratto ? "Simulazioni sul contratto fatturato" : "Simulazioni sul SAL confermato"}</summary>
                      <QuadroCantiere key={orderId} preferenze={orderId} conto={conto} compatto
                        base={confronto && impegno === 0 ? salConfermato ?? null : null}
                        etichetta={confronto && impegno === 0 ? baseContratto ? "Sul contratto fatturato" : "Su SAL confermato" : "In attesa di SAL o verifica impegni"} />
                  {confronto && storico && storico.mesi > 0 && (
                    <ScenarioStruttura key={orderId} sal={salConfermato!} margine={confronto.margine} mesi={storico.mesi} mensile={storico.totale == null ? null : storico.totale / storico.mesi} />
                  )}
                    </details>
                </div>
              ),
            }}
            impegniOda={ordiniPerVoce.impegno} subappaltiDaMaturare={subappaltiDaMaturare}
            maturatoStimato={salConfermato === undefined} maturatoDaContratto={baseContratto} trattenuta={permessi.canViewCosts ? trattenuta : null} mostraMargini={quality.canShowMargin} ricaviRiservati={importiRiservati} dettagli={dettagliVoci} />}
        </div>
      </CardContent>
    </Card>
    </VistaConto>
  );
}

const CONTROL_STATE = {
  automatic: {
    label: "Automatico",
    card: "border-emerald-100",
    icon: "text-emerald-600",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  verified: {
    label: "Verificato",
    card: "border-emerald-100",
    icon: "text-emerald-600",
    text: "text-emerald-700 dark:text-emerald-300",
  },
  scheduled: {
    label: "In agenda",
    card: "border-blue-200 bg-blue-50/40 dark:border-blue-900/60 dark:bg-blue-950/20",
    icon: "text-blue-600",
    text: "text-blue-700 dark:text-blue-300",
  },
  missing: {
    label: "Da sistemare",
    card: "border-allerta-200 bg-allerta-50/50 dark:border-allerta-900/60 dark:bg-allerta-950/20",
    icon: "text-allerta-500",
    text: "text-allerta-700 dark:text-allerta-300",
  },
} as const;

function ScenarioStruttura({ margine, mesi, mensile, sal }: { sal: number; margine: number; mesi: number; mensile: number | null }) {
  const [quota, setQuota] = useState("");
  const [extra, setExtra] = useState("0");
  const importo = (v: string) => /^\d+(?:[,.]\d{1,2})?$/.test(v.trim()) ? Number(v.trim().replace(",", ".")) : NaN;
  const [criterio, scegli] = useState("Storico o quota mensile");
  const [azienda, cambiaAzienda] = useState("");
  const [parte, cambiaParte] = useState("");
  const [totale, cambiaTotale] = useState("");
  const storico = criterio === "Storico o quota mensile";
  const percentuale = criterio === "Percentuale personalizzata";
  const denominatore = percentuale ? 100 : importo(totale);
  const numeratore = importo(parte);
  const riparto = quotaSimulata(importo(azienda), numeratore, denominatore) / mesi;
  const base = simulaStruttura(margine, mensile ?? NaN, mesi, 0);
  const scenario = simulaStruttura(margine, !storico ? riparto : quota === "" ? mensile ?? NaN : importo(quota), mesi, importo(extra));
  const delta = scenario && base ? Math.round((scenario.residuo - base.residuo) * 100) / 100 : null;
  const campo = "mt-1 block w-full rounded-md border bg-background px-3 py-2 text-right tabular-nums";
  return (
    <details className="mt-3 rounded-lg border p-4 text-sm">
      <summary className="cursor-pointer font-semibold">Simula il margine dopo i costi di struttura</summary>
      <p className="my-2 text-muted-foreground">Simulazione temporanea · Senza IVA</p>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <div>Criterio di simulazione
            <OfficeSelect label="Criterio di simulazione" className="mt-1 w-full" value={criterio}
              onValueChange={v=>{scegli(v);cambiaParte("");cambiaTotale("")}}
              options={["Storico o quota mensile","Ricavi maturati (€)","Ore lavorate","Costi diretti (€)","Giorni di attività","Percentuale personalizzata"].map(x=>({value:x,label:x}))}/>
          </div>
          {!storico ? <>
            <label className="block">Spese generali aziendali del periodo (€)
              <input className={campo} inputMode="decimal" value={azienda} onChange={e=>cambiaAzienda(e.target.value)}/>
            </label>
            <label className="block">{percentuale?"Quota commessa (%)":criterio+" · commessa"}
              <input className={campo} inputMode="decimal" value={parte} onChange={e=>cambiaParte(e.target.value)}/>
            </label>
            {!percentuale && <label className="block">{criterio} · tutte le commesse
              <input className={campo} inputMode="decimal" value={totale} onChange={e=>cambiaTotale(e.target.value)}/>
            </label>}
            <p className="text-xs text-muted-foreground">Usa lo stesso periodo e solo spese generali ancora da ripartire. La quota simulata sostituisce quella storica.</p>
          </> : <label className="block">Quota mensile della commessa (€)
            <input className={campo} inputMode="decimal" placeholder={mensile == null ? "Da definire" : formatCurrency(mensile)} value={quota} onChange={e => setQuota(e.target.value)} />
            <span className="text-xs text-muted-foreground">Lascia vuoto per usare il riparto storico di {fmtMesi(mesi)} mesi.</span>
          </label>}
          <label className="block">Costi diretti aggiuntivi totali (€)
            <input className={campo} inputMode="decimal" value={extra} onChange={e => setExtra(e.target.value)} />
            <span className="text-xs text-muted-foreground">Solo spese ancora assenti dai costi registrati.</span>
          </label>
          <button type="button" className="underline" onClick={() => { setQuota(""); setExtra("0"); scegli("Storico o quota mensile"); cambiaAzienda(""); cambiaParte(""); cambiaTotale(""); }}>Ripristina stima</button>
        </div>
        <output className="block rounded-lg bg-muted/50 p-4 tabular-nums" aria-live="polite">
          {scenario ? <>
            <span className="block">Margine simulato sul SAL</span>
            <strong className={scenario.residuo < 0 ? "text-xl text-red-700" : "text-xl"}>{formatCurrency(scenario.residuo)} · {(scenario.residuo * 100 / sal).toLocaleString("it-IT", { maximumFractionDigits: 1 })}%</strong>
            <span className="mb-3 block text-xs">{delta == null ? "Stima iniziale non disponibile" : delta === 0 ? "In linea con la stima iniziale" : (delta > 0 ? "+" : "") + formatCurrency(delta) + " rispetto alla stima iniziale"}</span>
            <span className="flex justify-between border-t py-1">Margine diretto <b>{formatCurrency(margine)}</b></span>
            <span className="flex justify-between">Struttura <b>− {formatCurrency(scenario.quota)}</b></span>
            <span className="flex justify-between">Costi aggiuntivi <b>− {formatCurrency(importo(extra))}</b></span>
          </> : "Indica importi positivi o zero, con al massimo due decimali e senza separatori delle migliaia."}
        </output>
      </div>
    </details>
  );
}
