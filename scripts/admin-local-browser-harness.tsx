/** Local UI audit: actual components, synthetic hooks, no Auth session. */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdminLayout } from '@/components/layouts/AdminLayout';
import UsersList from '@/pages/admin/UsersList';
import { SafeOutreachMessage } from '@/components/admin/outreach/SafeOutreachMessage';
import { qa } from 'virtual:admin-local-boundary';
import '@/index.css';
Object.assign(window, { adminQa: qa });
const client = new QueryClient({defaultOptions:{queries:{retry:false}}});
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><TooltipProvider><MemoryRouter initialEntries={['/admin/utenti']}><Routes><Route path='/admin' element={<AdminLayout />}><Route path='utenti' element={<UsersList />} /><Route path='*' element={<section><h1>Schermata sintetica</h1><SafeOutreachMessage html={'<p>Messaggio di prova <a href="javascript:window.__xss=1">link</a><img src="data:," onerror="window.__xss=1"></p><script>window.__xss=1</script>'} /></section>} /></Route></Routes></MemoryRouter></TooltipProvider></QueryClientProvider>);
