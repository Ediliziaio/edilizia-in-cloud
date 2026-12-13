import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useFattureCommessa } from '@/hooks/useContabilitaLavori';
const mock=vi.hoisted(()=>({quote:[] as unknown[], docs:[] as unknown[], errore:null as Error|null}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:async()=>({data:mock.quote,error:mock.errore}),
 from:()=>{const q:any={};for(const k of ['select','eq','is','in','order','limit'])q[k]=()=>q;q.then=(ok:(v:unknown)=>unknown)=>Promise.resolve({data:mock.docs,error:null}).then(ok);return q;}
}}));
const apri=()=>{const client=new QueryClient({defaultOptions:{queries:{retry:false}}});return renderHook(()=>useFattureCommessa('o1','c1',true),{wrapper:({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});};
describe('Fatture selezionabili per certificato',()=>{
 it('consente solo fatture intere certe e non riferimenti, quote parziali o quote incerte',async()=>{
  mock.errore=null;mock.quote=[{fattura_id:'intera',stato:'intera',importo:null},{fattura_id:'tutta',stato:'quota',importo:122},{fattura_id:'meta',stato:'quota',importo:61},{fattura_id:'incerta',stato:'da_verificare',importo:null},{fattura_id:'pa',stato:'riferimento',importo:null}];
  mock.docs=['intera','tutta','meta','incerta','pa'].map(id=>({id,totale_documento:122,tipo:'fattura',stato:'emessa'}));
  const {result}=apri();await waitFor(()=>{if(result.current.error) throw result.current.error; expect(result.current.isSuccess).toBe(true)});expect(result.current.data?.map(f=>f.id)).toEqual(['intera','tutta']);
 });
 it('mostra errore se il controllo delle quote non risponde',async()=>{
  mock.errore=new Error('Servizio quote non disponibile');const {result}=apri();await waitFor(()=>expect(result.current.isError).toBe(true));expect(result.current.data).toBeUndefined();
 });
 it('non presenta come lista vuota le fatture omesse dalla RLS',async()=>{
  mock.errore=null;mock.quote=[{fattura_id:'riservata',stato:'intera',importo:null}];mock.docs=[];
  const {result}=apri();await waitFor(()=>expect(result.current.isError).toBe(true));
  expect(result.current.error?.message).toBe('Documenti o ripartizioni non disponibili');
 });
});
