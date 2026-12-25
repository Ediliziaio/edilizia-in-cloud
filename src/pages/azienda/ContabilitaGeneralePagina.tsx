/**
 * La Contabilità generale nel menu Contabilità (10/11/2026, docs/piano-contabilita-un-posto-solo.md).
 *
 * Prima stava dentro Fatture → Fiscalità. Dall'11/11/2026 la voce è nel menu di tutte le aziende:
 * con l'interruttore «Contabilità generale in casa» spento la pagina dice cos'è e, a chi può, lo fa
 * accendere (invece del piano vuoto); acceso, mostra la contabilità.
 */
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { Suspense, type ReactNode } from "react";
import { BookOpenCheck } from "lucide-react";
import { ContabilitaInCasa, useContabilitaGeneraleAttiva } from "@/components/contabilita/ContabilitaInCasa";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { FiscalQueryState } from "@/components/fatturazione/FiscalQueryState";

const ContabilitaGenerale = lazy(() => import("@/components/contabilita/ContabilitaGenerale"));

export default function ContabilitaGeneralePagina() {
  const t = useT();
  const { attiva, isError, refetch } = useContabilitaGeneraleAttiva();
  const pagina = (contenuto: ReactNode) => <PaginaAzienda titolo={t("Contabilità generale")} icona={BookOpenCheck}>{contenuto}</PaginaAzienda>;
  const attesa = pagina(<p role="status" className="text-sm text-muted-foreground">{t("Caricamento…")}</p>);
  if (isError) return pagina(<FiscalQueryState loading={false} error onRetry={() => void refetch()} />);
  if (attiva === undefined) return attesa;
  if (!attiva) {
    return pagina(
      <div className="max-w-4xl space-y-3">
        <p className="text-sm text-muted-foreground">
          {t("La partita doppia è spenta per questa azienda. Serve a chi tiene la contabilità in casa: libro giornale, mastrini, bilancio, e a fine anno ammortamenti dal registro dei cespiti, rimanenze, ratei e risconti e la chiusura dell'esercizio. Incassi e pagamenti si registrano comunque in Prima nota, e IVA e F24 sono in Fatture → Fiscalità.")}
        </p>
        <ContabilitaInCasa />
      </div>
    );
  }
  return (
    <Suspense fallback={attesa}>
      <ContabilitaGenerale />
    </Suspense>
  );
}
