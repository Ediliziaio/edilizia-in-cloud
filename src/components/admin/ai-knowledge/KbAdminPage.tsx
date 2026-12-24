/** Conoscenze dell'AI: documenti, domande di prova, prova di ricerca, qualità, spesa e fonti esterne. */
import { lazy, Suspense, useState } from "react";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { Skeleton } from "@/components/ui/skeleton";
import { KbQaTestsTab } from "./KbQaTestsTab";
import { KbPlaygroundTab } from "./KbPlaygroundTab";
import { KbQualityTab } from "./KbQualityTab";
import { KbBudgetTab } from "./KbBudgetTab";
import { KbExternalSourcesTab } from "./KbExternalSourcesTab";

const AdminSettingsAIKnowledge = lazy(() => import("@/pages/admin/settings/AdminSettingsAIKnowledge"));

const VISTE = {
  docs: { nome: "Documenti", contenuto: AdminSettingsAIKnowledge },
  qa: { nome: "Domande di prova", contenuto: KbQaTestsTab },
  playground: { nome: "Prova", contenuto: KbPlaygroundTab },
  quality: { nome: "Qualità", contenuto: KbQualityTab },
  budget: { nome: "Spesa", contenuto: KbBudgetTab },
  external: { nome: "Fonti esterne", contenuto: KbExternalSourcesTab },
};

export function KbAdminPage() {
  const [vista, setVista] = useState<keyof typeof VISTE>("docs");
  const Contenuto = VISTE[vista].contenuto;
  return (
    <>
      <div className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <VisteElenco<string> label="Conoscenze" className="max-w-none" valore={vista} onCambia={(id) => setVista(id as keyof typeof VISTE)}
          viste={Object.entries(VISTE).map(([id, { nome }]) => ({ id, nome }))} />
      </div>
      <Suspense fallback={<Skeleton className="h-[400px]" />}><Contenuto /></Suspense>
    </>
  );
}
