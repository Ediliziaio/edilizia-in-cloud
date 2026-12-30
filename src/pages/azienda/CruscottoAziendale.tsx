/**
 * Cruscotto → Economico. Rifatto il 23/12/2026: solo soldi, un numero una volta sola, con la stessa
 * regola delle pagine da cui viene (Commesse per acquisito e margini, Previsionale per lo scaduto e
 * i soldi in arrivo). Titolo, schede e periodo stanno nella cornice comune (`CorniceCruscotti`).
 */
import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { indicatoriEconomiciVisibili } from "@/lib/authorization/consultazioniAccess";
import { useCruscottoAuthorization } from "@/hooks/useCruscottoAuthorization";
import { Building2, ListChecks } from "lucide-react";
import { AndamentoAnno, type MeseAndamento } from "@/components/cruscotto/economico/AndamentoAnno";
import { SoldiInArrivo } from "@/components/cruscotto/economico/SoldiInArrivo";
import { altriNumeri } from "@/components/cruscotto/economico/altriNumeri";
import { DrilldownDrawer, type DrilldownType } from "@/components/cruscotto/DrilldownDrawer";
import { EmptyStateGuide } from "@/components/cruscotto/EmptyStateGuide";
import { CommesseGeneraliCruscotto } from "@/components/cruscotto/generali/CommesseGeneraliCruscotto";
import { IndicatoriGuida } from "@/components/cruscotto/IndicatoriGuida";
import { MarginalitaWidget } from "@/components/cruscotto/MarginalitaWidget";
import { PuntoDiPareggio } from "@/components/cruscotto/PuntoDiPareggio";
import { ScadutoPerEtaWidget } from "@/components/cruscotto/ScadutoPerEtaWidget";
import { SectionErrorBoundary } from "@/components/cruscotto/SectionErrorBoundary";
import { alPosto, type PropsArea } from "@/components/dashboard/areaPronta";
import { PaginaCruscotto } from "@/components/dashboard/PaginaCruscotto";
import { AvvisoDati, DaGuardare, Pannello } from "@/components/dashboard/PezziCruscotti";
import { QuandoSiVede } from "@/components/dashboard/QuandoSiVede";
import { SedeFilterBar } from "@/components/sedi/SedeFilterBar";
import { SedeIncidenzaTable } from "@/components/sedi/SedeIncidenzaTable";
import { useBillingMode } from "@/contexts/BillingModeContext";
import { useDashboardBillingKPI } from "@/hooks/billing/useDashboardBillingKPI";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCruscottoData } from "@/hooks/useCruscottoData";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useForecastLedger } from "@/hooks/useForecastLedger";
import { useMargineCantieri } from "@/hooks/useMargineCantieri";
import { usePermissions } from "@/hooks/usePermissions";
import { useSediAnalytics } from "@/hooks/useSediAnalytics";
import { supabase } from "@/integrations/supabase/client";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";
import { attenzioniEconomiche } from "@/lib/cruscotto/attenzioniEconomiche";
import { intervalloInParole, usePeriodoCruscotti } from "@/lib/cruscotto/periodoCruscotti";
import { soldiInArrivo, usciteEntro } from "@/lib/cruscotto/soldiInArrivo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { fontiNonLette } from "@/lib/finance/caricaPrevisionale";
import { incassiScaduti, scadutoPerEtaDaIncassi } from "@/lib/finance/incassiScaduti";
import { importoVisibile, safeNumber } from "@/lib/numberUtils";
import { queryKeys } from "@/lib/queryKeys";
import { numeriInCima } from "@/pages/azienda/ComeStiamoAndando";

/**
 * Il conto per sede, solo per chi ne ha più d'una. Un componente a sé: la lettura parte quando si vede.
 * È contato mese per mese: un periodo che comincia a metà mese perdeva il primo, quindi parte dal suo giorno 1.
 */
function ContoPerSede({ da, a }: { da: string; a: string }) {
  const t = useT();
  const periodo = { da: `${da.slice(0, 8)}01`, a };
  const { data } = useSediAnalytics(periodo);
  if ((data?.sedi?.length ?? 0) < 2) return null;
  return (
    <SectionErrorBoundary sectionName={t("Conto per sede")}>
      <Pannello icona={Building2} tinta="acqua" titolo={t("Conto per sede")} nota={t("mesi interi")} azione={<SedeFilterBar />} className="max-sm:hidden">
        <SedeIncidenzaTable periodo={periodo} />
      </Pannello>
    </SectionErrorBoundary>
  );
}

