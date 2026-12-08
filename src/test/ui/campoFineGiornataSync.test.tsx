import {act,cleanup,renderHook,waitFor}from'@testing-library/react';
import {QueryClient,QueryClientProvider}from'@tanstack/react-query';
import type {ReactNode}from'react';
import{afterEach,beforeEach,describe,expect,it,vi}from'vitest';
import{useFineGiornataServer}from'@/hooks/campo/useFineGiornataServer';
const state=vi.hoisted(()=>({getAll:vi.fn(),remove:vi.fn(),rpc:vi.fn(),listeners:{}as Record<string,()=>void>}));
vi.mock('@/lib/campo/sync-queue',()=>({syncQueue:{getAll:state.getAll,remove:state.remove,on:(event:string,callback:()=>void)=>{state.listeners[event]=callback;return()=>{};}}}));
vi.mock('@/hooks/campo/useOfflineSync',()=>({useOfflineSync:()=>({enqueue:vi.fn(),sync:vi.fn()})}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{rpc:()=>{const p=state.rpc();p.setHeader=()=>p;return p;}}}));
const c={order_id:'o',codice:'C',squadra_id:null as string | null,squadra_nome:null as string | null,rapportino_inviato:true,materiali:{stato:'non_risposto' as const,revision:0,updated_at:null as string | null}};
const item=()=>({id:'i',type:'fine_giornata_materiali',status:'failed',errorCode:'40001',payload:{company_id:'C',user_id:'U',giorno:'2026-12-04',order_id:'o',squadra_id:null as string | null}});
function render(){const q=new QueryClient({defaultOptions:{queries:{retry:false}}});return renderHook(()=>useFineGiornataServer('C','U','2026-12-04'),{wrapper:({children}:{children:ReactNode})=><QueryClientProvider client={q}>{children}</QueryClientProvider>});}
beforeEach(()=>{vi.clearAllMocks();state.listeners={};state.getAll.mockResolvedValue([item()]);state.remove.mockResolvedValue(undefined);state.rpc.mockResolvedValue({data:{company_id:'C',user_id:'U',giorno:'2026-12-04',can_write:true,cantieri:[c]},error:null});});afterEach(cleanup);
describe('Riconciliazione coda e conflitti materiali',()=>{
 it('scarta solo un conflitto certo dopo rilettura server riuscita',async()=>{const h=render();await waitFor(()=>expect(h.result.current.localiPronti&&h.result.current.isSuccess).toBe(true));await act(async()=>{await h.result.current.rileggiConflitto(c);});expect(state.remove).toHaveBeenCalledWith('i');});
 it('server non leggibile conserva la risposta locale rifiutata',async()=>{const h=render();await waitFor(()=>expect(h.result.current.localiPronti&&h.result.current.isSuccess).toBe(true));state.rpc.mockResolvedValue({data:null,error:{message:'Offline'}});await act(async()=>{await expect(h.result.current.rileggiConflitto(c)).rejects.toThrow('risposta locale conservata');});expect(state.remove).not.toHaveBeenCalled();});
 it('non cancella una risposta ritentata nel frattempo',async()=>{const h=render();await waitFor(()=>expect(h.result.current.localiPronti&&h.result.current.isSuccess).toBe(true));state.getAll.mockResolvedValue([{...item(),status:'syncing'}]);await act(async()=>{await expect(h.result.current.rileggiConflitto(c)).rejects.toThrow('risposta è cambiata');});expect(state.remove).not.toHaveBeenCalled();});
 it('snapshot locale vecchio non nasconde una risposta appena accodata',async()=>{let resolveOld!:(v:unknown[])=>void;state.getAll.mockImplementationOnce(()=>new Promise(r=>resolveOld=r));const h=render();await act(async()=>{state.listeners.change();});await waitFor(()=>expect(h.result.current.pendente(c)?.id).toBe('i'));await act(async()=>{resolveOld([]);});expect(h.result.current.pendente(c)?.id).toBe('i');});
});
