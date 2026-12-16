import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { HashRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import "@/index.css";
import AccountantLayout from "@/pages/accountant/AccountantLayout";
import AccountantOverview from "@/pages/accountant/AccountantOverview";
import AccountantDashboard from "@/pages/accountant/AccountantDashboard";
import AccountantClient from "@/pages/accountant/AccountantClient";
import AccountantDeadlines from "@/pages/accountant/AccountantDeadlines";
import AccountantClosings from "@/pages/accountant/AccountantClosings";
import AccountantExports from "@/pages/accountant/AccountantExports";
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import { Toaster } from "sonner";
import AgenziaLayout from "@/pages/agenzia/AgenziaLayout";
import AgenziaClienti from "@/pages/agenzia/AgenziaClienti";
import AgenziaCliente from "@/pages/agenzia/AgenziaCliente";

createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={new QueryClient()}>
    <ConfirmProvider><HashRouter>
      <p className="bg-amber-100 px-4 py-1 text-xs text-amber-950 print:hidden">Anteprima con dati inventati · <Link className="underline" to="/commercialista/quadro">Commercialista</Link> · <Link className="underline" to="/agenzia">Agenzia</Link></p>
      <Routes>
        <Route path="/commercialista" element={<AccountantLayout />}>
          <Route index element={<AccountantDashboard />} />
          <Route path="quadro" element={<AccountantOverview />} />
          <Route path="clienti/:companyId" element={<AccountantClient />} />
          <Route path="scadenzario" element={<AccountantDeadlines />} />
          <Route path="chiusure" element={<AccountantClosings />} />
          <Route path="esportazioni" element={<AccountantExports />} />
          <Route path="*" element={<p>Pagina fuori dall’anteprima.</p>} />
        </Route>
        <Route path="/agenzia" element={<AgenziaLayout />}>
          <Route index element={<AgenziaClienti />} />
          <Route path="clienti/:companyId" element={<AgenziaCliente />} />
        </Route>
        <Route path="/azienda/*" element={<p className="p-6">Qui si aprirebbe il gestionale dell’azienda scelta. <Link className="underline" to="/agenzia">Indietro</Link></p>} />
        <Route path="*" element={<Navigate to="/commercialista/quadro" replace />} />
      </Routes>
    </HashRouter><Toaster /></ConfirmProvider>
  </QueryClientProvider>,
);
