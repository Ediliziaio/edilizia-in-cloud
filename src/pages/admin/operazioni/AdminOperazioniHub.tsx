/**
 * Dati e privacy (era «Operazioni»): importazione dei file e richieste GDPR.
 *
 * Le altre schede di prima stanno dove si guardano (26/12/2026): sincronizzazioni ed errori in Salute, il registro
 * attività nella sua pagina. I vecchi indirizzi con ?tab=sync, alert e audit ci arrivano da `RimandoOperazioni`.
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { DatabaseBackup, FileUp, ShieldCheck } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";

const CsvImportPage = lazy(() => import("@/pages/admin/CsvImportPage"));
const AdminGDPR = lazy(() => import("@/pages/admin/AdminGDPR"));

const SCHEDE = [
  { id: "import", label: "Import CSV", icon: FileUp, title: "Caricamento di molti dati in una volta" },
  { id: "gdpr", label: "GDPR", icon: ShieldCheck, title: "Privacy e richieste GDPR" },
] as const;

export default function AdminOperazioniHub() {
  const [params, setParams] = useSearchParams();
  const scelta = SCHEDE.find((s) => s.id === params.get("tab"))?.id ?? "import";
  return (
    <PaginaAzienda titolo="Dati e privacy" icona={DatabaseBackup}
      schede={{ label: "Sezioni di dati e privacy", voci: SCHEDE, scelta, onCambia: (id) => setParams({ tab: id }, { replace: true }) }}>
      <TabsContent value={scelta} className="mt-0 space-y-3">
        <Suspense fallback={<HubTabSkeleton />}>
          {scelta === "import" ? <CsvImportPage /> : <AdminGDPR />}
        </Suspense>
      </TabsContent>
    </PaginaAzienda>
  );
}

function HubTabSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-[50px] w-full rounded-xl" />
      <Skeleton className="h-72 w-full" />
      <Skeleton className="h-48 w-full" />
    </div>
  );
}
