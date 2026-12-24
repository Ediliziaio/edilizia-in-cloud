/**
 * AIConfigPage — Configurazione AI (sostituisce vecchia /admin/impostazioni/agenti-ai)
 *
 * 7 tab: Routing · Personas · Knowledge · Pricing · Governance · Voci · Chatbot Pubblico
 *
 * Refactor Strategia C — consolida tutto ciò che è "configurazione" del sistema AI
 * in un'unica pagina. La vecchia route fa redirect qui.
 */
import { lazy, Suspense } from "react";
import { useSearchParams } from "react-router-dom";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Users,
  BookOpen,
  Coins,
  ShieldAlert,
  Mic,
  MessageCircle,
  Sliders,
} from "lucide-react";
import { AITabsList } from "@/components/admin/ai-shared/AITabsList";
import { SectionIntro } from "@/components/admin/ai-shared/SectionIntro";

const AdminSettingsAIRouter = lazy(() => import("@/pages/admin/settings/AdminSettingsAIRouter"));
const AdminSettingsAIPersonas = lazy(() => import("@/pages/admin/settings/AdminSettingsAIPersonas"));
const KbAdminPage = lazy(() =>
  import("@/components/admin/ai-knowledge/KbAdminPage").then((m) => ({ default: m.KbAdminPage })),
);
const AdminSettingsAIPricing = lazy(() => import("@/pages/admin/settings/AdminSettingsAIPricing"));
const AdminSettingsAIActions = lazy(() => import("@/pages/admin/settings/AdminSettingsAIActions"));
const AdminSettingsAIMemory = lazy(() => import("@/pages/admin/settings/AdminSettingsAIMemory"));
// Export nominato, non default: senza il .then() React.lazy fallisce a runtime
// ("Expected the result of a dynamic import() call to have a default export").
const ElevenLabsVoiceConfig = lazy(() =>
  import("@/components/admin/settings/ElevenLabsVoiceConfig").then((m) => ({ default: m.ElevenLabsVoiceConfig })),
);
const PublicChatbotSettings = lazy(() =>
  import("@/components/admin/public-chat/PublicChatbotSettings").then((m) => ({
    default: m.PublicChatbotSettings,
  })),
);

const fallback = (
  <div className="space-y-3 py-4">
    <Skeleton className="h-10 w-1/3" />
    <Skeleton className="h-32 w-full" />
    <Skeleton className="h-64 w-full" />
  </div>
);

const TABS = [
  { value: "routing", label: "Modelli", icon: Sliders },
  { value: "personas", label: "Assistenti", icon: Users },
  { value: "knowledge", label: "Conoscenze", icon: BookOpen },
  { value: "pricing", label: "Prezzi", icon: Coins },
  { value: "governance", label: "Limiti e controlli", icon: ShieldAlert },
  { value: "voices", label: "Voci", icon: Mic },
  { value: "public-chat", label: "Chat del sito", icon: MessageCircle },
];

