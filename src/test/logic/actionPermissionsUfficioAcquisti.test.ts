import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Ufficio acquisti: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const N='can_manage_purchasing';
const RFQ='b1000000-0000-4000-8000-000000000001',RS='b1000000-0000-4000-8000-000000000002',QT='b1000000-0000-4000-8000-000000000003';
const BOZZA='b1000000-0000-4000-8000-000000000011',INV='b1000000-0000-4000-8000-000000000012';
const RB='b1000000-0000-4000-8000-000000000021',RI='b1000000-0000-4000-8000-000000000022';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${N}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[`${N}.${id}`,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290911${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tab=(t:string,cols:string)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols},updated_at timestamptz DEFAULT now());
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`;
 await db.exec(tab('supplier_rfqs','titolo text,status text DEFAULT \'bozza\',supplier_id_aggiudicato uuid,aggiudicata_at timestamptz,motivazione_scelta text,purchase_order_id uuid')
  +tab('supplier_rfq_items','rfq_id uuid,descrizione text')+tab('supplier_rfq_suppliers','rfq_id uuid,status text,totale_offerto numeric')
  +tab('supplier_rfq_quotes','rfq_supplier_id uuid,prezzo_unitario numeric')
  +tab('purchase_orders','status text DEFAULT \'bozza\',notes text,sent_at timestamptz,confirmed_at timestamptz,actual_delivery_date date,total numeric')
  +tab('purchase_order_items','purchase_order_id uuid,description text,quantity numeric,quantity_received numeric,received_date date')
  +`INSERT INTO public.supplier_rfqs(id,company_id,titolo,status) VALUES('${RFQ}','${A}','Cemento','inviata');
  INSERT INTO public.supplier_rfq_suppliers(id,company_id,rfq_id,status) VALUES('${RS}','${A}','${RFQ}','risposta');
  INSERT INTO public.supplier_rfq_quotes(id,company_id,rfq_supplier_id,prezzo_unitario) VALUES('${QT}','${A}','${RS}',4);
  INSERT INTO public.purchase_orders(id,company_id,status) VALUES('${BOZZA}','${A}','bozza'),('${INV}','${A}','inviato');
  INSERT INTO public.purchase_order_items(id,company_id,purchase_order_id,description,quantity) VALUES('${RB}','${A}','${BOZZA}','Sacchi',10),('${RI}','${A}','${INV}','Sacchi',10);
  -- Una ricezione da bolla aggiorna le quantità dentro il proprio trigger.
  CREATE TABLE public.ddt_prova(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),riga uuid);GRANT ALL ON public.ddt_prova TO authenticated;
  CREATE FUNCTION public.ricevi_da_ddt() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
  BEGIN UPDATE public.purchase_order_items SET quantity_received=10 WHERE id=NEW.riga;UPDATE public.purchase_orders SET status='ricevuto';RETURN NULL;END $f$;
  CREATE TRIGGER ricevi_da_ddt AFTER INSERT ON public.ddt_prova FOR EACH ROW EXECUTE FUNCTION public.ricevi_da_ddt();`);
 await db.exec(readFileSync('supabase/migrations/20290914150000_action_permissions_ufficio_acquisti.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_acquisti_has_rules()')).toBe(false);
 expect(await passa("INSERT INTO public.purchase_orders(company_id)VALUES($1)",[A])).toBe(1);
 expect(await passa("UPDATE public.purchase_orders SET status='confermato',confirmed_at=now() WHERE id=$1",[INV])).toBe(1);
 expect(await passa("UPDATE public.supplier_rfqs SET status='aggiudicata',motivazione_scelta='prezzo' WHERE id=$1",[RFQ])).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.supplier_rfq_quotes')).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'5':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('richiedere offerte negato: richieste, righe, fornitori e offerte fermi; aggiudicare no',run(async()=>{
 await save({'2':'deny'});
 await negato("INSERT INTO public.supplier_rfqs(company_id,titolo)VALUES($1,'Nuova')",[A]);
 await negato("UPDATE public.supplier_rfqs SET titolo='Altro' WHERE id=$1",[RFQ]);
 await negato("UPDATE public.supplier_rfqs SET status='annullata' WHERE id=$1",[RFQ]);
 await negato("INSERT INTO public.supplier_rfq_items(company_id,rfq_id,descrizione)VALUES($1,$2,'x')",[A,RFQ]);
 await negato("UPDATE public.supplier_rfq_quotes SET prezzo_unitario=3 WHERE id=$1",[QT]);
 expect(await passa("UPDATE public.supplier_rfqs SET status='aggiudicata',motivazione_scelta='prezzo' WHERE id=$1",[RFQ])).toBe(1);
}));
it('confrontare negato: le offerte spariscono, il resto si vede',run(async()=>{
 await save({'3':'deny'});
 expect(await val('SELECT count(*)::int FROM public.supplier_rfq_quotes')).toBe(0);
 expect(await val('SELECT count(*)::int FROM public.supplier_rfqs')).toBe(1);
}));
it('scegliere fornitore negato: niente aggiudicazione',run(async()=>{
 await save({'4':'deny'});
 await negato("UPDATE public.supplier_rfqs SET status='aggiudicata' WHERE id=$1",[RFQ]);
 await negato("UPDATE public.supplier_rfqs SET motivazione_scelta='prezzo' WHERE id=$1",[RFQ]);
 expect(await passa("UPDATE public.supplier_rfqs SET titolo='Altro' WHERE id=$1",[RFQ])).toBe(1);
}));
it('creare ordine negato: nuovo ordine e bozza fermi; ordine inviato modificabile',run(async()=>{
 await save({'5':'deny'});
 await negato("INSERT INTO public.purchase_orders(company_id)VALUES($1)",[A]);
 await negato("UPDATE public.purchase_orders SET notes='x' WHERE id=$1",[BOZZA]);
 await negato("INSERT INTO public.purchase_order_items(company_id,purchase_order_id,description)VALUES($1,$2,'x')",[A,BOZZA]);
 await negato("UPDATE public.supplier_rfqs SET purchase_order_id=$2 WHERE id=$1",[RFQ,BOZZA]);
 expect(await passa("UPDATE public.purchase_orders SET notes='x' WHERE id=$1",[INV])).toBe(1);
 expect(await passa("UPDATE public.purchase_order_items SET quantity=12 WHERE id=$1",[RI])).toBe(1);
}));
it('modificare ordine negato: ordine uscito dalla bozza fermo, annullo e cancellazione fermi; la bozza no',run(async()=>{
 await save({'6':'deny'});
 await negato("UPDATE public.purchase_orders SET notes='x' WHERE id=$1",[INV]);
 await negato("UPDATE public.purchase_orders SET status='annullato' WHERE id=$1",[INV]);
 await negato("DELETE FROM public.purchase_orders WHERE id=$1",[BOZZA]);
 await negato("UPDATE public.purchase_order_items SET quantity=12 WHERE id=$1",[RI]);
 await negato("UPDATE public.purchase_order_items SET purchase_order_id=$2 WHERE id=$1",[RB,INV]);
 expect(await passa("UPDATE public.purchase_orders SET notes='x' WHERE id=$1",[BOZZA])).toBe(1);
 expect(await passa("UPDATE public.purchase_order_items SET quantity=12 WHERE id=$1",[RB])).toBe(1);
}));
it('confermare negato: invio e conferma fermi',run(async()=>{
 await save({'7':'deny'});
 await negato("UPDATE public.purchase_orders SET status='inviato' WHERE id=$1",[BOZZA]);
 await negato("UPDATE public.purchase_orders SET status='confermato' WHERE id=$1",[INV]);
 await negato("UPDATE public.purchase_orders SET confirmed_at=now() WHERE id=$1",[INV]);
 expect(await passa("UPDATE public.purchase_orders SET status='ricevuto',actual_delivery_date=current_date WHERE id=$1",[INV])).toBe(1);
}));
it('registrare ricezione negato: stato, data e quantità ricevute fermi; la bolla passa',run(async()=>{
 await save({'8':'deny'});
 await negato("UPDATE public.purchase_orders SET status='ricevuto' WHERE id=$1",[INV]);
 await negato("UPDATE public.purchase_orders SET actual_delivery_date=current_date WHERE id=$1",[INV]);
 await negato("UPDATE public.purchase_order_items SET quantity_received=10 WHERE id=$1",[RI]);
 expect(await passa("INSERT INTO public.ddt_prova(riga)VALUES($1)",[RI])).toBe(1);
 expect(await val("SELECT quantity_received::int FROM public.purchase_order_items WHERE id=$1",[RI])).toBe(10);
}));
it('consultare negato: niente acquisti e nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({'1':'deny'});
 for(const t of['supplier_rfqs','supplier_rfq_suppliers','supplier_rfq_quotes','purchase_orders','purchase_order_items'])
  expect(await val(`SELECT count(*)::int FROM public.${t}`)).toBe(0);
 await negato("INSERT INTO public.purchase_orders(company_id)VALUES($1)",[A]);
 await actor(AUTH_ADMIN);expect(await val('SELECT count(*)::int FROM public.purchase_orders')).toBe(2);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({'5':'allow','7':'allow'});
 expect(await passa("UPDATE public.purchase_orders SET status='inviato' WHERE id=$1",[BOZZA])).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.purchase_orders')).toBe(2);
}));
it('funzioni chiuse ad anon; azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 for(const f of['public.authorization_acquisti_read_allowed(uuid,int)','public.authorization_acquisti_has_rules()'])
  expect(await val("SELECT has_function_privilege('anon',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','private.authorization_acquisti_policy(uuid,uuid)','EXECUTE')")).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(8);
}));
