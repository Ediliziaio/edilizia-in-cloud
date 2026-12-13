/** Client intent replay, not an imitation of the database transaction.
 * Actual cloning/permissions/rollback/concurrency run in test-preventivi-progressivi-native.mjs. */
import{beforeEach,describe,expect,it,vi}from'vitest';
const m=vi.hoisted(()=>({actor:'u1',session:true,fail:false,rpc:vi.fn(),from:vi.fn(),auth:vi.fn()}));
vi.mock('@/integrations/supabase/client',()=>({supabase:{from:m.from,rpc:m.rpc,auth:{getUser:m.auth}}}));
import{costruisciCopiaQuote,costruisciPayloadRighe,duplicaPreventivo}from'@/lib/quotes/duplicaPreventivo';
import{copiaPreventivoAtomica}from'@/lib/quotes/copiaPreventivoAtomica';
beforeEach(()=>{
 localStorage.clear();m.actor='u1';m.session=true;m.fail=false;m.from.mockReset();m.rpc.mockReset();m.auth.mockReset();
 m.auth.mockImplementation(async()=>({data:{user:m.session?{id:m.actor}:null},error:null}));
 m.rpc.mockImplementation(async(_name,args)=>{if(m.fail)throw new Error('Risposta persa');return{data:{id:`copy:${args.p_request_id}`,numero:'OFF-NEW',righe:1,nonAllegate:[],riusata:false},error:null};});
});
const quote={id:'q',company_id:'c',title:'Synthetic',status:'accettata',quote_number:'OLD',signature_token:'signed',signed_at:'2026-01-01',signed_by_name:'Synthetic',signed_by_ip:'127.0.0.1',sconto_autorizzato_pct:10,custom_field_values:{prova_firma:{signed:true},safe:{notes:['original']}},modello_snapshot:{sezioni:['intro']}};
describe('payload puri indipendenti',()=>{
 it.each(['inviata','accettata','scaduta','archiviata'])('riutilizza %s in bozza senza firma o approvazione',status=>{
  const original=structuredClone({...quote,status});const copy=costruisciCopiaQuote(original,{comeRevisione:false});
  expect(copy.status).toBe('bozza');for(const key of['id','quote_number','signature_token','signed_at','signed_by_name','signed_by_ip','sconto_autorizzato_pct'])expect(copy).not.toHaveProperty(key);
  expect(copy.custom_field_values).toEqual({safe:{notes:['original']}});expect(original.status).toBe(status);
 });
 it('JSON della copia non condivide riferimenti con originale o modello',()=>{
  const original=structuredClone(quote);const copy=costruisciCopiaQuote(original,{comeRevisione:false})as typeof quote;
  copy.custom_field_values.safe.notes.push('copy');copy.modello_snapshot.sezioni.push('chapter');
  expect(original.custom_field_values.safe.notes).toEqual(['original']);expect(original.modello_snapshot.sezioni).toEqual(['intro']);
 });
 it('le selezioni tecniche delle righe sono indipendenti',()=>{
  const original={id:'row',name:'Synthetic',item_type:'product',axis_selections:{technical:{label:'original'}}};
  const[copy]=costruisciPayloadRighe([original]);(copy.axis_selections as {technical:{label:string}}).technical.label='copy';
  expect(original.axis_selections.technical.label).toBe('original');
 });
});
describe('RPC atomica e intenzione conservata',()=>{
 it('solo una RPC, nessun INSERT/numero/compensazione nel client',async()=>{
  const opts=Object.freeze({comeRevisione:true,conAnalisiCosti:true,numeroRevisione:9});
  const result=await duplicaPreventivo('q','c',opts);
  expect(result.id).toMatch(/^copy:/);expect(m.auth).toHaveBeenCalledTimes(1);expect(m.from).not.toHaveBeenCalled();
  expect(m.rpc).toHaveBeenCalledWith('duplica_preventivo_atomic',expect.objectContaining({p_company_id:'c',p_source_id:'q',p_tipo:'classico',p_opzioni:{comeRevisione:true,conAnalisiCosti:true,mantieniCliente:true,conAllegati:true}}));
  expect(opts.numeroRevisione).toBe(9); // server allocates the real revision, not this stale client hint
 });
 it('due invii sovrapposti condividono la stessa operazione',async()=>{
  await Promise.all([duplicaPreventivo('q','c',{comeRevisione:false}),duplicaPreventivo('q','c',{comeRevisione:false,conAnalisiCosti:false})]);
  expect(m.rpc).toHaveBeenCalledTimes(1);expect(m.auth).toHaveBeenCalledTimes(2);
 });
 it('nuovo click dopo successo crea una nuova intenzione',async()=>{
  await duplicaPreventivo('q','c',{comeRevisione:false});await duplicaPreventivo('q','c',{comeRevisione:false});
  expect(m.rpc.mock.calls[0][1].p_request_id).not.toBe(m.rpc.mock.calls[1][1].p_request_id);
 });
 it('risposta persa conserva nonce per retry, senza fallback e senza duplicare la testata',async()=>{
  m.fail=true;await expect(duplicaPreventivo('lost','c',{comeRevisione:false})).rejects.toThrow('Risposta persa');
  const nonce=m.rpc.mock.calls[0][1].p_request_id;m.fail=false;
  await duplicaPreventivo('lost','c',{comeRevisione:false});expect(m.rpc.mock.calls[1][1].p_request_id).toBe(nonce);expect(m.from).not.toHaveBeenCalled();
 });
 it('il nonce incerto sopravvive al caricamento di un nuovo modulo client',async()=>{
  m.fail=true;await expect(duplicaPreventivo('reload','c',{comeRevisione:false})).rejects.toThrow();const nonce=m.rpc.mock.calls[0][1].p_request_id;
  vi.resetModules();m.fail=false;const fresh=await import('@/lib/quotes/copiaPreventivoAtomica');
  await fresh.copiaPreventivoAtomica({companyId:'c',tipo:'classico',sourceId:'reload'});
  expect(m.rpc.mock.calls[1][1].p_request_id).toBe(nonce);
 });
 it('nonce esplicito permette replay della stessa operazione su altro client/dispositivo',async()=>{
  const requestId='a1000000-0000-4000-a000-000000000008';await duplicaPreventivo('q','c',{comeRevisione:false,requestId});
  expect(m.rpc.mock.calls[0][1].p_request_id).toBe(requestId);
 });
 it('azienda, utente e opzioni separano le operazioni',async()=>{
  const a=duplicaPreventivo('q','c',{comeRevisione:false});m.actor='u2';const b=duplicaPreventivo('q','c',{comeRevisione:false});
  await Promise.all([a,b,duplicaPreventivo('q','other',{comeRevisione:false}),duplicaPreventivo('q','c',{comeRevisione:true})]);
  expect(m.rpc).toHaveBeenCalledTimes(4);expect(new Set(m.rpc.mock.calls.map(c=>c[1].p_request_id)).size).toBe(4);
 });
 it('permessi negati dal server non attivano una strada alternativa',async()=>{
  m.rpc.mockResolvedValue({data:null,error:{code:'42501',message:'Negato'}});await expect(duplicaPreventivo('denied','c',{comeRevisione:false})).rejects.toThrow('Negato');expect(m.from).not.toHaveBeenCalled();
 });
 it('sessione assente ferma la richiesta',async()=>{m.session=false;await expect(duplicaPreventivo('q','c',{comeRevisione:false})).rejects.toThrow('Sessione');expect(m.rpc).not.toHaveBeenCalled();});
 it('backend senza nuova funzione dà errore, mai copia non atomica',async()=>{m.rpc.mockResolvedValue({data:null,error:{code:'PGRST202',message:'RPC missing'}});await expect(copiaPreventivoAtomica({companyId:'c',tipo:'bagni',sourceId:'q'})).rejects.toThrow('RPC missing');expect(m.from).not.toHaveBeenCalled();});
});
