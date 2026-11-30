/// <reference types="node" />
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {beforeAll,beforeEach,afterAll,expect,it} from 'vitest';
const uuid=(n:number)=>`00000000-0000-4000-a000-${String(n).padStart(12,'0')}`;
const [company,user,order,supplier,warehouse,job]=[1,2,3,4,5,6].map(uuid);
let db:PGlite;
const migrazione=()=>readFileSync('supabase/migrations/20290713120000_ddt_totali_per_unita.sql','utf8');
const righeMiste=[{descrizione:'Tasselli',quantita:1000,unita_misura:'pz'},{descrizione:'Pannelli',quantita:12.5,unita_misura:'mq'},{descrizione:'Profilo',quantita:.75,unita_misura:'ml'},{descrizione:'Scatole',quantita:2,unita_misura:'conf'}];
const registra=(righe=righeMiste)=>db.query<{id:string}>('select ddt_documento_registra($1,$2::jsonb,false) as id',[job,JSON.stringify({numero_ddt:'MISTO-2P',data_ricezione:'2026-11-30',order_id:order,supplier_id:supplier,destinazione:'cantiere',righe})]);
beforeAll(async()=>{
 db=new PGlite();await db.waitReady;await db.exec(readFileSync('src/test/fixtures/ddt_documenti_base.sql','utf8'));
 await db.exec("create function public.get_my_company_id() returns uuid language sql stable as $$ select nullif(current_setting('test.company',true),'')::uuid $$");
 for(const f of ['20290214100000_ddt_documenti_persistenti.sql','20290214110000_ddt_consegne_materiali.sql','20290214120000_ddt_prezzi_da_fattura.sql','20290214130000_ddt_acquisizione_rifiniture.sql'])await db.exec(readFileSync(`supabase/migrations/${f}`,'utf8'));
 await db.exec(`alter table ddt_document_jobs add column if not exists destinazione text,add column if not exists warehouse_id uuid;
 alter table ddt_ricezione add column if not exists verified_at timestamptz,add column if not exists verified_by uuid;
 grant select,update on ddt_ricezione,ddt_righe to authenticated;
 grant select on purchase_orders,warehouse_movements,warehouse_stock,ddt_consegne to authenticated;
 create table user_action_log(id bigint generated always as identity primary key,company_id uuid,user_id uuid,azione text,tabella text,record_id text,etichetta text,campi_modificati text[],created_at timestamptz default now(),volte int default 1);
 `);
 const audit=readFileSync('supabase/migrations/20280928120000_registro_azioni_utenti_completo.sql','utf8');
 await db.exec(audit.slice(audit.indexOf('create or replace function public.registra_azione_utente()'),audit.indexOf('-- CRM:')));
 const verified=readFileSync('supabase/migrations/20260923000001_ddt_procedural_ux.sql','utf8');
 await db.exec(verified.slice(verified.indexOf('CREATE OR REPLACE FUNCTION public.ddt_auto_set_verified()')));
 await db.exec(`create trigger trg_registra_azione_utente after insert or update or delete on ddt_ricezione for each row execute function registra_azione_utente();
 create trigger trg_ddt_ricezione_muove_oda after insert or update of stato on ddt_ricezione for each row execute function trg_ddt_muove_oda();`);
 const recente=readFileSync('supabase/migrations/20290313210000_bolle_telefono_solo_foto_e_magazzino.sql','utf8');
 await db.exec(recente.slice(recente.indexOf('create or replace function public.ddt_documento_registra'),recente.indexOf('-- Read-only visibility')));
 await db.exec(migrazione());await db.exec(migrazione());
},60000);
beforeEach(async()=>{
 await db.exec(`reset role;truncate ddt_document_jobs,ddt_righe,ddt_ricezione,purchase_order_items,purchase_orders,order_items,orders,suppliers,warehouses,profiles,companies cascade;truncate storage.objects,user_action_log;
 select set_config('test.user','${user}',false),set_config('test.company','${company}',false),set_config('test.order','${order}',false),set_config('test.office','true',false),set_config('test.blocked','false',false),set_config('test.external','false',false),set_config('test.multicompany','false',false);
 insert into companies values('${company}');insert into profiles values('${user}');insert into orders values('${order}','${company}',null);
 insert into suppliers(id,company_id) values('${supplier}','${company}');insert into warehouses values('${warehouse}','${company}');
 insert into storage.objects(bucket_id,name) values('ddt-documenti','${company}/${user}/${job}/1.pdf');`);
 await db.query('select ddt_documento_accoda($1,$2,$3,$4::jsonb,$5,$6)',[job,company,order,JSON.stringify([{path:`${company}/${user}/${job}/1.pdf`,name:'Originale.pdf',mime:'application/pdf',size:100}]),'a'.repeat(64),'desktop']);
 await db.exec("update ddt_document_jobs set status='review';set role authenticated");
});
afterAll(async()=>{await db?.close();});
it('la RPC reale conserva tutte le quantità e non salva1015.25 come totale',async()=>{
 const id=(await registra()).rows[0].id;
 expect((await db.query('select quantita_ricevuta,stato from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'0',stato:'ricevuto'}]);
 const righe=(await db.query('select quantita,unita_misura from ddt_righe order by posizione')).rows;
 expect(righe).toEqual(righeMiste.map(r=>({quantita:String(r.quantita),unita_misura:r.unita_misura})));
 expect((await db.query<{q:string|null}>('select ddt_quantita_omogenea($1) as q',[id])).rows[0].q).toBeNull();
 expect((await db.query('select * from warehouse_movements')).rows).toHaveLength(0);
 expect((await db.query('select * from ddt_consegne')).rows).toHaveLength(0);
});
it('conserva il totale omogeneo e gli alias identici al database',async()=>{
 await registra([{descrizione:'A',quantita:12.5,unita_misura:'mq'},{descrizione:'B',quantita:2,unita_misura:'m²'}]);
 expect((await db.query('select quantita_ricevuta from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'14.5'}]);
});
it.each(['',null])('una UM %s non produce un totale numerico inventato',async unita=>{
 await registra([{descrizione:'A',quantita:3,unita_misura:unita}]);
 expect((await db.query('select quantita_ricevuta from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'0'}]);
});
it('i vecchi percorsi non possono reintrodurre il totale misto con un UPDATE',async()=>{
 const id=(await registra()).rows[0].id;await db.query('update ddt_ricezione set quantita_ricevuta=1015.25 where id=$1',[id]);
 expect((await db.query('select quantita_ricevuta from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'0'}]);
 expect((await db.query('select count(*)::int as n from ddt_righe')).rows).toEqual([{n:4}]);
});
it('non cambia la quantità manuale dei DDT legacy senza righe',async()=>{
 await db.exec(`reset role;insert into ddt_ricezione(company_id,numero_ddt,data_ricezione,quantita_ricevuta) values('${company}','LEGACY','2026-11-30',5);set role authenticated;`);
 await db.exec("update ddt_ricezione set quantita_ricevuta=8 where numero_ddt='LEGACY'");
 expect((await db.query('select quantita_ricevuta from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'8'}]);
});
it('una quantità corretta nelle righe prevale sul vecchio riepilogo',async()=>{
 const id=(await registra([{descrizione:'A',quantita:2,unita_misura:'pz'}])).rows[0].id;
 await db.query('update ddt_righe set quantita=7 where ddt_ricezione_id=$1',[id]);
 await db.query('update ddt_ricezione set quantita_ricevuta=99 where id=$1',[id]);
 expect((await db.query('select quantita_ricevuta from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'7'}]);
});
it('la registrazione resta idempotente e non crea doppi movimenti',async()=>{
 const a=(await registra()).rows[0].id,b=(await registra()).rows[0].id;expect(a).toBe(b);
 expect((await db.query('select count(*)::int as n from ddt_righe')).rows).toEqual([{n:4}]);
});
it('preserva i controlli di autorizzazione della RPC e non espone l’helper ad anon',async()=>{
 await db.exec("select set_config('test.blocked','true',false)");await expect(registra()).rejects.toThrow(/Non puoi registrare/);
 await db.exec('set role anon');await expect(db.query('select ddt_quantita_omogenea($1)',[job])).rejects.toThrow(/permission denied/);
});

it('una modifica alle righe miste invalida il CAS anche quando il totale resta0',async()=>{
 const id=(await registra()).rows[0].id;
 const prima=(await db.query<{updated_at:string}>('select updated_at::text from ddt_ricezione where id=$1',[id])).rows[0].updated_at;
 await db.query('update ddt_righe set quantita=1001 where ddt_ricezione_id=$1 and unita_misura=$2',[id,'pz']);
 const salvata=await db.query('update ddt_ricezione set stato=$1 where id=$2 and updated_at=$3::timestamptz returning id',['verificato',id,prima]);
 expect(salvata.rows).toHaveLength(0);
 expect((await db.query('select quantita_ricevuta,stato from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'0',stato:'ricevuto'}]);
});
it('touch metadata non registra azioni, non avanza OdA e non marca verificato',async()=>{
 const id=(await registra()).rows[0].id,po=uuid(20);
 await db.exec(`reset role;insert into purchase_orders(id,company_id,status) values('${po}','${company}','confermato');
 update ddt_ricezione set ricezione_esplicita=false,purchase_order_id='${po}' where id='${id}';truncate user_action_log;set role authenticated;`);
 await db.query('update ddt_righe set quantita=1002 where ddt_ricezione_id=$1 and unita_misura=$2',[id,'pz']);
 expect((await db.query('select stato,verified_at,verified_by from ddt_ricezione')).rows).toEqual([{stato:'ricevuto',verified_at:null,verified_by:null}]);
 expect((await db.query('select status from purchase_orders')).rows).toEqual([{status:'confermato'}]);
 await db.exec('reset role');expect((await db.query('select * from user_action_log')).rows).toHaveLength(0);
 expect((await db.query('select * from warehouse_movements')).rows).toHaveLength(0);
});
it('un child con azienda incoerente non può toccare la testata',async()=>{
 const id=(await registra()).rows[0].id;
 const prima=(await db.query<{v:string}>('select updated_at::text as v from ddt_ricezione')).rows[0].v;
 await db.exec('reset role');
 await expect(db.query('insert into ddt_righe(ddt_ricezione_id,company_id,descrizione,quantita,unita_misura) values($1,$2,$3,1,$4)',[id,uuid(99),'Estranea','pz'])).rejects.toThrow(/Testata DDT non aggiornabile/);
 expect((await db.query<{v:string}>('select updated_at::text as v from ddt_ricezione')).rows[0].v).toBe(prima);
});
it('chi può modificare le righe mantiene la revisione senza acquisire UPDATE business sulla testata',async()=>{
 const id=(await registra()).rows[0].id;
 await db.exec(`reset role;alter table ddt_ricezione enable row level security;
 create policy test_ddt_select on ddt_ricezione for select to authenticated using(company_id=public.get_my_company_id());
 create policy test_ddt_update on ddt_ricezione for update to authenticated using(false);set role authenticated;`);
 try{
  const prima=(await db.query<{v:string}>('select updated_at::text as v from ddt_ricezione')).rows[0].v;
  await db.query("update ddt_righe set quantita=1001 where ddt_ricezione_id=$1 and unita_misura='pz'",[id]);
  expect((await db.query("select quantita from ddt_righe where unita_misura='pz'")).rows).toEqual([{quantita:'1001'}]);
  expect((await db.query<{v:string}>('select updated_at::text as v from ddt_ricezione')).rows[0].v).not.toBe(prima);
  expect((await db.query("update ddt_ricezione set stato='verificato' where id=$1 returning id",[id])).rows).toHaveLength(0);
  expect((await db.query('select stato from ddt_ricezione')).rows).toEqual([{stato:'ricevuto'}]);
 }finally{await db.exec('reset role;drop policy test_ddt_select on ddt_ricezione;drop policy test_ddt_update on ddt_ricezione;alter table ddt_ricezione disable row level security;');}
});
it('la ricezione reale per articolo conserva le4 UM anche con totale legacy0 e aggiorna la revisione',async()=>{
 const id=(await registra()).rows[0].id;
 const prima=(await db.query<{v:string}>('select updated_at::text as v from ddt_ricezione')).rows[0].v;
 const righe=(await db.query<{id:string;quantita:string}>('select id,quantita from ddt_righe order by posizione')).rows;
 await db.query('select ddt_conferma_consegna($1,$2,$3::jsonb)',[uuid(30),id,JSON.stringify(righe.map(r=>({riga_id:r.id,quantita:Number(r.quantita),tipo:'ingresso',destinazione:'cantiere',order_id:order,crea_articolo:true})))]);
 expect((await db.query('select quantita,unita_misura from ddt_consegne order by quantita desc')).rows).toEqual([
  {quantita:'1000',unita_misura:'pz'},{quantita:'12.5',unita_misura:'mq'},{quantita:'2',unita_misura:'conf'},{quantita:'0.75',unita_misura:'ml'},
 ]);
 expect((await db.query('select quantita_ricevuta from ddt_ricezione')).rows).toEqual([{quantita_ricevuta:'0'}]);
 expect((await db.query<{v:string}>('select updated_at::text as v from ddt_ricezione')).rows[0].v).not.toBe(prima);
 expect((await db.query('select * from warehouse_movements')).rows).toHaveLength(0);
});
