import { MemoryRouter } from "react-router-dom";
import { RiepilogoConti } from "@/components/contabilita/RiepilogoConti";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";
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
const account=(id:string,codice:string,descrizione:string,natura:ContoContabile['natura']):ContoContabile=>({id,codice,descrizione,natura,attivo:true,movimentabile:true,mastro_id:null,voce_cee:null,sezione_cee:null});
const conti=[account('cost','30.01','Materiali','costo'),account('revenue','70.01','Vendite','ricavo'),account('bank','06.01','Banca','attivo'),account('supplier','13.04','Fornitori','passivo'),account('customer','05.01','Clienti','attivo')];
const journal=(id:string,origine:string,debit:string,credit:string,amount:number):Scrittura=>({id,origine,storno_di:null,esercizio:2026,numero:1,data_registrazione:'2026-05-01',causale:origine,descrizione:null,documento_numero:null,documento_data:null,contabilita_righe:[{riga:1,conto_id:debit,dare:amount,avere:0,descrizione:null},{riga:2,conto_id:credit,dare:0,avere:amount,descrizione:null}]});
const scritture=[...Array.from({length:1005},(_,i)=>journal(String(i),'fattura_ricevuta','cost','supplier',10)),journal('sale','fattura_emessa','customer','revenue',2000),journal('receipt','incasso_fattura','bank','customer',1000),journal('partial-payment','pagamento_banca','supplier','bank',500)];
if(location.search.includes('partial'))scritture[0]={...scritture[0],contabilita_righe:[scritture[0].contabilita_righe[0]]};
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
  <MemoryRouter><main>{location.search.includes("overview") ? <RiepilogoConti scritture={scritture} conti={conti} anno={2026} onRiprova={()=>{qa.changed++;}} /> : <><h1>Verifica conto generale</h1><Dialog defaultOpen><DialogContent className="max-w-3xl">
    <DialogTitle>Fattura sintetica</DialogTitle><DialogDescription>Materiali di prova · nessun dato aziendale</DialogDescription>
    <dl className="grid grid-cols-[12rem_1fr] items-center gap-4"><dt>Conto di costo</dt><dd><ContoDiCosto companyId="qa-company" fatturaId="qa-invoice" costoId={null} attuale="materiali" readOnly={location.search.includes('readonly')} onCambiato={() => { qa.changed++; }} /></dd><dt>Commessa</dt><dd>Commessa sintetica</dd></dl>
  </DialogContent></Dialog></>}</main><Toaster /></MemoryRouter>
</QueryClientProvider>);
