/**
 * La cornice delle quattro viste dei Rendiconti (Elenco, Per committente, Da fatturare, Storico mensili):
 * riga dei numeri con il periodo a destra, barra con i filtri a sinistra e le viste a destra, poi l'elenco.
 * È la stessa di Rapportini e delle altre schede di Commesse (23/12/2026), così cambiando vista non si sposta
 * niente; vale anche mentre si carica.
 */
import { FileSpreadsheet } from "lucide-react";
import type { ReactNode } from "react";
import { BarraElenco } from "@/components/orders/BarraElenco";
import type { NumeroBarra } from "@/components/orders/NumeriBarra";
import { OperationalSummary, OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function CorniceRendiconti({ numeri, avanzamento, periodo, filtri, viste, sotto, children }: {
  /** Assente finché si carica: la riga resta al suo posto, senza cifre finte. */
  numeri?: Array<NumeroBarra | false | null | undefined>;
  avanzamento?: ReactNode;
  periodo?: ReactNode;
  filtri?: ReactNode;
  viste?: ReactNode;
  sotto?: ReactNode;
  children: ReactNode;
}) {
  const t = useT();
  return (
    // L'altezza tiene già il posto della nota sotto una cifra: quando compare, l'elenco non scende sotto il mouse.
    <div className="space-y-3 sm:[&_.fascia-dati-dentro]:min-h-[4.25rem]">
      <OperationalSummary label={t("Rendiconti")} title={t("Rendiconti")} icon={FileSpreadsheet} prima={avanzamento} destra={periodo}>
        {numeri?.filter((n): n is NumeroBarra => !!n).map((n) => <OperationalSummaryMetric key={n.etichetta} label={n.etichetta} value={n.valore} hint={n.spiega} tone={n.tono === "ambra" ? "amber" : undefined} onClick={n.onClick} active={n.attivo}
          nota={n.nota && <span className="font-medium text-[color:var(--dati-fare)]" title={n.nota}>{n.nota}</span>} />)}
      </OperationalSummary>
      <BarraElenco label={t("Filtri")} classeFiltri="max-sm:flex-wrap" destra={viste} sotto={sotto}>{filtri}</BarraElenco>
      {children}
    </div>
  );
}
