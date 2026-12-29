/**
 * «Controlli e arretrati» nelle dashboard (29/12/2026): gli stessi numeri delle pagine Rapportini e Rendiconti, dallo stesso
 * elenco. Si mette da «Aggiungi»; finché non c'è, non legge niente.
 */
import { ClipboardCheck } from "lucide-react";
import { Link } from "react-router-dom";
import { Attesa, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { VESTE_URGENZA } from "@/components/orders/FiltriControllo";
import { useAuth } from "@/contexts/AuthContext";
import { linkArretrati } from "@/hooks/useAmbitoControllo";
import { useCentroArretrati } from "@/hooks/useCentroArretrati";
import { usePermissions } from "@/hooks/usePermissions";
import { useWorkReportAuthorization } from "@/hooks/useWorkReportAuthorization";
import { indicatoriArretrati, urgenzaArretrati, type TipoControllo } from "@/lib/orders/centroArretrati";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { TINTA_DI } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

const n = (v: number) => v.toLocaleString(intlCampo());

export function ControlliArretrati() {
  const t = useT();
  const { effectiveCompany, user } = useAuth();
  const permessi = usePermissions();
  const rapporti = useWorkReportAuthorization();
  const companyId = permessi.isLoading || rapporti.loading ? null : effectiveCompany?.id;
  const rapportini = useCentroArretrati("rapportini", companyId, rapporti.others ? null : user?.id ?? null);
  const conRendiconti = permessi.canViewOrderAmounts;
  const rendiconti = useCentroArretrati("rendiconti", conRendiconti ? companyId : null);
  const lette = [rapportini, ...(conRendiconti ? [rendiconti] : [])];
  const voci = lette.flatMap((l) => l.voci ?? []);
  const k = indicatoriArretrati(voci);
  const rotte = lette.filter((l) => l.isError);
  const riga = (tipo: TipoControllo, nome: string, quanti: number, azione: string) => (
    <div className="flex items-center justify-between gap-3 py-2">
      <span className="min-w-0 text-sm"><b className="text-lg tabular-nums">{n(quanti)}</b> {nome}</span>
      <Link to={linkArretrati(tipo)} className="shrink-0 rounded-md border px-2.5 py-1.5 text-xs font-semibold hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">{azione}</Link>
    </div>
  );
  return (
    <Pannello icona={ClipboardCheck} tinta={TINTA_DI.daFare} titolo={t("Controlli e arretrati")} nota={t("tutti i mesi precedenti")}>
      {rotte.length > 0 ? <DatoNonLetto testo={t("Non riesco a leggere gli arretrati.")} onRiprova={() => rotte.forEach((l) => void l.refetch())} />
        : lette.some((l) => !l.voci) ? <Attesa righe={3} /> : <>
          <div className="divide-y divide-border/60">
            {riga("rapportini", t("rapportini arretrati"), rapportini.voci!.length, t("Controlla rapportini"))}
            {conRendiconti && riga("rendiconti", t("rendiconti arretrati"), rendiconti.voci!.length, t("Controlla rendiconti"))}
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {voci.length === 0 ? t("Nessun arretrato: i mesi precedenti sono tutti controllati.") : <>
              {t("Cantieri: {cantieri} · Mesi incompleti: {mesi}", { cantieri: n(k.cantieri), mesi: n(k.mesi) })}
              {" · "}<b className={cn(VESTE_URGENZA[urgenzaArretrati(k.piuVecchio)].testo, "dark:text-foreground")}>{t("Il più vecchio: {giorni} giorni", { giorni: n(k.piuVecchio) })}</b></>}
          </p>
        </>}
    </Pannello>
  );
}
