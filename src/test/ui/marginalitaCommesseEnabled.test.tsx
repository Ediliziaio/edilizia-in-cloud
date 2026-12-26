import type { ReactNode } from 'react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
const m=vi.hoisted(()=>({rpc:vi.fn(),settings:vi.fn(),economics:vi.fn()}));
vi.mock('@/hooks/useEffectiveCompanyId',()=>({useEffectiveCompanyId:()=> 'company-a'}));
vi.mock('@/hooks/controlloGestione/cgRpc',()=>({cgRpc:m.rpc}));
vi.mock('@/lib/economiaCommesse',()=>({leggiEconomiaCommesse:m.economics}));
vi.mock('@/lib/orders/rateEOre',()=>({oreCommesse:async():Promise<Map<string,number>>=>new Map()}));
vi.mock('@/hooks/useSupplierPayments',()=>({allPaymentRows:async():Promise<never[]>=>[]}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:()=>{
 const builder:Record<string,unknown>={};for(const method of ['select','eq','abortSignal'])builder[method]=()=>builder;
 builder.maybeSingle=async()=>{m.settings();return{data:{peso_media:'quantita'},error:null as null}};
 return builder;
}}}));
import {useMarginalitaCommesse} from '@/hooks/controlloGestione/useMarginalitaCommesse';
beforeEach(()=>{
 m.rpc.mockReset();m.settings.mockReset();m.economics.mockReset();
 m.rpc.mockResolvedValue({data:{meta:{company_id:'company-a'},kpi:{},righe:[{id:'o1',preventivo:1000,variazioni:50,consuntivo:400,margine:650,pct_avanzamento:40,work_state:'open'}]},error:null});
 m.economics.mockResolvedValue([{id:'o1',costo_manodopera:30}]);
});afterEach(cleanup);
const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false}}})}>{children}</QueryClientProvider>;
describe('Note marginalità rinviabili senza cambiare normalizzazione',()=>{
 it('non invia RPC né query finché enabled è false',async()=>{
  const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
  const {result,rerender}=renderHook(({enabled})=>useMarginalitaCommesse(null,null,enabled),{initialProps:{enabled:false},wrapper:({children})=><QueryClientProvider client={client}>{children}</QueryClientProvider>});
  await new Promise(resolve=>setTimeout(resolve,30));expect(m.rpc).not.toHaveBeenCalled();expect(m.settings).not.toHaveBeenCalled();expect(result.current.fetchStatus).toBe('idle');
  rerender({enabled:true});await waitFor(()=>expect(result.current.isSuccess).toBe(true));
  expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.settings).toHaveBeenCalledTimes(1);
  expect(result.current.data?.righe[0]).toMatchObject({preventivo:1050,pct_avanzamento:0.4,costo_atteso:1000,margine_atteso:50,costo_manodopera:30,ore_manodopera:0});
 });
 it('resta attivo di default per i chiamanti esistenti',async()=>{
  const {result}=renderHook(()=>useMarginalitaCommesse(null),{wrapper});await waitFor(()=>expect(result.current.isSuccess).toBe(true));expect(m.rpc).toHaveBeenCalledTimes(1);
 });
});
