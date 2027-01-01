// La pagina vera del subappaltatore, sopra le funzioni vere dei SAL (database-sal.mjs). Nessun accesso alla ditta.
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { AuthContext } from '@/contexts/AuthContext';
import { ConfirmProvider } from '@/components/ui/confirm-dialog';
import SubappaltatoreDetail from '@/pages/azienda/SubappaltatoreDetail';
import '@/index.css';
const id = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, '0')}`;
const contratto = new URLSearchParams(location.search).get('contratto');
const auth = { user: { id: id(90) }, effectiveCompany: { id: id(1), name: 'Impresa di prova' }, profile: { id: id(90), company_id: id(1) }, userRole: 'company_admin' } as unknown as React.ContextType<typeof AuthContext>;
const inizio = `/s/${id(30)}?tab=contabilita&vista=sal${contratto ? `&contratto=${contratto}` : ''}`;
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <AuthContext.Provider value={auth}><ConfirmProvider>
      <MemoryRouter initialEntries={[inizio]}><Routes><Route path="/s/:id" element={<SubappaltatoreDetail />} /></Routes></MemoryRouter>
    </ConfirmProvider><Toaster richColors /></AuthContext.Provider>
  </QueryClientProvider>);
