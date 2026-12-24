/**
 * Fornitori AI (dentro Fatturato, Ricavi): modelli, markup per compito, costi veri contro ricavi.
 * Le aziende non vedono queste configurazioni.
 */
import { useState } from "react";
import { VisteElenco } from "@/components/orders/BarraElenco";
import { AdminAiMarginsOverview } from "./AdminAiMarginsOverview";
import { AdminMarkupConfigTab } from "./AdminMarkupConfigTab";
import { AdminModelConfigTab } from "./AdminModelConfigTab";
import { AdminAiPerCompanyTable } from "./AdminAiPerCompanyTable";
import { AdminAiSpesaRealeCard } from "./AdminAiSpesaRealeCard";
import { AdminAiAddebitiMisureCard } from "./AdminAiAddebitiMisureCard";

type Vista = "overview" | "markup" | "models" | "companies";

export function AdminAiMarginsPanel() {
  const [vista, setVista] = useState<Vista>("overview");
  return (
    <>
      {/* Prima di tutto il resto: la spesa vera, letta dal registro addebiti.
          Le viste qui sotto passano ancora da get_ai_economics_dashboard, che
          legge ai_model_usage_log (7 righe contro le 1073 del ledger). */}
      <AdminAiSpesaRealeCard />

      {/* Le due strade di addebito insieme, i lavori chiusi senza AI, il costo nostro. */}
      <AdminAiAddebitiMisureCard />

      <div className="max-w-full overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <VisteElenco label="Margini, listino e modelli" className="max-w-none" valore={vista} onCambia={setVista} viste={[
          { id: "overview", nome: "Margini" }, { id: "markup", nome: "Listino markup" },
          { id: "models", nome: "Modelli per compito" }, { id: "companies", nome: "Per azienda" },
        ]} />
      </div>
      {vista === "overview" ? <AdminAiMarginsOverview /> : vista === "markup" ? <AdminMarkupConfigTab /> : vista === "models" ? <AdminModelConfigTab /> : <AdminAiPerCompanyTable />}
    </>
  );
}