export default function AIConfigPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // La sotto-sezione aperta sta solo nell'indirizzo: ricaricando o seguendo un link si torna lì.
  const activeTab = searchParams.get("tab") ?? "routing";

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
          routing: (
            <>
              <SectionIntro
                title="Modelli"
                description="Quale modello usa ogni compito dell'AI e quali prendono il suo posto se non risponde."
                bullets={[
                  "Ogni compito ha un modello principale e una fila di riserve",
                  "Le modifiche valgono subito",
                  "I costi del mese sono stimati dai consumi passati",
                ]}
                related={[
                  { label: "Costi reali", to: "/admin/ai?section=monitor&tab=usage" },
                  { label: "Prove modelli", to: "/admin/ai?section=monitor&tab=test-lab" },
                ]}
              />
              <Suspense fallback={fallback}>
                <AdminSettingsAIRouter />
              </Suspense>
            </>
          ),

          personas: (
            <>
              <SectionIntro
                title="Assistenti dei clienti"
                description="Gli assistenti che le aziende clienti trovano nella loro chat: istruzioni, fascia e strumenti permessi."
                bullets={[
                  "Gli assistenti del team (Beatrice, Marco…) stanno in Operativo",
                  "Le modifiche alle istruzioni valgono subito e per tutti i clienti",
                ]}
                related={[
                  { label: "Assistenti del team", to: "/admin/ai?tab=personas" },
                ]}
              />
              <Suspense fallback={fallback}>
                <AdminSettingsAIPersonas />
              </Suspense>
            </>
          ),

          knowledge: (
            <>
              <SectionIntro
                title="Conoscenze"
                description="I documenti che l'AI consulta quando risponde, con le prove, la qualità, la spesa e le fonti esterne."
                bullets={[
                  "Ogni documento è diviso in brani che l'AI ritrova per significato",
                  "Le domande di prova controllano che le risposte restino giuste",
                  "«Prova» mostra quali brani trova per una domanda",
                ]}
                related={[
                  { label: "Apprendimento", to: "/admin/ai?tab=learning" },
                ]}
              />
              <Suspense fallback={fallback}>
                <KbAdminPage />
              </Suspense>
            </>
          ),

          pricing: (
            <>
              <SectionIntro
                title="Prezzi e margini"
                description="Dal costo del fornitore al prezzo per il cliente: ricarico per fascia e prezzi speciali per azienda."
                bullets={[
                  "Il ricarico di fascia vale per tutti i compiti di quella fascia",
                  "Un prezzo speciale vale per una sola azienda",
                  "I margini confrontano ogni giorno incassi e costi",
                ]}
                related={[
                  { label: "Costi e ricavi", to: "/admin/ai?section=monitor&tab=usage" },
                ]}
              />
              <Suspense fallback={fallback}>
                <AdminSettingsAIPricing />
              </Suspense>
            </>
          ),

          governance: (
            <>
              <SectionIntro
                title="Permessi dell'AI per azienda"
                description="Prima di agire l'AI passa tre controlli, in ordine: regole generali, permessi dell'azienda (qui sotto), budget del mese. Se uno blocca, si ferma."
                bullets={[
                  "1. Regole generali: se un'azione è bloccata, lo è per tutti e sempre",
                  "2. Permessi dell'azienda, qui sotto: contano solo se la regola generale lo consente",
                  "3. Budget AI del mese: finito il budget, l'azione non parte",
                  "Esempio: annullare un abbonamento nasce bloccato, quindi nessuna azienda può farlo con l'AI anche se qui glielo permetti",
                ]}
                related={[
                  { label: "Regole generali", to: "/admin/ai?tab=policies" },
                ]}
              />
              <Suspense fallback={fallback}>
                <AdminSettingsAIActions />
              </Suspense>
              <SectionIntro
                title="Memoria delle aziende"
                description="I fatti che Silvio ricorda quando parla con una certa azienda."
                bullets={[
                  "È diversa dalla memoria degli assistenti del team",
                  "Di solito si riempie da sola, dalle conversazioni",
                ]}
                related={[
                  { label: "Memoria del team", to: "/admin/ai?tab=memory" },
                ]}
              />
              <Suspense fallback={fallback}>
                <AdminSettingsAIMemory />
              </Suspense>
            </>
          ),

          voices: (
            <>
              <SectionIntro
                title="Voci"
                description="Le voci con cui gli assistenti telefonano e mandano messaggi vocali."
                related={[
                  { label: "Modelli per la voce", to: "/admin/ai?section=config&tab=routing" },
                ]}
              />
              <Suspense fallback={fallback}>
                <ElevenLabsVoiceConfig />
              </Suspense>
            </>
          ),

          "public-chat": (
            <>
              <SectionIntro
                title="Chat del sito"
                description="La chat da mettere sul sito: risponde ai visitatori, chiede nome e recapito e crea il contatto."
                bullets={[
                  "Il codice da incollare nel sito è qui sotto",
                  "Funziona senza accesso, da qualunque sito",
                  "È attiva anche su questa app, in basso a destra",
                ]}
              />
              <Suspense fallback={fallback}>
                <PublicChatbotSettings />
              </Suspense>
            </>
          ),
        }}
      />
  );
}
