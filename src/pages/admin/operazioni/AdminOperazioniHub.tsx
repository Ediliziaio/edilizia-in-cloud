/**
 * AdminOperazioniHub — pagina hub per le Operazioni di piattaforma
 *
 * Tre schede: Sincronizzazioni, Import CSV, GDPR.
 *
 * Tolte (30/10/2026):
 *  - «Alert Failure»: la tabella failure_alerts è vuota e nessuno ci scrive;
 *    errori e allarmi di piattaforma stanno in /admin/salute.
 *  - «Audit Log»: leggeva solo company_flag_audit_log, doppione del Registro
 *    attività (/admin/impostazioni/audit), che li unisce tutti.
 * Al loro posto due pulsanti in testata. I vecchi link
 * ?tab=alert / ?tab=audit aprono la prima scheda e mettono in evidenza il
 * pulsante giusto.
 *
 * Le schede cambiano solo il parametro ?tab= sul percorso corrente
 * (setSearchParams): la pagina funziona uguale sotto /admin/operazioni e
 * sotto /admin/impostazioni/operazioni.
 */
import { lazy, Suspense } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  RefreshCw,
  FileUp,
  ShieldAlert,
  ShieldCheck,
  HeartPulse,
  Wrench,
} from "lucide-react";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { Button } from "@/components/ui/button";
import { TabsContent } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const SyncLogs = lazy(() => import("@/pages/admin/SyncLogs"));
const CsvImportPage = lazy(() => import("@/pages/admin/CsvImportPage"));
const AdminGDPR = lazy(() => import("@/pages/admin/AdminGDPR"));

type OperazioniTab = "sync" | "import" | "gdpr";

const VALID_TABS: readonly OperazioniTab[] = ["sync", "import", "gdpr"];

function isValidTab(value: string | null): value is OperazioniTab {
  return value != null && (VALID_TABS as readonly string[]).includes(value);
}

export default function AdminOperazioniHub() {
  const [searchParams, setSearchParams] = useSearchParams();
  const { permissions } = useSuperAdminPermissions();
  const navigate = useNavigate();

  const tabParam = searchParams.get("tab");
  const requestedTab: OperazioniTab = isValidTab(tabParam) ? tabParam : "sync";

  const tabs = [
    {
      id: "sync" as const,
      label: "Sincronizzazioni",
      icon: RefreshCw,
      show: permissions.can_view_platform_stats,
      description: "Registro delle integrazioni e dei lavori automatici",
    },
    {
      id: "import" as const,
      label: "Import CSV",
      icon: FileUp,
      show: permissions.can_manage_companies,
      description: "Caricamento di molti dati in una volta",
    },
    {
      id: "gdpr" as const,
      label: "GDPR",
      icon: ShieldCheck,
      show: permissions.can_manage_companies,
      description: "Privacy e richieste GDPR",
    },
  ].filter((t) => t.show);

  const activeTab: OperazioniTab = tabs.some((t) => t.id === requestedTab)
    ? requestedTab
    : (tabs[0]?.id ?? "sync");

  const handleTabChange = (tab: OperazioniTab) => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (tab === "sync") next.delete("tab");
        else next.set("tab", tab);
        return next;
      },
      { replace: true },
    );
  };

  const altrePagine = [
    { vecchiaScheda: "alert", etichetta: "Errori e allarmi", icona: HeartPulse, percorso: "/admin/salute", visibile: permissions.can_view_platform_stats },
    { vecchiaScheda: "audit", etichetta: "Registro attività", icona: ShieldAlert, percorso: "/admin/impostazioni/audit", visibile: permissions.can_manage_companies },
  ].filter((p) => p.visibile);
  // Chi arriva da un vecchio link ?tab=alert o ?tab=audit trova in testata, in evidenza, la pagina che lo sostituisce.
  const cercata = altrePagine.find((p) => p.vecchiaScheda === tabParam);
  return (
    <PaginaAzienda titolo="Operazioni" icona={Wrench}
      azioni={cercata && (
        <Button variant="outline" size="sm" className={cn(BOTTONE_SECONDARIO, "border-orange-300 bg-orange-50 text-orange-800 dark:bg-orange-950/30 dark:text-orange-200")} onClick={() => navigate(cercata.percorso)}>
          <cercata.icona aria-hidden="true" />{cercata.etichetta}
        </Button>
      )}
      altre={altrePagine.map(({ etichetta, icona, percorso }) => ({ etichetta, icona, onSelect: () => navigate(percorso) }))}
      schede={{ label: "Sezioni operazioni", voci: tabs.map(({ id, label, icon, description }) => ({ id, label, icon, title: description })), scelta: activeTab, onCambia: (id) => handleTabChange(id as OperazioniTab) }}>
      <TabsContent value={activeTab} className="mt-0 space-y-3">
        <Suspense fallback={<HubTabSkeleton />}>
          {activeTab === "sync" && <SyncLogs />}
          {activeTab === "import" && <CsvImportPage />}
          {activeTab === "gdpr" && <AdminGDPR />}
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
