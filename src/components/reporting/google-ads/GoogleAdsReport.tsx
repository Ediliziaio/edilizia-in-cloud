import { format } from "date-fns";
import { Link2, RefreshCw } from "lucide-react";
import { PaginaVuota } from "@/components/dashboard/PezziCruscotti";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { AdsCallCenterReportPanel } from "@/components/reporting/ads-callcenter/AdsCallCenterReportPanel";
import { AdsSalesReportPanel } from "@/components/reporting/ads-sales/AdsSalesReportPanel";
import TrendChart from "@/components/reporting/facebook-ads/TrendChart";
import { numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { AvvisoCampagne, NumeriCampagne, PeriodoCampagne, euroCampagne, finestraCampagne } from "@/components/reporting/shared/PezziCampagne";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { useAreaNavigate } from "@/hooks/useAreaNavigate";
import { useGoogleAdsReport } from "@/hooks/useGoogleAdsReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import GoogleAdsTable from "./GoogleAdsTable";

export default function GoogleAdsReport() {
  const t = useT();
  const navigate = useAreaNavigate();
  const report = useGoogleAdsReport();
  const { kpis: k, kpisPrev: p } = report;
  const finestra = finestraCampagne(report.dateRange);
  const loading = report.isLoading;
  /** Google dà le quote come frazione 0-1. */
  const quota = (v: number | null) => (v == null ? "—" : percentoReport(v * 100));

  const pannelliCrm = (
    <>
      <section aria-label={t("Fatturato generato e Costo per vendita Google Ads")}>
        <AdsSalesReportPanel provider="google" finestra={finestra} compact />
      </section>
      <section aria-label={t("Lead ads e chiamate Google Ads")}>
        <AdsCallCenterReportPanel provider="google" finestra={finestra} compact />
      </section>
    </>
  );
  const periodo = <PeriodoCampagne intervallo={report.dateRange} onScegli={report.setDateRange} />;

  if (report.erroreConto) return (
    <div role="alert" className="flex items-center gap-3">
      {t("Non riesco a controllare i collegamenti.")}
      <Button variant="outline" onClick={report.aggiorna}>{t("Riprova")}</Button>
    </div>
  );

  if (!report.isLoadingConn && !report.isConnected) return (
    <div className="space-y-4 max-sm:space-y-3">
      <ComandiPagina filtri={periodo} />
      <PaginaVuota icona={Link2} azione={<Button onClick={() => navigate("/azienda/impostazioni/integrazioni")}>{t("Collega Google Ads")}</Button>}>
        {report.connessione && !report.connessione.customer_id
          ? t("Il collegamento è avviato ma manca la scelta dell'account pubblicitario.")
          : t("Collega l'account Google Ads: qui vedrai quanto spendi e quanti contatti, trattative e contratti ne nascono.")}
      </PaginaVuota>
      {/* Quello che il CRM sa già dei contatti arrivati da Google. */}
      {pannelliCrm}
    </div>
  );

  const valuta = report.connessione?.customer_currency_code;
  if (valuta && valuta !== "EUR") return (
    <p role="status" className="p-4 text-sm">{t("Google Ads")} · {t("Valuta")} {valuta} · {t("Dati non disponibili")} (EUR)</p>
  );

  const ambito = report.level === "campaign" || (!report.percorso.campaignId && !report.percorso.adGroupId)
    ? t("tutto l'account")
    : report.percorso.adGroupId && report.level !== "ad_group"
      ? t("gruppo «{nome}»", { nome: report.percorso.adGroupName ?? "" })
      : t("campagna «{nome}»", { nome: report.percorso.campaignName ?? "" });

  return (
    <div className="space-y-4 max-sm:space-y-3">
      <ComandiPagina filtri={periodo} azioni={(
        <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={report.aggiorna} disabled={report.isFetching} aria-label={t("Aggiorna dati")}
          title={t("Richiede a Google i dati più recenti (altrimenti restano validi 15 minuti)")}>
          <RefreshCw className={cn(report.isFetching && "animate-spin")} aria-hidden="true" />{t("Aggiorna")}
        </Button>
      )} />
      {report.erroreCrm && <AvvisoCampagne grave titolo={t("I contatti non si sono caricati.")} righe={[]} />}
      {report.errore && <AvvisoCampagne grave titolo={t("Google Ads non ha restituito i dati")} righe={[report.errore]} />}
      {report.avvisi.length > 0 && <AvvisoCampagne titolo={t("Report parziale: Google non ha restituito alcuni dati")} righe={report.avvisi} />}

      {/* Senza risposta da Google non si mostrano zeri. */}
      {!report.errore && !report.erroreCrm && (
        <>
          <p className="px-1 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{report.connessione?.customer_descriptive_name || t("Account Google Ads")}</span> · {ambito}
            {report.aggiornatoAlle && ` · ${t("dati Google delle {ora}", { ora: format(new Date(report.aggiornatoAlle), "HH:mm") })}`}
          </p>
          <NumeriCampagne
            attesa={loading} attesaCrm={loading || report.isLoadingCrm}
            spesa={{ ora: k.spend, prima: p?.spend, nota: k.clicks > 0 ? t("{importo} a clic", { importo: euroCampagne(k.cpc) }) : t("nessun clic") }}
            nomeRisultati={t("Conversioni Google")} risultati={{ ora: k.conversions, prima: p?.conversions }}
            notaRisultati={k.conversions > 0 ? t("{importo} l'una", { importo: euroCampagne(k.cpa) }) : t("nessuna nel periodo")}
            crm={{ lead: k.lead_crm, costoLead: k.costo_lead_crm, trattative: k.opportunita, contratti: k.vinte, costoContratto: k.costo_vinta, valore: k.valore_vinto, spesa: k.spend }}
            altri={[
              { nome: t("Visualizzazioni"), valore: numeroReport(k.impressions, 0) },
              { nome: t("Clic"), valore: numeroReport(k.clicks, 0) },
              { nome: t("Clic ogni 100 visualizzazioni"), valore: k.impressions > 0 ? percentoReport(k.ctr, 2) : "—" },
              { nome: t("Valore conversioni"), valore: k.conversion_value > 0 ? euroCampagne(k.conversion_value) : "—", aiuto: t("ROAS: {n} — il valore registrato da Google diviso la spesa", { n: k.conversion_value > 0 ? numeroReport(k.roas, 2) : "—" }) },
              { nome: t("Quota impr."), valore: quota(k.search_is), aiuto: t("Su quante ricerche idonee gli annunci sono comparsi (rete di ricerca)") },
              { nome: t("Persa: budget"), valore: quota(k.lost_budget_is), aiuto: t("Ricerche perse perché il budget giornaliero finisce prima"), tono: (k.lost_budget_is ?? 0) > 0.2 ? "fare" : undefined },
              { nome: t("Persa: ranking"), valore: quota(k.lost_rank_is), aiuto: t("Ricerche perse per offerta o qualità dell'annuncio troppo basse") },
            ]}
          />
          {!loading && (k.lost_budget_is ?? 0) > 0.2 && (
            <AvvisoCampagne titolo={t("Il {quota} delle ricerche in cui potevi comparire è perso per budget: le campagne si fermano prima di fine giornata. Vedi la colonna «Persa: budget» per capire quali.", { quota: quota(k.lost_budget_is) })} />
          )}
          <GoogleAdsTable report={report} />
          <TrendChart dailySeries={report.daily} isLoading={loading} nomeConversioni="Conversioni" />
        </>
      )}
      {pannelliCrm}
    </div>
  );
}
