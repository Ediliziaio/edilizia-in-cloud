import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdminLayout } from '@/components/layouts/AdminLayout';
import AdminDashboard from '@/pages/admin/AdminDashboard';
import CompaniesList from '@/pages/admin/CompaniesList';
import { AdminHubTabs } from '@/components/admin/AdminHubTabs';
import { qa } from 'virtual:admin-round2-boundary';
import '@/index.css';
Object.assign(window, { adminQa: qa });
function TabsDemo() {
 const [tab,setTab]=useState('missing');
 return <><h1>Sezioni di collaudo</h1><button type='button'>Prima del pannello</button><AdminHubTabs activeTab={tab} onChange={setTab} ariaLabel='Sezioni di collaudo' tabs={[{id:'one',label:'Prima sezione'},{id:'blocked',label:'Non abilitata',disabled:true},{id:'last',label:'Ultima sezione'}]} /><div role='tabpanel' id={'hub-panel-'+tab} aria-labelledby={'hub-tab-'+tab}>Sezione attiva: {tab}</div></>;
}
const client = new QueryClient({defaultOptions:{queries:{retryDelay:0}}});
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><TooltipProvider><MemoryRouter initialEntries={[location.search.includes('tabs') ? '/admin/qa-tabs' : '/admin']}><Routes><Route path='/admin' element={<AdminLayout />}><Route index element={<AdminDashboard />} /><Route path='aziende' element={<CompaniesList />} /><Route path='qa-tabs' element={<TabsDemo />} /></Route></Routes></MemoryRouter></TooltipProvider></QueryClientProvider>);
