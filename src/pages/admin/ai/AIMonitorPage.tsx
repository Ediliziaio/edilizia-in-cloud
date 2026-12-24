/**
 * AIMonitorPage — Monitoring AI (sostituisce vecchia /admin/ai-usage + /admin/ai-test-lab)
 *
 * 3 tab: Usage (costi/ricavi/margini) · TestLab (confronto modelli) · Health
 *
 * Refactor Strategia C — consolida tutta l'osservabilità AI in un'unica pagina.
 * Le vecchie route fanno redirect qui con tab pre-selezionata.
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Coins,
  FlaskConical,
  HeartPulse,
} from "lucide-react";
import { AITabsList } from "@/components/admin/ai-shared/AITabsList";
import { SectionIntro } from "@/components/admin/ai-shared/SectionIntro";
import { AICostHealthPanel } from "@/components/admin/ai-monitor/AICostHealthPanel";

const AIUsageMonitor = lazy(() =>
  import("@/components/admin/settings/AIUsageMonitor").then((m) => ({ default: m.AIUsageMonitor })),
);
const AdminAITestLab = lazy(() => import("@/pages/admin/AdminAITestLab"));
const AIHealthDashboard = lazy(() =>
  import("@/components/admin/ai-monitor/AIHealthDashboard").then((m) => ({ default: m.AIHealthDashboard })),
);

const fallback = (
  <div className="space-y-3 py-4">
    <Skeleton className="h-10 w-1/3" />
    <Skeleton className="h-32 w-full" />
    <Skeleton className="h-64 w-full" />
  </div>
);

const TABS = [
  { value: "usage", label: "Consumi e costi", icon: Coins },
  { value: "test-lab", label: "Prove modelli", icon: FlaskConical },
  { value: "health", label: "Salute", icon: HeartPulse },
];

export default function AIMonitorPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // La sotto-sezione aperta sta solo nell'indirizzo: ricaricando o seguendo un link si torna lì.
  const activeTab = searchParams.get("tab") ?? "usage";

  const handleTabChange = (v: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", v);
    setSearchParams(params, { replace: true });
  };

  return (
      <AITabsList
        value={activeTab}
        onValueChange={handleTabChange}
        tabs={TABS}
        contents={{
          usage: (
            <>
              <SectionIntro
                title="Consumi e costi per azienda"
                description="Aggregato costi/ricavi/margini per giorno, mese e azienda. Drill-down per feature (render/chat/voice/doc/automation), provider (OpenAI/Anthropic/...) e modello specifico."
                bullets={[
                  "KPI: costo totale, ricavi, margine %, top spender",
                  "Diagnostic banner: alert su anomalie (RLS rotta, render senza costo)",
                  "Export CSV per analisi offline",
                  "Soglie alert per piano (configurabili)",
                ]}
              />
              <AICostHealthPanel />
              <Suspense fallback={fallback}>
                <AIUsageMonitor />
              </Suspense>
            </>
          ),

          "test-lab": (
            <>
              <SectionIntro
                title="AI Test Lab"
                description="Confronto modelli AI per (cost · latency · quality rating). Aggregato da ai_test_runs su 6 feature × N modelli."
                bullets={[
                  "Filtra per periodo (24h/7d/30d/90d) e feature specifica",
                  "Tabella confronto: n° calls · costo medio · p50/p95 latency · ⭐ rating",
                  "Bottone KB Ingest mega-cervello.md",
                  "Rating utenti alimenta self-improvement loop (in AI Operate → Learning)",
                ]}
                related={[
                  { label: "Self-learning loop", to: "/admin/ai?tab=learning" },
                ]}
              />
              <Suspense fallback={fallback}>
                <AdminAITestLab />
              </Suspense>
            </>
          ),

          health: (
            <>
              <SectionIntro
                title="Salute AI"
                description="Stato del sistema AI a colpo d'occhio. Aggrega 4 view DB: missioni multi-agent, performance per agent, tool health, self-learning runs."
                bullets={[
                  "Missioni: attive, in attesa approval, failed/total ultimi 7gg",
                  "Performance per agent: tasks_total/done/failed/QA blocked",
                  "Tool health: % failure rate, latenza p95",
                  "Learning: ultime 8 run con gold/avoid/promoted",
                ]}
              />
              <Suspense fallback={fallback}>
                <AIHealthDashboard />
              </Suspense>
            </>
          ),
        }}
      />
  );
}
