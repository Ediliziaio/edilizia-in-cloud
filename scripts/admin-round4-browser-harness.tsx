import { CompanyFollowUp } from "@/components/admin/company/CompanyFollowUp";
import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link, useNavigate, useSearchParams } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AdminLayout } from '@/components/layouts/AdminLayout';
import AdminDashboard from '@/pages/admin/AdminDashboard';
import CompaniesList from '@/pages/admin/CompaniesList';
import { CompanyDeleteDialog } from '@/components/admin/company/CompanyDeleteDialog';
import { qa } from 'virtual:admin-round4-boundary';
import { CompanyDetailNavigation } from '@/components/admin/company/CompanyDetailNavigation';
import { CompanyDetailHeader } from '@/components/admin/company/CompanyDetailHeader';
import { Tabs } from '@/components/ui/tabs';
import { clientListHref } from '@/lib/admin/clientNavigation';
import type { Company } from '@/types/auth';
import '@/index.css';
Object.assign(window, { adminQa: qa });
function CompanyScenario() {
 return <><nav aria-label='Fixture di collaudo' className='mb-3 text-xs'><Link to='/admin/aziende?q=second&status=trial'>Vista B sintetica</Link></nav><CompaniesList /></>;
}
function DetailScenario() {
 const [params, setParams] = useSearchParams(); const navigate=useNavigate();
 const value=params.get('tab')||'panoramica';
 const change=(tab:string)=>setParams(previous=>{const next=new URLSearchParams(previous);next.set('tab',tab);return next;});
 const company={id:'synthetic-company',name:'Impresa sintetica',email:'persona@example.test',status:'active',sector:'altro',created_at:'2026-01-01',trial_ends_at:null} as Company;
 return <div className='space-y-5'><CompanyDetailHeader company={company} onBack={()=>navigate(clientListHref(params.get('list')))} onImpersonate={()=>{throw Error('Not allowed')}}/><Tabs value={value} onValueChange={change}><CompanyDetailNavigation value={value} onChange={change}/>{value==='panoramica' && <div className='mt-5'><CompanyFollowUp companyId='synthetic-company' email='persona@example.test' phone={null}/></div>}<section className='mt-5 rounded-lg border p-6'><h2 className='font-semibold'>Contenuto sintetico della sezione {value}</h2><p className='text-muted-foreground'>Collaudo locale della navigazione. Nessun dato aziendale reale.</p></section></Tabs></div>;
}
function DeleteScenario() {
 const [open,setOpen]=React.useState(true);
 return <CompanyDeleteDialog companyId='synthetic-company' companyName='Impresa sintetica' open={open} onOpenChange={setOpen} onDelete={async()=>{qa.deleteRequests=(qa.deleteRequests??0)+1;if(qa.deleteMode==='fail')throw new Error('Backup sintetico incompleto: azienda non toccata');if(qa.deleteMode==='pending')await new Promise<void>(resolve=>{qa.finishDeletion=resolve;});}} />;
}
const client = new QueryClient({defaultOptions:{queries:{retryDelay:0}}});
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><TooltipProvider><BrowserRouter basename='/admin-round4-qa'><Routes><Route path='/admin' element={<AdminLayout />}><Route index element={<AdminDashboard />} /><Route path='aziende' element={<CompanyScenario />} /><Route path='aziende/:id' element={<DetailScenario />} /><Route path='delete-qa' element={<DeleteScenario />} /><Route path='*' element={<p>Destinazione sintetica</p>} /></Route></Routes></BrowserRouter></TooltipProvider></QueryClientProvider>);
