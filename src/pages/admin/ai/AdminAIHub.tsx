/**
 * AdminAIHub — pagina hub per tutta l'area AI Superadmin
 *
 * Consolida 4 voci sidebar separate (AI Config, AI Monitor, AI Operate,
 * AI Memoria) in un'unica pagina con 4 tab in alto.
 *
 * Ogni pagina è già un mini-hub internamente (AI Operate ha 8 sub-tab,
 * AI Config 6, AI Monitor 4). Il livello superiore qui è quindi una
 * navigazione a 2 click: tab esterno = area funzionale, tab interno = vista
 * specifica. Stesso pattern di Linear o GitHub.
 *
 * Tab state via ?tab=ai-* — le route legacy (/admin/ai-config, ecc.)
 * restano attive come redirect.
 */
import { lazy, Suspense, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Settings2,
  BarChart3,
  Bot,
  Brain,
  Sparkles,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";

const AIConfigPage = lazy(() => import("@/pages/admin/ai/AIConfigPage"));
const AIMonitorPage = lazy(() => import("@/pages/admin/ai/AIMonitorPage"));
const AIOperatePage = lazy(() => import("@/pages/admin/ai/AIOperatePage"));
const AdminAIMemoryPage = lazy(() => import("@/pages/admin/ai/AdminAIMemoryPage"));

type AITab = "operate" | "monitor" | "config" | "memoria";

const VALID_TABS: readonly AITab[] = ["operate", "monitor", "config", "memoria"];

function isValidTab(value: string | null): value is AITab {
  return value != null && (VALID_TABS as readonly string[]).includes(value);
}

export default function AdminAIHub() {
  const [searchParams, setSearchParams] = useSearchParams();

  const sectionParam = searchParams.get("section");
  const requestedTab: AITab = isValidTab(sectionParam) ? sectionParam : "operate";

  // ── Tabs in ordine di frequenza d'uso quotidiana:
  // Operate (azioni day-by-day) → Monitor (live ops) → Config (setup) →
  // Memoria (cross-company analytics). ───────────────────────────────────
  const tabs = [
    {
      id: "operate" as const,
      label: "Operativo",
      icon: Bot,
      description: "Approvazioni, coda, agenti, capo di gabinetto, personas, memoria, apprendimento",
    },
    {
      id: "monitor" as const,
      label: "Controllo",
      icon: BarChart3,
      description: "Consumi e costi, prove modelli, salute AI",
    },
    {
      id: "config" as const,
      label: "Configurazione",
      icon: Settings2,
      description: "Scelta modelli, personas cliente, base di conoscenza, prezzi, regole",
    },
    {
      id: "memoria" as const,
      label: "Memoria Clienti",
      icon: Brain,
      description: "Memoria delle personas AI dei clienti, vista su tutte le aziende (diversa dalla memoria delle personas interne in Operativo)",
    },
  ];

  const activeTab: AITab = tabs.some((t) => t.id === requestedTab)
    ? requestedTab
    : "operate";

  const handleTabChange = useCallback(
    (tab: AITab) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          // `tab` resta riservato per le sub-tab interne di AIOperate/Config/Monitor.
          // Usiamo `section` come parametro top-level per evitare collisioni.
          if (tab === "operate") next.delete("section");
          else next.set("section", tab);
          // Quando cambi area, resetta la sub-tab (altrimenti porta uno stato
          // incoerente alla pagina figlia che si aspetta `tab` valido per sé).
          next.delete("tab");
          return next;
        },
        { replace: true },
      );
    },
    [setSearchParams],
  );

  return (
    <PaginaAzienda titolo="Intelligenza Artificiale" icona={Sparkles}
      schede={{ label: "Sezioni AI", voci: tabs.map(({ description, ...voce }) => ({ ...voce, title: description })), scelta: activeTab, onCambia: (id) => handleTabChange(id as AITab) }}>
      {/* I pulsanti e le sotto-sezioni li mette in testata la sezione aperta (ComandiPagina, AccantoPagina). */}
      <TabsContent value={activeTab} className="mt-0 space-y-3">
        <Suspense fallback={<HubTabSkeleton />}>
          {activeTab === "operate" && <AIOperatePage />}
          {activeTab === "monitor" && <AIMonitorPage />}
          {activeTab === "config" && <AIConfigPage />}
          {activeTab === "memoria" && <AdminAIMemoryPage />}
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
