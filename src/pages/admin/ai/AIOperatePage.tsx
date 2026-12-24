/**
 * AIOperatePage — Operatività AI (sostituisce vecchia /admin/silvio-hub)
 *
 * Schede: Da approvare · Coda · Regole · Agenti · Coordinatore · Assistenti del team · Memoria · Mappa 3D · Apprendimento
 *
 * Refactor Strategia C — consolida tutto ciò che è "operativo" del sistema AI
 * (azioni day-by-day, governance run-time). La vecchia /admin/silvio-hub
 * fa redirect qui.
 *
 * I tab Approvals e Queue mostrano badge counter live (count pending da DB).
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  Inbox,
  ListTodo,
  Network,
  Activity,
  Brain,
  Zap,
  Users,
  ShieldCheck,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { AITabsList } from "@/components/admin/ai-shared/AITabsList";
import { SectionIntro } from "@/components/admin/ai-shared/SectionIntro";
import { ApprovalsTab } from "@/components/admin/silvio-hub/ApprovalsTab";
import { QueueTab } from "@/components/admin/silvio-hub/QueueTab";
import { PoliciesTab } from "@/components/admin/silvio-hub/PoliciesTab";
import { AgentsMissionTab } from "@/components/admin/silvio-hub/AgentsMissionTab";
import { ChiefOfStaffTab } from "@/components/admin/silvio-hub/ChiefOfStaffTab";
import { MemoryTab } from "@/components/admin/silvio-hub/MemoryTab";
import { LearningTab } from "@/components/admin/silvio-hub/LearningTab";
import { AdminPersonasTab } from "@/components/admin/silvio-hub/AdminPersonasTab";

// Cervello AI 3D (knowledge graph reagraph) — lazy: ~500KB di WebGL bundle
const AIBrainGraph = lazy(() => import("@/components/ai/AIBrainGraph"));

export default function AIOperatePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // La sotto-sezione aperta sta solo nell'indirizzo: ricaricando o seguendo un link si torna lì.
  const activeTab = searchParams.get("tab") ?? "approvals";

  const handleTabChange = (v: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", v);
    setSearchParams(params, { replace: true });
  };

  // Counter live per badge (refetch ogni 30s).
  // NB: AdminAIHub fa conditional mount/unmount → quando l'utente non è sulla
  // section "operate", AIOperatePage è unmounted e la query si ferma.
  // refetchIntervalInBackground=false (default) → niente refetch su tab non
  // visibile del browser.
  const { data: counters } = useQuery({
    queryKey: ["ai-operate-counters"],
    refetchInterval: 30_000,
    queryFn: async () => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const sp = supabase as any;
      const [approvals, queue, missions] = await Promise.all([
        sp.from("silvio_pending_approvals").select("id", { count: "exact", head: true }).eq("status", "awaiting"),
        sp.from("silvio_action_queue").select("id", { count: "exact", head: true }).in("status", ["queued", "running"]),
        sp.from("silvio_agent_missions").select("id", { count: "exact", head: true }).in("status", ["planning", "queued", "running", "waiting_approval"]),
      ]);
      return {
        approvals: approvals.count ?? 0,
        queue: queue.count ?? 0,
        missions: missions.count ?? 0,
      };
    },
    staleTime: 15_000,
  });

  const TABS = [
    {
      value: "approvals",
      label: "Da approvare",
      icon: Inbox,
      count: counters?.approvals,
      countTone: counters?.approvals ? ("danger" as const) : ("default" as const),
    },
    {
      value: "queue",
      label: "Coda",
      icon: ListTodo,
      count: counters?.queue,
      countTone: counters?.queue ? ("warning" as const) : ("default" as const),
    },
    { value: "policies", label: "Regole", icon: ShieldCheck },
    {
      value: "agents",
      label: "Agenti",
      icon: Network,
      count: counters?.missions,
      countTone: "default" as const,
    },
    { value: "chief", label: "Coordinatore", icon: Activity },
    { value: "personas", label: "Assistenti", title: "Assistenti del team", icon: Users },
    { value: "memory", label: "Memoria", title: "Memoria degli assistenti del team", icon: Brain },
    { value: "cervello", label: "Mappa 3D", icon: Network },
    { value: "learning", label: "Apprendimento", icon: Zap },
  ];

  return (
      <AITabsList
        value={activeTab}
        onValueChange={handleTabChange}
        tabs={TABS}
        contents={{
          approvals: (
            <>
              <SectionIntro
                title="Azioni che aspettano il tuo OK"
                description="Silvio propone le azioni a rischio medio o alto e aspetta: con «Approva» l'azione parte, con «Rifiuta» si scarta e scrivi il motivo."
                bullets={[
                  "Una proposta scade dopo 60 minuti se nessuno risponde",
                  "Il motivo di un rifiuto insegna a Silvio cosa non proporre",
                  "Ogni scelta resta nel registro: chi, quando, cosa, com'è andata",
                ]}
              />
              <ApprovalsTab />
            </>
          ),
          queue: (
            <>
              <SectionIntro
                title="Coda delle azioni"
                description="Quello che Silvio sta facendo o ha fatto da poco. Filtra per stato (in coda, in corso, fatta, fallita, annullata); quelle fallite si possono rilanciare."
                bullets={[
                  "Le azioni in coda partono da sole, ogni 30 secondi",
                  "Quelle in attesa si cancellano, quelle fallite si riprovano",
                  "Comprende anche sequenze, solleciti e campagne",
                ]}
              />
              <QueueTab />
            </>
          ),
          policies: (
            <>
              <SectionIntro
                title="Regole di esecuzione"
                description="Per ogni tipo di azione scegli come la esegue Silvio, per tutte le aziende: da solo, da solo avvisando, solo dopo il tuo OK, mai."
                bullets={[
                  "«Bloccata» vale per tutti: nessuno può farla eseguire a Silvio",
                  "I permessi della singola azienda si applicano dopo questi",
                  "Annullare un abbonamento, rimborsare e cancellare dati nascono bloccate",
                ]}
                related={[
                  { label: "Permessi per azienda", to: "/admin/ai?section=config&tab=governance" },
                ]}
              />
              <PoliciesTab />
            </>
          ),
          agents: (
            <>
              <SectionIntro
                title="Missioni degli agenti"
                description="Otto agenti specializzati (pianificazione, crescita, vendite, finanza, prodotto, assistenza clienti, controlli, coordinamento) lavorano da soli, a confronto o in catena su una missione."
                bullets={[
                  "Modelli pronti per ricavi e cassa, crescita, prodotto, vendite e conformità",
                  "Gli agenti si passano fatti, osservazioni, rischi e consigli negli appunti condivisi",
                  "Prima della sintesi un agente controlla la qualità delle prove",
                  "Ogni agente ha un tetto di spesa e di tempo",
                ]}
              />
              <AgentsMissionTab />
            </>
          ),
          chief: (
            <>
              <SectionIntro
                title="Coordinatore"
                description="Riepilogo strategico ogni mattina, indicatori fissi, eventi da tenere d'occhio ed esperimenti di crescita. Si aggiorna ogni giorno alle 08:15."
                bullets={[
                  "Il riepilogo dice priorità, decisioni da prendere, rischi ed esperimenti proposti",
                  "Gli obiettivi fissi: ricavi, conversione dei contatti, abbandoni, costo AI, stabilità",
                  "I segnali scattano da soli sopra una soglia, per esempio il costo AI del giorno",
                  "Gli esperimenti li propone l'AI, li approvi tu, li esegue il sistema",
                ]}
              />
              <ChiefOfStaffTab />
            </>
          ),
          personas: (
            <>
              <SectionIntro
                title="Assistenti del team"
                description="I 21 assistenti che Silvio chiama in causa per le domande strategiche nella chat di Silvio: Beatrice (finanza), Marco (marketing), Sofia (operazioni) e gli altri."
                bullets={[
                  "Sono diversi dagli assistenti che vedono le aziende clienti",
                  "Le istruzioni aggiuntive si sommano a quelle di base di Silvio",
                  "Argomenti e argomenti vietati decidono quando entrano in gioco",
                  "Possono lavorare insieme o confrontarsi tra loro",
                ]}
                related={[
                  { label: "Assistenti dei clienti", to: "/admin/ai?section=config&tab=personas" },
                ]}
              />
              <AdminPersonasTab />
            </>
          ),
          memory: (
            <>
              <SectionIntro
                title="Memoria degli assistenti"
                description="Fatti, preferenze, decisioni e cose da evitare che ogni assistente ricorda nel tempo. Cresce da sola con le risposte e i rifiuti."
                bullets={[
                  "Cinque tipi: fatto, preferenza, decisione, pratica vincente, da evitare",
                  "Quelle usate più spesso contano di più",
                  "Ogni domenica gli esempi migliori, una volta verificati, diventano memoria",
                ]}
                related={[
                  { label: "Memoria delle aziende", to: "/admin/ai?section=config&tab=governance" },
                  { label: "Vedi in 3D", to: "/admin/ai?tab=cervello" },
                ]}
              />
              <MemoryTab />
            </>
          ),
          cervello: (
            <>
              <SectionIntro
                title="Mappa 3D della conoscenza"
                description="I 21 assistenti e le loro memorie in 3D: si vede cosa sanno e cosa li collega."
                bullets={[
                  "Mostra gli assistenti del team e le loro memorie",
                  "Si guarda in piano, in 3D o a nucleo rotante",
                  "Si filtra per assistente, tipo di memoria e periodo",
                  "Le memorie nuove compaiono da sole",
                ]}
                related={[
                  { label: "Gestisci memorie", to: "/admin/ai?tab=memory" },
                  { label: "Configura gli assistenti", to: "/admin/ai?tab=personas" },
                ]}
              />
              <Suspense fallback={<BrainGraphSkeleton />}>
                <AIBrainGraph scope="admin" />
              </Suspense>
            </>
          ),
          learning: (
            <>
              <SectionIntro
                title="Apprendimento"
                description="Ogni settimana raccoglie i voti degli utenti alle risposte: le migliori diventano esempi da seguire, le peggiori cose da evitare, e finiscono nella memoria degli assistenti."
                bullets={[
                  "Pensata per girare ogni domenica notte; si può avviare anche a mano",
                  "Un esempio è promosso se usato almeno 5 volte in 7 giorni",
                  "Qui sotto trovi l'esito delle ultime analisi",
                ]}
                related={[
                  { label: "Voti alle risposte", to: "/admin/ai?section=monitor&tab=test-lab" },
                ]}
              />
              <LearningTab />
            </>
          ),
        }}
      />
  );
}

function BrainGraphSkeleton() {
  return (
    <div className="space-y-3">
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-[480px] w-full" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    </div>
  );
}
