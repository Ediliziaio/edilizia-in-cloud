import { AvvisoCampagne, NumeriCampagne, euroCampagne } from "@/components/reporting/shared/PezziCampagne";
import { numeroReport, percentoReport } from "@/components/reporting/PezziReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ReportKpis } from "@/lib/metaAdsReportModel";

export default function KPIGrid({ kpis, kpisPrev: p, isLoading, isLoadingCrm }: { kpis: ReportKpis; kpisPrev: ReportKpis | null; isLoading: boolean; isLoadingCrm: boolean }) {
  const t = useT();
  const crmLoading = isLoading || isLoadingCrm;
  // Lead che Meta conta ma che nel CRM non risultano legati a un'inserzione:
  // lead persi per strada, o arrivati prima che il collegamento funzionasse.
  const mancanti = kpis.leads - kpis.lead_crm;
  const mostraMancanti = !crmLoading && kpis.leads >= 5 && mancanti > kpis.leads * 0.2;
  return (
    <div className="space-y-3">
      <NumeriCampagne
        attesa={isLoading} attesaCrm={crmLoading}
        spesa={{ ora: kpis.spend, prima: p?.spend, nota: t("{importo} ogni mille visualizzazioni", { importo: euroCampagne(kpis.cpm) }) }}
        nomeRisultati={t("Lead Meta")} risultati={{ ora: kpis.leads, prima: p?.leads }}
        notaRisultati={kpis.leads > 0 ? t("{importo} l'uno", { importo: euroCampagne(kpis.cpl) }) : t("nessuno nel periodo")}
        crm={{ lead: kpis.lead_crm, costoLead: kpis.costo_lead_crm, trattative: kpis.opportunita, contratti: kpis.vinte, costoContratto: kpis.costo_vinta, valore: kpis.valore_vinto, spesa: kpis.spend }}
        altri={[
          { nome: t("Visualizzazioni"), valore: numeroReport(kpis.impressions, 0) },
          { nome: t("Persone raggiunte"), valore: numeroReport(kpis.reach, 0) },
          { nome: t("Volte a persona"), valore: kpis.reach > 0 ? numeroReport(kpis.frequency) : "—", aiuto: t("Volte in media che la stessa persona ha visto gli annunci"), tono: kpis.frequency > 4 ? "fare" : undefined },
          { nome: t("Clic sul link"), valore: numeroReport(kpis.link_clicks, 0) },
          { nome: t("Clic ogni 100 visualizzazioni"), valore: kpis.impressions > 0 ? percentoReport(kpis.ctr, 2) : "—" },
          { nome: t("Costo per clic"), valore: kpis.link_clicks > 0 ? euroCampagne(kpis.cpc) : "—" },
        ]}
      />
      {mostraMancanti && (
        <AvvisoCampagne titolo={t("Meta conta {leads} lead, nel CRM ne risultano {lead_crm} collegati a un'inserzione: controlla la sincronizzazione dei moduli.", { leads: numeroReport(kpis.leads), lead_crm: numeroReport(kpis.lead_crm) })} />
      )}
    </div>
  );
}
