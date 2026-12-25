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
                description="Quanto costa l'AI, quanto rende e che margine lascia: per giorno, azienda, funzione, fornitore e modello."
                bullets={[
                  "Costo totale, ricavi, margine e aziende che consumano di più",
                  "Un avviso segnala le anomalie, per esempio un render senza costo",
                  "I dati si esportano in CSV",
                  "Le soglie di avviso dipendono dal piano e si possono cambiare",
                ]}
              />
              <Suspense fallback={fallback}>
                <AIUsageMonitor />
              </Suspense>
            </>
          ),

          "test-lab": (
            <>
              <SectionIntro
                title="Prove modelli"
                description="I modelli a confronto su costo, velocità e voti degli utenti, funzione per funzione."
                bullets={[
                  "Si filtra per periodo e per funzione",
                  "Per ogni modello: chiamate, costo medio, tempi di risposta e voto",
                  "Da «Altre azioni» si ricarica la base di conoscenza",
                  "I voti servono anche all'apprendimento di Silvio",
                ]}
                related={[
                  { label: "Apprendimento", to: "/admin/ai?tab=learning" },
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
                description="Se l'AI sta bene: missioni, agenti, strumenti e apprendimento."
                bullets={[
                  "Missioni attive, da approvare e fallite negli ultimi 7 giorni",
                  "Per ogni agente: compiti fatti, falliti e fermati dal controllo qualità",
                  "Per ogni strumento: percentuale di errori e tempi",
                  "Le ultime 8 analisi di apprendimento",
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
