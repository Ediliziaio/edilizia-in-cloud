import { beforeEach, describe, expect, it, vi } from "vitest";
import { DbMinimo } from "../helpers/edgeFinto";
import { assignedSiteIds, requireSiteAccess } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/siteAccess";
import { sceltaCantiere } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/sceltaCantiere";
import type { ToolCtx } from "../../../supabase/functions/whatsapp-ai-processor/tools/shared/types";
let db: DbMinimo;let ctx:ToolCtx;
const oggi=new Date('2026-12-07T08:00:00Z');
const order=(id:string,company_id='azienda')=>({id,company_id,order_code:id,description:id,client_name:null as null,indirizzo_lavori:`Via ${id}`,status:'in_corso',work_start_date:null as null,work_end_date:null as null,deleted_at:null as null});
beforeEach(()=>{
 db=new DbMinimo();db.tabelle.orders=[order('nuovo'),order('secondo'),order('legacy'),order('altra','altra-azienda')];
 db.rpcs.programmazione_cantieri_operatore=()=>[{order_id:'nuovo'}];
 ctx={supabase:db,company_id:'azienda',user_id:'utente',employee_id:'dipendente',kind:'operaio',role_grants:['cantieri.list_assigned']} as unknown as ToolCtx;
});
describe('incarichi continui nella scelta cantiere WhatsApp',()=>{
 it('un incarico creato dalla programmazione entra nello stesso elenco senza creare duplicati legacy',async()=>{
  db.tabelle.order_employees=[{order_id:'nuovo',employee_id:'dipendente'},{order_id:'legacy',employee_id:'dipendente'}];
  expect(await assignedSiteIds(ctx,'2026-12-07')).toEqual(new Set(['nuovo','legacy']));
  expect(db.rpcChiamate).toContainEqual({nome:'programmazione_cantieri_operatore',args:{p_company_id:'azienda',p_user_id:'utente',p_employee_id:'dipendente',p_giorno:'2026-12-07'}});
  expect(db.scritture).toEqual([]);
 });
 it('funziona per un mittente dipendente senza account gestionale',async()=>{
  ctx.user_id=null;expect(await assignedSiteIds(ctx,'2026-12-07')).toEqual(new Set(['nuovo']));
  expect(db.rpcChiamate[0].args.p_user_id).toBeNull();expect(db.rpcChiamate[0].args.p_employee_id).toBe('dipendente');
 });
 it('una sola assegnazione è proposta, mentre due incarichi compatibili richiedono la scelta',async()=>{
  expect((await sceltaCantiere(ctx,{},oggi)).proposto?.id).toBe('nuovo');
  db.rpcs.programmazione_cantieri_operatore=()=>[{order_id:'nuovo'},{order_id:'secondo'}];
  const scelta=await sceltaCantiere(ctx,{},oggi);expect(scelta.proposto).toBeNull();expect(scelta.candidati.map(c=>c.id).sort()).toEqual(['nuovo','secondo']);
 });
 it('nessun incarico o una revoca non lasciano una selezione autorizzata nella sessione',async()=>{
  await expect(requireSiteAccess(ctx,'nuovo')).resolves.toBeUndefined();db.rpcs.programmazione_cantieri_operatore=()=>[];
  await expect(requireSiteAccess(ctx,'nuovo')).rejects.toThrow('non assegnato');
 });
 it('filtra comunque il tenant dell’ordine prima di offrire un documento a quel cantiere',async()=>{
  db.rpcs.programmazione_cantieri_operatore=()=>[{order_id:'altra'}];
  const scelta=await sceltaCantiere(ctx,{},oggi);expect(scelta.candidati).toEqual([]);await expect(requireSiteAccess(ctx,'altra')).rejects.toThrow('questa azienda');
 });
 it.each(['42501','500'])('un errore %s della fonte non diventa una prova di assenza',async(code)=>{
  vi.spyOn(db,'rpc').mockResolvedValue({data:null,error:{code,message:'servizio non disponibile'}});
  await expect(assignedSiteIds(ctx,'2026-12-07')).rejects.toThrow('unavailable');
 });
 it('un servizio non ancora installato conserva solo le relazioni native senza chiamare altre automazioni',async()=>{
  db.tabelle.order_employees=[{order_id:'legacy',employee_id:'dipendente'}];
  vi.spyOn(db,'rpc').mockResolvedValue({data:null,error:{code:'PGRST202',message:'function missing'}});
  expect(await assignedSiteIds(ctx,'2026-12-07')).toEqual(new Set(['legacy']));expect(db.scritture).toEqual([]);
 });
 it('un errore di un helper interno non viene confuso con un endpoint assente',async()=>{
  db.tabelle.order_employees=[{order_id:'legacy',employee_id:'dipendente'}];
  vi.spyOn(db,'rpc').mockResolvedValue({data:null,error:{code:'42883',message:'function private.programmazione_incarichi_personale(uuid,date) does not exist'}});
  await expect(sceltaCantiere(ctx,{},oggi)).rejects.toThrow('unavailable');
 });
 it('riconosce 42883 solo se manca precisamente l’endpoint delle assegnazioni continue',async()=>{
  db.tabelle.order_employees=[{order_id:'legacy',employee_id:'dipendente'}];
  vi.spyOn(db,'rpc').mockResolvedValue({data:null,error:{code:'42883',message:'function public.programmazione_cantieri_operatore(uuid,uuid,uuid,date) does not exist'}});
  expect(await assignedSiteIds(ctx,'2026-12-07')).toEqual(new Set(['legacy']));
 });
 it('una risposta non valida o un attore non identificato non amplia l’accesso',async()=>{
  db.rpcs.programmazione_cantieri_operatore=()=>null;await expect(assignedSiteIds(ctx,'2026-12-07')).rejects.toThrow('unavailable');
  ctx.user_id=null;ctx.employee_id=null;expect(await assignedSiteIds(ctx,'2026-12-07')).toEqual(new Set());
 });
});
