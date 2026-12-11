import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdminLayout } from '@/components/layouts/AdminLayout';
import AdminDashboard from '@/pages/admin/AdminDashboard';
import CompaniesList from '@/pages/admin/CompaniesList';
import { qa } from 'virtual:admin-round3-boundary';
import '@/index.css';
Object.assign(window, { adminQa: qa });
function CompanyScenario() {
 return <><nav aria-label='Fixture di collaudo' className='mb-3 text-xs'><Link to='/admin/aziende?q=second&status=trial'>Vista B sintetica</Link></nav><CompaniesList /></>;
}
const client = new QueryClient({defaultOptions:{queries:{retryDelay:0}}});
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><TooltipProvider><BrowserRouter basename='/admin-round3-qa'><Routes><Route path='/admin' element={<AdminLayout />}><Route index element={<AdminDashboard />} /><Route path='aziende' element={<CompanyScenario />} /><Route path='*' element={<p>Destinazione sintetica</p>} /></Route></Routes></BrowserRouter></TooltipProvider></QueryClientProvider>);
