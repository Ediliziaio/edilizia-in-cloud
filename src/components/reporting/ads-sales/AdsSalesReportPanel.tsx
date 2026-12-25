import { Dato, FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Vuoto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { CosaConta, Piattaforma, TABELLA_REPORT, importoReport, numeroReport } from "@/components/reporting/PezziReport";
import { useState } from "react";
import { quoteMarginCents, type CommercialQuoteRow } from "@/lib/reporting/commercialPerformanceReport";
import type { FinestraAds } from "@/lib/reporting/reportRows";
import {
  AlertTriangle,
  CalendarCheck,
  Euro,
  Target,
  Trophy,
  Users,
} from "lucide-react";

import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useAuth } from "@/contexts/AuthContext";
import { useAdsSalesReport } from "@/hooks/useAdsSalesReport";
import type { AdsSalesProviderFilter } from "@/lib/reporting/adsSalesReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function AdsSalesReportPanel({
  provider = "all",
  daysBack = 180, finestra,
  compact = false, offerte,
  className, senzaTitolo,
}: {
  provider?: AdsSalesProviderFilter;
  daysBack?: number; finestra?: FinestraAds;
  compact?: boolean; offerte?: CommercialQuoteRow[];
  className?: string;
  /** Dentro un approfondimento, che il titolo ce l'ha già. */
  senzaTitolo?: boolean;
}) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const companyId = effectiveCompany?.id;
  const { rows, totals, isLoading, error, refetch } = useAdsSalesReport({ companyId, provider, daysBack, finestra });
  const [tutte,espandi]=useState(false);
  const visibleRows = compact && !tutte ? rows.slice(0, 6) : rows;

  if (error) return <div role="alert" className="flex items-center gap-2 rounded-lg border p-3 text-sm">
    <AlertTriangle className="size-4" /> {t("Dati delle campagne non disponibili")}
    <button className="underline" onClick={() => void refetch()}>{t("Riprova")}</button>
  </div>;
  const corpo = (
      <div className="space-y-3">
        <FasciaNumeri>
          <MetricTile icon={Euro} label={t("Venduto")} value={importoReport(totals.revenueCents)} loading={isLoading} />
          <MetricTile icon={Trophy} label={t("Vendite")} value={String(totals.won)} loading={isLoading} />
          <MetricTile icon={CalendarCheck} label={t("Costo per appuntamento")} value={formatCostMetric(totals.costPerAppointmentCents, totals.spendCents, totals.appointments)} loading={isLoading} />
          <MetricTile icon={Target} label={t("Costo per vendita")} value={formatCostMetric(totals.costPerSaleCents, totals.spendCents, totals.won)} loading={isLoading} />
          {!compact && (
            <>
              <MetricTile icon={Users} label={t("Contatti")} value={String(totals.leads)} loading={isLoading} />
              <MetricTile icon={Target} label={t("Opportunità")} value={String(totals.opportunities)} loading={isLoading} />
              <MetricTile icon={CalendarCheck} label={t("Appuntamenti")} value={String(totals.appointments)} loading={isLoading} />
              <MetricTile icon={Euro} label={"ROAS"} value={formatRoas(totals)} loading={isLoading} />
            </>
          )}
        </FasciaNumeri>
        <CosaConta voci={["venditeCampagne"]} />

        {offerte && <p className="text-xs text-muted-foreground">{t("Margine stimato dei preventivi creati e firmati nel periodo dai nuovi lead, al netto della spesa registrata. «—» se mancano costi, firme o margini. Verifica le revisioni prima di confrontare le campagne.")}</p>}
        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : visibleRows.length === 0 ? (
          <Vuoto>
            {t("Nessuna vendita attribuita nel periodo. Quando i contatti hanno UTM, ID Meta, GCLID o campagna Google, qui compaiono costo appuntamento, costo vendita e valore venduto.")}
          </Vuoto>
        ) : (
          <div className={TABELLA_REPORT}>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t("Piattaforma")}</TableHead>
                  <TableHead>{t("Campagna")}</TableHead>
                  <TableHead>{t("Sorgente")}</TableHead>
                  <TableHead className="text-right">{t("Contatti")}</TableHead>
                  <TableHead className="text-right">{t("Appuntamenti")}</TableHead>
                  <TableHead className="text-right">{t("Vendite")}</TableHead>
                  <TableHead className="text-right">{t("Spesa")}</TableHead>
                  <TableHead className="text-right">{t("Venduto")}</TableHead>
                  <TableHead className="text-right">{t("Costo per contatto")}</TableHead>
                  <TableHead className="text-right">{t("Costo per vendita")}</TableHead>
                  {offerte && <TableHead className="text-right">{t("Margine dopo la spesa")}</TableHead>}
                  <TableHead className="text-right">ROAS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibleRows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell>
                      <Piattaforma nome={row.platform} />
                    </TableCell>
                    <TableCell><span className="block max-w-[22rem] truncate font-medium" title={row.campaignName}>{row.campaignName}</span></TableCell>
                    <TableCell className="text-xs text-muted-foreground">{row.sourceLabel}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.leads}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.appointments}</TableCell>
                    <TableCell className="text-right tabular-nums font-medium">{row.metrics.won}</TableCell>
                    <TableCell className="text-right tabular-nums">{row.metrics.spendCents ? importoReport(row.metrics.spendCents) : "—"}</TableCell>
                    <TableCell className="text-right tabular-nums font-semibold">
                      {importoReport(row.metrics.revenueCents)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatCostMetric(row.metrics.costPerLeadCents, row.metrics.spendCents, row.metrics.leads)}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatCostMetric(row.metrics.costPerSaleCents, row.metrics.spendCents, row.metrics.won)}
                    </TableCell>
                    {offerte && <TableCell className="text-right tabular-nums">{(()=>{
                      const ids=new Set(row.leadIds);
                      const firmate=offerte.filter(q=>q.contact_id && ids.has(q.contact_id) && q.signed_at && !q.refused_at &&
                        !/^(cancelled|annullata|expired|scaduta|lost|rejected)$/.test(q.status??"") &&
                        (!finestra || (Date.parse(q.signed_at)>=Date.parse(finestra.da) && Date.parse(q.signed_at)<=Date.parse(finestra.a))));
                      const margini=firmate.map(quoteMarginCents);
                      const linked=firmate.map(q=>q.opportunity_id).filter(Boolean);
                      if(!row.metrics.spendCents || !margini.length || margini.includes(null) || new Set(linked).size!==linked.length) return "—";
                      return importoReport(margini.reduce<number>((s,m)=>s+(m??0),0)-row.metrics.spendCents);
                    })()}</TableCell>}
                    <TableCell className="text-right tabular-nums">{formatRoas(row.metrics)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {compact && rows.length>6 && <button type="button" className="py-2 text-xs font-semibold text-muted-foreground hover:text-foreground" onClick={()=>espandi(!tutte)}>{t(tutte?"Mostra le prime sei":"Mostra tutte le campagne")} · {rows.length}</button>}
          </div>
        )}
      </div>
  );
  if (senzaTitolo) return corpo;
  return <Pannello icona={Trophy} titolo={t("Vendite dalle campagne")} nota={finestra ? undefined : t("Ultimi {daysBack} giorni", { daysBack })} tinta="blu" className={className}>{corpo}</Pannello>;
}

function MetricTile({
  icon: Icon,
  label,
  value,
  loading,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  loading: boolean;
}) {
  return <Dato nome={label} valore={value} icona={Icon} inAttesa={loading} />;
}

/** Senza spesa, o senza niente da dividere, il costo non esiste: «—», non «0 €». */
function formatCostMetric(cents: number, spendCents: number, denominator: number) {
  return denominator > 0 && spendCents > 0 ? importoReport(cents) : "—";
}

function formatRoas(metrics: { spendCents: number; roas: number | null }) {
  return metrics.spendCents > 0 && metrics.roas !== null ? `${numeroReport(metrics.roas, 2)}x` : "—";
}