export default function CruscottoAziendale() {
  return <AreaEconomico>{(area) => <PaginaCruscotto scheda="economico" area={area} />}</AreaEconomico>;
}

export function AreaEconomico({ incorporata, children }: PropsArea) {
  const tr = useT();
  const perms = usePermissions();
  const indicatoriVisibili = indicatoriEconomiciVisibili(perms);
  const permessiCruscotto = useCruscottoAuthorization();
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const effectiveCompanyId = useEffectiveCompanyId();
  const { isNative } = useBillingMode();
  const periodo = usePeriodoCruscotti();
  const cruscotto = useCruscottoData();
  const { finance, workOrders, companyTargets, vendutoMesi, isLoading, error } = cruscotto;
  const fatture = useDashboardBillingKPI(effectiveCompanyId, isNative);
  const fatturazione = fatture.data;
  const [drilldown, setDrilldown] = useState<DrilldownType>(null);

  // ── Cosa può vedere chi guarda ────────────────────────────────────────
  const conAcquisito = perms.isAdmin || perms.canViewOrderAmounts;
  const conMargini = perms.isAdmin || perms.canViewMargins;
  const showFinanza = perms.isAdmin || perms.canViewPrimaNota || perms.canViewBilling || perms.canViewCosts || perms.canViewTesoreria;
  // Il Previsionale ha il suo permesso: senza, il numero resta ma non porta da nessuna parte.
  const previsionaleUrl = perms.isAdmin || perms.canViewForecast ? "/azienda/previsionale" : undefined;

  // ── I dodici mesi: incassato dal database, acquisito con la regola di Commesse ──
  const andamento = useQuery({
    queryKey: ["cruscotto-executive-trend-12m", effectiveCompanyId],
    enabled: !!effectiveCompanyId && !isMobile,
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const { data, error: errore } = await supabase.rpc("cruscotto_trend_12m" as never, { p_company_id: effectiveCompanyId } as never);
      if (errore) throw errore;
      return (data ?? []) as unknown as Array<{ mese_key: string; incassato: number | null }>;
    },
  });
  const mesi = useMemo<MeseAndamento[]>(() => {
    const incassi = new Map((andamento.data ?? []).map((r) => [r.mese_key, importoVisibile(r.incassato)]));
    const oggi = new Date();
    return Array.from({ length: 12 }, (_, indice) => {
      // dal primo del mese: a fine mese (29-31) setMonth saltava un mese e ne ripeteva un altro
      const primo = new Date(oggi.getFullYear(), oggi.getMonth() - (11 - indice), 1);
      const key = `${primo.getFullYear()}-${String(primo.getMonth() + 1).padStart(2, "0")}`;
      return {
        key,
        mese: `${primo.toLocaleDateString(intlCampo(), { month: "short" }).replace(".", "")} '${String(primo.getFullYear()).slice(-2)}`,
        acquisito: vendutoMesi?.get(key) ?? 0,
        incassato: incassi.has(key) ? incassi.get(key) : 0,
      };
    });
  }, [andamento.data, vendutoMesi]);

  // ── Previsionale: scaduto, età, soldi in arrivo ───────────────────────
  // Lo scaduto da incassare con la regola del Previsionale (08/11/2026): stessa funzione della sua
  // pagina, quindi stesso numero. In cima, in «Da guardare oggi» e per età.
  const previsionale = useForecastLedger();
  const scadutoTesoreria = useMemo(() => {
    const d = previsionale.data;
    if (!d) return null;
    return scadutoPerEtaDaIncassi(incassiScaduti(d.movements, d.today), d.today);
  }, [previsionale.data]);
  // 18/12/2026: se il Previsionale non si legge lo scaduto NON è zero. In cima si ripiega sulle
  // sole rate delle commesse (un numero vero, ma parziale): il riquadro scrive cosa non è stato
  // letto, sopra c'è un avviso, e lo scaduto per età scrive «dato non disponibile».
  const previsionaleNonLetto = previsionale.isError && !previsionale.data;
  // Senza il permesso sugli importi le rate arrivano senza cifra (24/12/2026): si contano come le altre, ma il totale non è zero, manca.
  const importiNascosti = previsionaleNonLetto ? cruscotto.operations.overdueAmount === null : !!previsionale.data?.importiNascosti;
  const colonneSoldi = useMemo(() => (previsionale.data ? soldiInArrivo(previsionale.data) : null), [previsionale.data]);
  const scaduto = {
    totale: previsionaleNonLetto ? cruscotto.operations.overdueAmount : scadutoTesoreria?.totale ?? 0,
    quanti: previsionaleNonLetto ? cruscotto.operations.overduePayments
      : (scadutoTesoreria?.rate ?? 0) + incassiScaduti(previsionale.data?.nascosti?.movements ?? [], previsionale.data?.today ?? "").length,
    caricando: previsionale.isLoading,
    fontiMancanti: previsionaleNonLetto ? [tr("scadenze e fatture del Previsionale")] : previsionale.data ? fontiNonLette(previsionale.data) : [],
    url: previsionaleUrl,
    ...(importiNascosti ? { totale: null } : {}),
  };

  // ── Margini: una lettura per il numero, l'elenco e gli avvisi ─────────
  const soglia = safeNumber(companyTargets?.alert_margin_min_pct);
  const margine = useMargineCantieri({
    companyId: effectiveCompanyId, commesseAnno: cruscotto.commesseAnno, lavori: workOrders, soglia, attivo: conMargini && !isLoading,
  });

  const attenzioni = useMemo(() => attenzioniEconomiche({
    scaduto: {
      totale: scaduto.totale, quanti: scaduto.quanti,
      oltre90: previsionaleNonLetto || importiNascosti ? 0 : scadutoTesoreria?.fasce[3]?.importo ?? 0,
      ritardoMedio: previsionaleNonLetto || importiNascosti ? null : scadutoTesoreria?.ritardoMedio ?? null,
      url: previsionaleUrl ?? (perms.canViewTesoreria ? "/azienda/tesoreria" : "/azienda/ordini"),
    },
    uscite: showFinanza ? {
      scadute: colonneSoldi?.[0]?.uscite ?? 0,
      entroSetteGiorni: previsionale.data ? usciteEntro(previsionale.data, 7) : 0,
      url: previsionaleUrl ?? (perms.canViewScadenzario ? "/azienda/scadenzario" : "/azienda/costi"),
    } : { scadute: 0, entroSetteGiorni: 0, url: "" },
    margini: { soglia, sottoSoglia: margine.margini?.sottoSoglia ?? [], senzaCosti: margine.margini?.senzaCosti ?? 0 },
    fatture: { bozze: fatturazione?.fatture_in_bozza ?? 0, proforma: fatturazione?.proforma_aperti ?? 0 },
  }, tr), [scaduto.totale, scaduto.quanti, previsionaleNonLetto, importiNascosti, scadutoTesoreria, previsionaleUrl, perms.canViewTesoreria, perms.canViewScadenzario, showFinanza, colonneSoldi, previsionale.data, soglia, margine.margini, fatturazione, tr]);

  // ── Azienda appena aperta: la guida al posto di una pagina di zeri ────
  const hasOrders = workOrders.length > 0 || finance.revenueThisMonth > 0;
  const hasLeads = (cruscotto.marketing?.kpi?.leads_total ?? 0) > 0;
  const hasCosts = finance.supplierDebt > 0 || finance.thisMonthOutflow > 0;
  const isDataEmpty = !isLoading && !error && !hasOrders && !hasLeads && !hasCosts
    && finance.pendingRevenue === 0 && !finance.collectedInPeriod && !fatturazione?.fatture_emesse_mese;
  if (isDataEmpty && !incorporata) return <>{children(alPosto(<EmptyStateGuide hasOrders={hasOrders} hasLeads={hasLeads} hasCosts={hasCosts} />))}</>;

  const nomePeriodo = periodo.preset === "custom" ? intervalloInParole(periodo.da, periodo.a) : tr(periodo.nome);
  const giorno = (d: Date) => d.toLocaleDateString("en-CA");
  const riprovaPrevisionale = () => { void previsionale.refetch(); };

  return (
    <>
      {children({
        avviso: (error || previsionaleNonLetto) && (
          <div className="space-y-3">
            {error && (
              <AvvisoDati grave onRiprova={() => { void queryClient.invalidateQueries({ queryKey: queryKeys.cruscotto.all }); }}>
                {tr("Errore nel caricamento dei dati. Riprova tra qualche secondo.")}
              </AvvisoDati>
            )}
            {previsionaleNonLetto && (
              <AvvisoDati onRiprova={riprovaPrevisionale}>
                {tr("Lo scaduto completo non è disponibile: il Previsionale non risponde. «Scaduto da incassare» qui sotto conta solo le rate delle commesse, senza le altre scadenze e le fatture.")}
              </AvvisoDati>
            )}
          </div>
        ),
        numeri: {
          ...numeriInCima({
            t: tr,
            dati: cruscotto,
            periodo: nomePeriodo,
            scaduto,
            margini: { dati: margine.margini, caricando: margine.caricando, errore: !!margine.errore },
            conAcquisito,
            conMargini,
            incassiUrl: perms.isAdmin || perms.canViewTesoreria ? "/azienda/tesoreria" : undefined,
            onAcquisito: () => { if (permessiCruscotto.detail) setDrilldown("revenue"); },
          }),
          ...altriNumeri({
            t: tr,
            colonne: showFinanza && colonneSoldi,
            attesa: previsionale.isLoading,
            nonLette: previsionaleNonLetto,
            url: previsionaleUrl,
            fatture: isNative && (perms.isAdmin || perms.canViewBilling) && {
              importo: fatturazione?.fatturato_mese ?? 0, iva: fatturazione?.fatturato_mese_iva, totale: fatturazione?.fatturato_mese_totale, quante: fatturazione?.fatture_emesse_mese ?? 0, attesa: fatture.isLoading, errore: fatture.isError && !fatturazione,
            },
          }),
        },
        pannelli: {
          andamento: (
            <SectionErrorBoundary sectionName={tr("Andamento")}>
              <AndamentoAnno
                mesi={mesi}
                conAcquisito={conAcquisito}
                attesa={andamento.isLoading || isLoading}
                errore={andamento.isError || !!cruscotto.vendutoError}
                onRiprova={() => { void andamento.refetch(); void queryClient.invalidateQueries({ queryKey: queryKeys.cruscotto.all }); }}
              />
            </SectionErrorBoundary>
          ),
          "da-guardare": (
            <Pannello icona={ListChecks} tinta={TINTA_DI.daFare} titolo={tr("Da guardare oggi")}>
              <DaGuardare voci={attenzioni} attesa={isLoading || previsionale.isLoading || margine.caricando} />
            </Pannello>
          ),
          soldi: showFinanza && (
            <SoldiInArrivo colonne={colonneSoldi} attesa={previsionale.isLoading} nonLetto={previsionaleNonLetto} onRiprova={riprovaPrevisionale} url={previsionaleUrl} />
          ),
          margini: conMargini && (
            <SectionErrorBoundary sectionName={tr("Margine per commessa")}>
              <MarginalitaWidget margini={margine.margini} attesa={isLoading || margine.caricando} errore={!!margine.errore} onRiprova={() => { void margine.riprova(); }} />
            </SectionErrorBoundary>
          ),
          // Niente di scaduto, o importi che chi guarda non vede: il riquadro non c'è, e chi dispone la pagina lo sa prima di lasciargli il posto.
          scaduto: showFinanza && !importiNascosti && (previsionale.isLoading || previsionaleNonLetto || scaduto.quanti > 0) && (
            <ScadutoPerEtaWidget
              scaduto={scadutoTesoreria ?? { fasce: [], totale: 0, rate: 0, ritardoMedio: null }}
              isLoading={previsionale.isLoading}
              nonDisponibile={previsionaleNonLetto}
              onRiprova={riprovaPrevisionale}
              url={previsionaleUrl}
            />
          ),
          indicatori: indicatoriVisibili && (
            <QuandoSiVede altezza={260}><SectionErrorBoundary sectionName={tr("I numeri che comandano")}><IndicatoriGuida /></SectionErrorBoundary></QuandoSiVede>
          ),
          pareggio: indicatoriVisibili && showFinanza && (
            <QuandoSiVede altezza={260}><SectionErrorBoundary sectionName={tr("Punto di pareggio")}><PuntoDiPareggio /></SectionErrorBoundary></QuandoSiVede>
          ),
          // Appalti e operazioni immobiliari: solo per chi ha acceso le commesse generali, e solo se ne ha.
          generali: (
            <QuandoSiVede altezza={40}><SectionErrorBoundary sectionName={tr("Commesse generali")}><CommesseGeneraliCruscotto /></SectionErrorBoundary></QuandoSiVede>
          ),
          sedi: indicatoriVisibili && showFinanza && (
            <QuandoSiVede altezza={40}><ContoPerSede da={giorno(periodo.da)} a={giorno(periodo.a)} /></QuandoSiVede>
          ),
        },
        finestre: <DrilldownDrawer type={permessiCruscotto.detail ? drilldown : null} onClose={() => setDrilldown(null)} dateFrom={periodo.da} dateTo={periodo.a} acquisito={cruscotto.acquisitoPeriodo} />,
      })}
    </>
  );
}
