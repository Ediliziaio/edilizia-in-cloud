import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Articoli di magazzino: contano solo i «nega», le giacenze seguono i movimenti.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='a1000000-0000-4000-8000-000000000002',N='can_manage_warehouse_items';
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
 await db.exec(`CREATE TABLE public.warehouse_stock(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,product_name text,sku text,
   quantity numeric DEFAULT 0,quantity_available numeric DEFAULT 0,unit_cost numeric,updated_at timestamptz DEFAULT now());
  ALTER TABLE public.warehouse_stock ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.warehouse_stock TO authenticated;
  CREATE POLICY nativa ON public.warehouse_stock FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());
  INSERT INTO public.warehouse_stock(id,company_id,product_name,sku) VALUES('${S}','${A}','Cemento 25kg','CEM25');
  -- Come il Magazzino: il comando attivo (trasferimento, rettifica) sta in una variabile della transazione.
  CREATE FUNCTION private.authorization_magazzino_comando_attivo() RETURNS text LANGUAGE sql STABLE SET search_path=''
   AS $f$ SELECT nullif(current_setting('prova.comando',true),'') $f$;
  -- Un movimento registrato aggiorna la giacenza dentro il proprio trigger.
  CREATE TABLE public.movimenti_prova(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,nome text);
  GRANT ALL ON public.movimenti_prova TO authenticated;
  CREATE FUNCTION public.articolo_da_movimento() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
  BEGIN INSERT INTO public.warehouse_stock(company_id,product_name) VALUES(NEW.company_id,NEW.nome);RETURN NULL;END $f$;
  CREATE TRIGGER articolo_da_movimento AFTER INSERT ON public.movimenti_prova FOR EACH ROW EXECUTE FUNCTION public.articolo_da_movimento();`);
 await db.exec(readFileSync('supabase/migrations/20290914140000_action_permissions_articoli_magazzino.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_articoli_has_rules()')).toBe(false);
 expect(await passa("INSERT INTO public.warehouse_stock(company_id,product_name)VALUES($1,'Sabbia')",[A])).toBe(1);
 expect(await passa("UPDATE public.warehouse_stock SET sku='CEM-25' WHERE id=$1",[S])).toBe(1);
 expect(await passa("DELETE FROM public.warehouse_stock WHERE product_name='Sabbia'")).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.warehouse_stock')).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('creare e modificare negato: scheda ferma, giacenze e movimenti liberi',run(async()=>{
 await save({'2':'deny'});
 await negato("INSERT INTO public.warehouse_stock(company_id,product_name)VALUES($1,'Sabbia')",[A]);
 await negato("UPDATE public.warehouse_stock SET sku='CEM-25' WHERE id=$1",[S]);
 await negato("UPDATE public.warehouse_stock SET sku='CEM-25',quantity=4 WHERE id=$1",[S]);
 expect(await passa("UPDATE public.warehouse_stock SET quantity=10,quantity_available=10,unit_cost=3.5 WHERE id=$1",[S])).toBe(1);
 expect(await passa("INSERT INTO public.movimenti_prova(company_id,nome)VALUES($1,'Da movimento')",[A])).toBe(1);
 expect(await passa("DELETE FROM public.warehouse_stock WHERE product_name='Da movimento'")).toBe(1);
}));
it('dentro un comando del Magazzino decide il comando',run(async()=>{
 await save({'2':'deny','3':'deny'});
 await q("SELECT set_config('prova.comando','can_view_warehouse.4',true)");
 expect(await passa("INSERT INTO public.warehouse_stock(company_id,product_name)VALUES($1,'Arrivato')",[A])).toBe(1);
}));
it('eliminare negato: cancellazione ferma, modifica libera',run(async()=>{
 await save({'3':'deny'});
 await negato("DELETE FROM public.warehouse_stock WHERE id=$1",[S]);
 expect(await passa("UPDATE public.warehouse_stock SET sku='CEM-25' WHERE id=$1",[S])).toBe(1);
}));
it('consultare negato: niente articoli e nessuna scrittura; l’amministratore vede',run(async()=>{
 await save({'1':'deny'});
 expect(await val('SELECT count(*)::int FROM public.warehouse_stock')).toBe(0);
 await negato("INSERT INTO public.warehouse_stock(company_id,product_name)VALUES($1,'Sabbia')",[A]);
 await actor(AUTH_ADMIN);expect(await val('SELECT count(*)::int FROM public.warehouse_stock')).toBe(1);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({'2':'allow','3':'allow'});
 expect(await passa("UPDATE public.warehouse_stock SET sku='CEM-25' WHERE id=$1",[S])).toBe(1);
 expect(await val('SELECT count(*)::int FROM public.warehouse_stock')).toBe(1);
}));
it('funzioni chiuse ad anon; azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 for(const f of['public.authorization_articoli_read_allowed(uuid)','public.authorization_articoli_has_rules()'])
  expect(await val("SELECT has_function_privilege('anon',$1,'EXECUTE')",[f])).toBe(false);
 expect(await val("SELECT has_function_privilege('authenticated','private.authorization_articoli_policy(uuid,uuid)','EXECUTE')")).toBe(false);
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(3);
}));
