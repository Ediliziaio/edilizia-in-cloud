import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import { useAffidamentiCommessa } from '@/hooks/useAffidamentiCommessa';
import { AffidaVociDialog } from '@/components/orders/AffidaVociDialog';
import { LavorazioniAffidateDialog } from '@/components/subappaltatori/LavorazioniAffidateDialog';
import { elencoDaAffidamenti } from '@/lib/orders/ditteLavori';
import { riepilogoChiFaCosa } from '@/lib/subappaltatori/affidamentiCommessa';
import { supabase } from './supabase-locale';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/formatters';
import '@/index.css';
const id=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const fasi=[{id:id(15),name:'Opere provvisionali',position:1}];
const voci=[{id:id(20),phase_id:id(15),descrizione:'Ponteggi',costo_manodopera:0,tariffa_id:null,quantita:300,unita:'mq',importo:18000,costo_materiali:0}];
function App(){
  const [editor,setEditor]=useState(false),[contratto,setContratto]=useState<string|null>(null);
  const quote=useAffidamentiCommessa(id(10));
  const ditte=useQuery({queryKey:['ditte-demo'],queryFn:async()=>{const {data,error}=await supabase.from('subappaltatori').select('id,ragione_sociale');if(error)throw error;return data??[];}});
  const totale=riepilogoChiFaCosa(voci,quote.data??[]);
  return <main className="mx-auto max-w-5xl space-y-6 p-6 sm:p-10">
    <p className="text-sm font-medium text-amber-700">Prova locale · dati dimostrativi</p>
    <header className="space-y-2"><h1 className="text-3xl font-semibold">Una lavorazione, più ditte</h1>
      <p className="text-muted-foreground">Ponteggi: montaggio, noleggio e smontaggio sulla stessa voce del computo.</p></header>
    <section className="grid grid-cols-3 gap-3 rounded-xl border bg-white p-5">
      <div><p className="text-sm text-muted-foreground">Voce del computo</p><p className="text-xl font-semibold">300 mq</p></div>
      <div><p className="text-sm text-muted-foreground">Totale acquisito</p><p className="text-xl font-semibold">{formatCurrency(totale.venduto)}</p></div>
      <div><p className="text-sm text-muted-foreground">Costi delle ditte</p><p className="text-xl font-semibold">{formatCurrency(totale.costoDitte)}</p>{totale.quoteSenzaPrezzo>0&&<p className="text-xs text-amber-700">{totale.quoteSenzaPrezzo} prezzi da definire</p>}</div>
    </section>
    <Button size="lg" onClick={()=>setEditor(true)}>Gestisci ditte e attività</Button>
    <section className="space-y-3">{(ditte.data??[]).filter(d=>quote.data?.some(a=>a.subappaltatore_id===d.id)).map(d=><article key={d.id} className="space-y-3 rounded-xl border bg-white p-5">
      <div className="flex items-center justify-between gap-3"><h2 className="font-semibold">{d.ragione_sociale}</h2><Button variant="outline" onClick={()=>setContratto(d.id)}>Anteprima lavori</Button></div>
      {(quote.data??[]).filter(a=>a.subappaltatore_id===d.id).map(a=><p key={a.id} className="text-sm">{a.attivita||'Attività non specificata'} · {a.quantita} mq · {a.prezzo_unitario==null?'Prezzo da definire':formatCurrency(a.quantita*a.prezzo_unitario)}</p>)}
    </article>)}</section>
    {!quote.data?.length&&<p className="rounded-lg border border-dashed p-6 text-muted-foreground">Aggiungi le tre attività e scegli una ditta per ciascuna. Le modifiche restano salvate in questa prova locale.</p>}
    {(quote.isError||ditte.isError)&&<p role="alert">Impossibile leggere i dati locali.</p>}
    {editor&&<AffidaVociDialog orderId={id(10)} companyId={id(1)} voci={voci} fasi={fasi} onChiudi={()=>setEditor(false)} onCambio={()=>void quote.refetch()}/>}
    {contratto&&<LavorazioniAffidateDialog titolo={`Lavori di ${ditte.data?.find(d=>d.id===contratto)?.ragione_sociale}`} righe={elencoDaAffidamenti(fasi,voci,quote.data??[],contratto,null)} onClose={()=>setContratto(null)}/>}
    <Toaster richColors />
  </main>;
}
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}><App/></QueryClientProvider>);
