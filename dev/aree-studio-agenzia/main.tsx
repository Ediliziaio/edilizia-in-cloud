import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import "@/index.css";
import AccountantLayout from "@/pages/accountant/AccountantLayout";
import AccountantOverview from "@/pages/accountant/AccountantOverview";
import AgenziaLayout from "@/pages/agenzia/AgenziaLayout";
import AgenziaClienti from "@/pages/agenzia/AgenziaClienti";
import AgenziaCliente from "@/pages/agenzia/AgenziaCliente";
import AgenziaLead from "@/pages/agenzia/AgenziaLead";
import AgenziaCampagne from "@/pages/agenzia/AgenziaCampagne";
import AgenziaCommerciale from "@/pages/agenzia/AgenziaCommerciale";
import AgenziaCollegamenti from "@/pages/agenzia/AgenziaCollegamenti";
import AgenziaObiettivi from "@/pages/agenzia/AgenziaObiettivi";
import AgenziaReport from "@/pages/agenzia/AgenziaReport";
import AgenziaReportSalvato from "@/pages/agenzia/AgenziaReportSalvato";
import AgenziaAttivita from "@/pages/agenzia/AgenziaAttivita";
import AgenziaPercorso from "@/pages/agenzia/AgenziaPercorso";
import { Toaster } from "sonner";

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <HashRouter>
      <p className="bg-amber-100 px-4 py-1 text-right text-xs text-amber-950 print:hidden">Anteprima con dati inventati · <Link className="underline" to="/commercialista/quadro">Commercialista</Link> · <Link className="underline" to="/agenzia">Agenzia</Link></p>
      <Routes>
        <Route path="/commercialista" element={<AccountantLayout />}>
          <Route path="quadro" element={<AccountantOverview />} />
          <Route path="*" element={<p>Pagina fuori dall’anteprima.</p>} />
        </Route>
        <Route path="/agenzia" element={<AgenziaLayout />}>
          <Route index element={<AgenziaClienti />} />
          <Route path="clienti/:companyId" element={<AgenziaCliente />} />
          <Route path="lead" element={<AgenziaLead />} />
          <Route path="campagne" element={<AgenziaCampagne />} />
          <Route path="commerciale" element={<AgenziaCommerciale />} />
          <Route path="percorso" element={<AgenziaPercorso />} />
          <Route path="collegamenti" element={<AgenziaCollegamenti />} />
          <Route path="obiettivi" element={<AgenziaObiettivi />} />
          <Route path="report" element={<AgenziaReport />} />
          <Route path="report/:reportId" element={<AgenziaReportSalvato />} />
          <Route path="attivita" element={<AgenziaAttivita />} />
        </Route>
        <Route path="/azienda/*" element={<p className="p-6">Qui si aprirebbe il gestionale dell’azienda scelta. <Link className="underline" to="/agenzia">Indietro</Link></p>} />
        <Route path="*" element={<Navigate to="/commercialista/quadro" replace />} />
      </Routes>
      <Toaster position="bottom-center" />
    </HashRouter>
  </QueryClientProvider>,
);
