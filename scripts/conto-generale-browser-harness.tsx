import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { ContoDiCosto } from '@/components/fatturazione/ContoDiCosto';
import { qa } from 'virtual:conto-generale-boundary';
import '@/index.css';
Object.assign(window, { contoQa: qa });
window.addEventListener('eic-financial-refresh', () => { qa.refreshes++; });
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <main><h1>Verifica conto generale</h1><Dialog defaultOpen><DialogContent className="max-w-3xl">
    <DialogTitle>Fattura sintetica</DialogTitle><DialogDescription>Materiali di prova · nessun dato aziendale</DialogDescription>
    <dl className="grid grid-cols-[12rem_1fr] items-center gap-4"><dt>Conto di costo</dt><dd><ContoDiCosto companyId="qa-company" fatturaId="qa-invoice" costoId={null} attuale="materiali" readOnly={location.search.includes('readonly')} onCambiato={() => { qa.changed++; }} /></dd><dt>Commessa</dt><dd>Commessa sintetica</dd></dl>
  </DialogContent></Dialog></main><Toaster />
</QueryClientProvider>);
