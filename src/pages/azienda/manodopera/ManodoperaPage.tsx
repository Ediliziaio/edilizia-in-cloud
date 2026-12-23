/**
 * /azienda/manodopera — Manodopera e Mezzi (26/09/2026, richiesta di Florin).
 *
 * Una voce di menu al posto di due (Subappaltatori, Mezzi e attrezzature) e
 * una scheda nuova (Operai): chi lavora nei cantieri, con cosa. La scheda
 * aperta sta nell'indirizzo (?tab=operai|subappaltatori|mezzi); le schede di
 * dettaglio restano dove erano (/azienda/subappaltatori/:id, /azienda/mezzi/:id).
 */
import { Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazyWithRetry";
import { Navigate, useSearchParams } from "react-router-dom";
import { HardHat, Truck, Users } from "lucide-react";
import { TabsContent } from "@/components/ui/tabs";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBoundary } from "@/components/error/ErrorBoundary";
import { useSchedeManodopera } from "@/hooks/useSchedeManodopera";
import { useStatoPiano } from "@/hooks/useStatoPiano";
import { UpgradeScopriWall } from "@/components/subscription/UpgradeScopriBanner";
import { SCHEDE_MANODOPERA, schedaDaAprire, type SchedaManodopera } from "@/lib/manodopera/schede";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const OperaiTab = lazy(() => import("./OperaiTab"));
const SubappaltatoriPage = lazy(() => import("@/pages/azienda/SubappaltatoriPage"));
const MezziList = lazy(() => import("@/pages/azienda/MezziList"));

const ICONE: Record<SchedaManodopera, typeof Users> = {
  operai: Users,
  subappaltatori: HardHat,
  mezzi: Truck,
};

function Attesa() {
  const t = useT();
  return (
    <div className="space-y-3" aria-busy="true" aria-label={t("Caricamento")}>
      <Skeleton className="h-11 w-full rounded-xl" />
      <Skeleton className="h-[53px] w-full rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

export default function ManodoperaPage() {
  const t = useT();
  const { schede, inCaricamento } = useSchedeManodopera();
  const { isScopriPlan } = useStatoPiano();
  const [searchParams, setSearchParams] = useSearchParams();
  const telefono = useIsMobile(640);
  const attiva = schedaDaAprire(schede, searchParams.get("tab"));

  const cornice = { titolo: telefono ? t("Manodopera") : t("Manodopera e Mezzi"), icona: HardHat };

  if (inCaricamento) {
    return (
      <PaginaAzienda {...cornice}>
        <Skeleton className="h-12 w-full rounded-xl" />
        <Attesa />
      </PaginaAzienda>
    );
  }

  // Piano Scopri: la voce ha il lucchetto, la pagina invita a passare di piano.
  if (isScopriPlan) return <UpgradeScopriWall type="generic" inline />;
  if (!attiva) return <Navigate to="/azienda" replace />;

  const cambia = (v: string) => {
    const next = new URLSearchParams();
    next.set("tab", v);
    setSearchParams(next);
  };

  return (
    <PaginaAzienda
      {...cornice}
      schede={{
        label: t("Manodopera e Mezzi"),
        // Da telefono «Mezzi» basta: le tre schede stanno su una riga.
        voci: SCHEDE_MANODOPERA.filter((s) => schede.includes(s.chiave))
          .map((s) => ({ id: s.chiave, label: s.chiave === "mezzi" && telefono ? t("Mezzi") : s.etichetta, icon: ICONE[s.chiave] })),
        scelta: attiva,
        onCambia: cambia,
      }}
    >
      {schede.includes("operai") && (
          <TabsContent value="operai" className="mt-0">
            <ErrorBoundary title={t("Errore nella scheda Operai")}>
              <Suspense fallback={<Attesa />}><OperaiTab /></Suspense>
            </ErrorBoundary>
          </TabsContent>
        )}
      {schede.includes("subappaltatori") && (
          <TabsContent value="subappaltatori" className="mt-0">
            <ErrorBoundary title={t("Errore nella scheda Subappaltatori")}>
              <Suspense fallback={<Attesa />}><SubappaltatoriPage /></Suspense>
            </ErrorBoundary>
          </TabsContent>
        )}
      {schede.includes("mezzi") && (
          <TabsContent value="mezzi" className="mt-0">
            <ErrorBoundary title={t("Errore nella scheda Mezzi")}>
              <Suspense fallback={<Attesa />}><MezziList /></Suspense>
            </ErrorBoundary>
          </TabsContent>
        )}
    </PaginaAzienda>
  );
}
