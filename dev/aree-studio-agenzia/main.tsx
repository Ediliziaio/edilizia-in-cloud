import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import "@/index.css";
import AccountantLayout from "@/pages/accountant/AccountantLayout";
import AccountantOverview from "@/pages/accountant/AccountantOverview";
import AccountantDashboard from "@/pages/accountant/AccountantDashboard";
import AccountantClients from "@/pages/accountant/AccountantClients";
import AccountantInbox from "@/pages/accountant/AccountantInbox";
import AccountantRequests from "@/pages/accountant/AccountantRequests";
import AccountantTeam from "@/pages/accountant/AccountantTeam";
import AccountantSettings from "@/pages/accountant/AccountantSettings";
import AccountantClient from "@/pages/accountant/AccountantClient";
import AccountantDeadlines from "@/pages/accountant/AccountantDeadlines";
import AccountantClosings from "@/pages/accountant/AccountantClosings";
import AccountantReport from "@/pages/accountant/AccountantReport";
import AccountantExports from "@/pages/accountant/AccountantExports";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { Toaster } from "sonner";
import { BillingModeProvider } from "@/contexts/BillingModeContext";
import AgenziaLayout from "@/pages/agenzia/AgenziaLayout";
import AgenziaClienti from "@/pages/agenzia/AgenziaClienti";
import AgenziaCliente from "@/pages/agenzia/AgenziaCliente";
import { AccountantAccessTab } from "@/components/settings/AccountantAccessTab";
import AgenziaLead from "@/pages/agenzia/AgenziaLead";
import AgenziaCampagne from "@/pages/agenzia/AgenziaCampagne";
import AgenziaCommerciale from "@/pages/agenzia/AgenziaCommerciale";
import AgenziaCollegamenti from "@/pages/agenzia/AgenziaCollegamenti";
import AgenziaObiettivi from "@/pages/agenzia/AgenziaObiettivi";
import AgenziaReport from "@/pages/agenzia/AgenziaReport";
import AgenziaReportSalvato from "@/pages/agenzia/AgenziaReportSalvato";
import AgenziaAttivita from "@/pages/agenzia/AgenziaAttivita";
import AgenziaPercorso from "@/pages/agenzia/AgenziaPercorso";
import AgenziaRegole from "@/pages/agenzia/AgenziaRegole";
import AgenziaTeam from "@/pages/agenzia/AgenziaTeam";

// A parte, perché si porta dietro tutto il gestionale.
const CompanyLayout = lazy(() => import("@/components/layouts/CompanyLayout").then((m) => ({ default: m.CompanyLayout })));

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <ConfirmProvider><HashRouter>
      <p className="bg-amber-100 px-4 py-1 text-right text-xs text-amber-950 print:hidden">Anteprima con dati inventati · <Link className="underline" to="/commercialista">Commercialista</Link> · <Link className="underline" to="/agenzia">Agenzia</Link></p>
      <Routes>
        <Route path="/commercialista" element={<AccountantLayout />}>
          <Route index element={<AccountantDashboard />} />
          <Route path="quadro" element={<AccountantOverview />} />
          <Route path="clienti" element={<AccountantClients />} />
          <Route path="clienti/:companyId" element={<AccountantClient />} />
          <Route path="inbox" element={<AccountantInbox />} />
          <Route path="richieste" element={<AccountantRequests />} />
          <Route path="team" element={<AccountantTeam />} />
          <Route path="profilo" element={<AccountantSettings />} />
          <Route path="scadenzario" element={<AccountantDeadlines />} />
          <Route path="chiusure" element={<AccountantClosings />} />
          <Route path="report" element={<AccountantReport />} />
          <Route path="esportazioni" element={<AccountantExports />} />
          <Route path="*" element={<p>Pagina fuori dall’anteprima.</p>} />
        </Route>
        <Route path="/agenzia" element={<AgenziaLayout />}>
          <Route index element={<AgenziaClienti />} />
          <Route path="clienti/:companyId" element={<AgenziaCliente />} />
          <Route path="lead" element={<AgenziaLead />} />
          <Route path="campagne" element={<AgenziaCampagne />} />
          <Route path="commerciale" element={<AgenziaCommerciale />} />
          <Route path="percorso" element={<AgenziaPercorso />} />
          <Route path="regole" element={<AgenziaRegole />} />
          <Route path="team" element={<AgenziaTeam />} />
          <Route path="collegamenti" element={<AgenziaCollegamenti />} />
          <Route path="obiettivi" element={<AgenziaObiettivi />} />
          <Route path="report" element={<AgenziaReport />} />
          <Route path="report/:reportId" element={<AgenziaReportSalvato />} />
          <Route path="attivita" element={<AgenziaAttivita />} />
        </Route>
        <Route path="/azienda" element={<BillingModeProvider><Suspense fallback={<p className="p-6">Caricamento…</p>}><CompanyLayout /></Suspense></BillingModeProvider>}>
          <Route path="*" element={<p className="p-6">Qui si aprirebbe la pagina del gestionale per l’azienda scelta.</p>} />
        </Route>
        <Route path="/delega" element={<div className="mx-auto max-w-4xl p-4"><AccountantAccessTab /></div>} />
        <Route path="*" element={<Navigate to="/commercialista" replace />} />
      </Routes>
    </HashRouter><Toaster position="bottom-center" /></ConfirmProvider>
  </QueryClientProvider>,
);
