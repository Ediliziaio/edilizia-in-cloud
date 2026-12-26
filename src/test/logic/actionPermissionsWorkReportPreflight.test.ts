import {beforeEach,expect,it,vi} from 'vitest';
import type {RapportoInCoda} from '@/lib/campo/rapportoInCoda';
const m=vi.hoisted(()=>({rpc:vi.fn(),upload:vi.fn(),write:vi.fn(),assignment:vi.fn()}));
vi.mock('@/lib/campo/rapportinoAssignment',()=>({hasRapportinoAssignment:m.assignment}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{
 rpc:m.rpc,storage:{from:()=>({upload:m.upload})},from:()=>{
  const query={select:()=>query,eq:()=>query,is:()=>query,in:()=>query,maybeSingle:async():Promise<{data:null;error:null}>=>({data:null,error:null}),insert:m.write,update:m.write};return query;
 },
}}));
import {inviaRapportoInCoda} from '@/lib/campo/rapportoInCoda';
const payload:RapportoInCoda={company_id:'company',order_id:'order',user_id:'worker',giorno:'2026-12-05',roleType:'employee',campi:{descrizione_lavori:'Local draft'},mezzi:[],allegati:[{percorso:'company/order/bozza/aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa.jpg',bytes:new Uint8Array([1,2]).buffer,contentType:'image/jpeg'}]};
beforeEach(()=>{vi.clearAllMocks();m.assignment.mockResolvedValue(true);m.rpc.mockResolvedValue({data:{actor:'worker',company:'company',order:'order',report:null,create:true,edit:true,send:true},error:null});});
it.each(['create','send'])('rechecks %s before upload or queued writes, preserving the local payload',async action=>{
 const before=JSON.stringify(payload.campi);m.rpc.mockResolvedValue({data:{actor:'worker',company:'company',order:'order',report:null,create:true,edit:true,send:true,[action]:false},error:null});
 await expect(inviaRapportoInCoda(payload,'report')).rejects.toThrow('La bozza resta sul dispositivo');expect(m.upload).not.toHaveBeenCalled();expect(m.write).not.toHaveBeenCalled();expect(JSON.stringify(payload.campi)).toBe(before);
});
it('rejects a receipt for another actor before any photo upload',async()=>{
 m.rpc.mockResolvedValue({data:{actor:'other',company:'company',order:'order',report:null,create:true,edit:true,send:true},error:null});
 await expect(inviaRapportoInCoda(payload,'report')).rejects.toThrow('non verificata');expect(m.upload).not.toHaveBeenCalled();expect(m.write).not.toHaveBeenCalled();
});
it('does not continue on a preflight network failure',async()=>{
 m.rpc.mockRejectedValue(new Error('Failed to fetch'));await expect(inviaRapportoInCoda(payload,'report')).rejects.toThrow('Failed to fetch');expect(m.upload).not.toHaveBeenCalled();expect(m.write).not.toHaveBeenCalled();
});
