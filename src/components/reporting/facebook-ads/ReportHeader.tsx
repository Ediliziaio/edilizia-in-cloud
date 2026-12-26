/** I comandi del report Meta, nella testata della pagina: account, periodo, colonne, esportazione. */
import { useState } from "react";
import { Download, RefreshCw, Settings2 } from "lucide-react";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { PeriodoCampagne } from "@/components/reporting/shared/PezziCampagne";
import { ComandiPagina } from "@/components/shared/PaginaAzienda";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ALL_META_ACCOUNTS, ALL_META_ACCOUNTS_LABEL, type useMetaAdsReport } from "@/hooks/useMetaAdsReport";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import ColumnsDrawer from "./ColumnsDrawer";
import ExportDialog from "./ExportDialog";

export default function ReportHeader({ report }: { report: ReturnType<typeof useMetaAdsReport> }) {
  const t = useT();
  const [showColumns, setShowColumns] = useState(false);
  const [showExport, setShowExport] = useState(false);
  return (
    <>
      <ComandiPagina
        filtri={(
          <>
            {report.adAccounts.length > 1 && (
              <Select value={report.selectedAccountId} onValueChange={report.setSelectedAccountId}>
                <SelectTrigger className="h-8 w-auto max-w-52 gap-1.5 text-xs" aria-label={t("Account pubblicitario")}><SelectValue placeholder={t("Seleziona account")} /></SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value={ALL_META_ACCOUNTS}>{t(ALL_META_ACCOUNTS_LABEL)}</SelectItem>
                  {report.adAccounts.map((acc) => <SelectItem key={acc.id} value={acc.id}>{acc.name || acc.id}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            <PeriodoCampagne intervallo={report.dateRange} onScegli={report.setDateRange} />
          </>
        )}
        azioni={(
          <>
            <Button variant="outline" size="sm" className={BOTTONE_SECONDARIO} onClick={report.aggiorna} disabled={report.isFetching} title={t("Richiede a Meta i dati più recenti (altrimenti restano validi 15 minuti)")}>
              <RefreshCw className={cn(report.isFetching && "animate-spin")} />{t("Aggiorna")}
            </Button>
            <Button variant="outline" size="sm" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} onClick={() => setShowColumns(true)}><Settings2 />{t("Colonne")}</Button>
            <Button variant="outline" size="sm" className={`${BOTTONE_SECONDARIO} max-sm:hidden`} onClick={() => setShowExport(true)}><Download />{t("Esporta")}</Button>
          </>
        )}
      />
      <ColumnsDrawer open={showColumns} onOpenChange={setShowColumns} visibleColumns={report.visibleColumns} onColumnsChange={report.setVisibleColumns} />
      <ExportDialog
        open={showExport}
        onOpenChange={setShowExport}
        rows={report.rows}
        visibleColumns={report.visibleColumns}
        dateRange={report.dateRange}
        accountId={report.selectedAccountId}
        companyName={report.companyName}
        level={report.level}
      />
    </>
  );
}
