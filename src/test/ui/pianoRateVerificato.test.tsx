import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, keepPreviousData } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';

const m = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:(...args:unknown[])=>m.rpc(...args)}}));
import { usePianoRateVerificato } from '@/hooks/usePianoRateVerificato';

describe('verifica piano rate per azienda e commessa',()=>{
 it('non considera verificata un’altra commessa durante il cambio, neanche con placeholder globale',async()=>{
  let completa:((v:unknown)=>void)|undefined;
  m.rpc.mockImplementation((_name:string, {p_order}:{p_order:string})=>p_order==='a'
   ? Promise.resolve({data:false,error:null}) : new Promise(resolve=>{completa=resolve}));
  const client=new QueryClient({defaultOptions:{queries:{retry:false,placeholderData:keepPreviousData}}});
  const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view=renderHook(({ordine})=>usePianoRateVerificato('c',ordine),{wrapper,initialProps:{ordine:'a'}});
  await waitFor(()=>expect(view.result.current.isSuccess && view.result.current.data===false).toBe(true));
  view.rerender({ordine:'b'});
  expect(view.result.current.isFetching || view.result.current.isPlaceholderData).toBe(true);
  completa?.({data:true,error:null});
  await waitFor(()=>expect(view.result.current.data).toBe(true));
  expect(m.rpc).toHaveBeenCalledWith('rate_piano_da_verificare',{p_company:'c',p_order:'a'});
  expect(m.rpc).toHaveBeenCalledWith('rate_piano_da_verificare',{p_company:'c',p_order:'b'});
 });
 it('la riverifica in sottofondo non nasconde i numeri della commessa, ma ferma chi crea fatture',()=>{
  const regola=(file:string)=>readFileSync(file,'utf8').split('\n').find(r=>/const piano(Rate)?Affidabile ?=/.test(r))!;
  const pagina=regola('src/pages/azienda/OrderDetail.tsx');
  expect(pagina).toContain('.data === false');
  expect(pagina).toContain('!pianoRateVerifica.isPlaceholderData');
  expect(pagina).not.toContain('isFetching');
  for(const file of ['FatturaRateDialog','CreaFatturaDialog']) expect(regola(`src/components/orders/${file}.tsx`)).toContain('.isFetching');
 });
});
