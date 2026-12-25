/**
 * CohortPage — quante aziende restano, mese dopo mese, per mese di arrivo; e quante se ne vanno.
 */
import { useState } from "react";
import { Grid3x3, TrendingDown, Users } from "lucide-react";
import { CohortChart, type VistaCohort } from "@/components/admin/CohortChart";
import { PaginaAzienda } from "@/components/shared/PaginaAzienda";
import { TabsContent } from "@/components/ui/tabs";

export default function CohortPage() {
  const [vista, setVista] = useState<VistaCohort>("matrice");
  return (
    <PaginaAzienda titolo="Analisi cohort" icona={Users} schede={{
      label: "Viste delle cohort", scelta: vista, onCambia: (id) => setVista(id as VistaCohort),
      voci: [{ id: "matrice", label: "Chi resta, per mese", icon: Grid3x3 }, { id: "churn", label: "Andamento medio", icon: TrendingDown }],
    }}>
      <TabsContent value={vista} className="mt-0 space-y-3">
        <CohortChart vista={vista} />
      </TabsContent>
    </PaginaAzienda>
  );
}
