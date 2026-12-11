import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Dominio Configurazione fornitori: i suoi «nega» fermano le scritture sui fornitori.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='a1000000-0000-4000-8000-000000000001',N='can_view_settings_suppliers';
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
 await db.exec(`CREATE TABLE public.suppliers(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,name text,is_active boolean DEFAULT true,iban text,
   creato_dalla_fattura_id uuid,updated_at timestamptz DEFAULT now());
  ALTER TABLE public.suppliers ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.suppliers TO authenticated;
  CREATE POLICY nativa ON public.suppliers FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());
  INSERT INTO public.suppliers(id,company_id,name) VALUES('${S}','${A}','Edil Rossi');
  -- Come l'import delle fatture: il fornitore nasce dentro il trigger di un'altra tabella.
  CREATE TABLE public.fatture_prova(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid);
  GRANT ALL ON public.fatture_prova TO authenticated;
  CREATE FUNCTION public.fornitore_da_fattura() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $f$
  BEGIN INSERT INTO public.suppliers(company_id,name,creato_dalla_fattura_id) VALUES(NEW.company_id,'Da fattura',NEW.id);RETURN NULL;END $f$;
  CREATE TRIGGER fornitore_da_fattura AFTER INSERT ON public.fatture_prova FOR EACH ROW EXECUTE FUNCTION public.fornitore_da_fattura();`);
 await db.exec(readFileSync('supabase/migrations/20290914130000_action_permissions_fornitori.sql','utf8'));
 await db.exec(readFileSync('supabase/migrations/20290914160000_action_permissions_configurazione_fornitori.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_fornitori_has_rules()')).toBe(false);
 expect(await passa("UPDATE public.suppliers SET iban='IT00' WHERE id=$1",[S])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({'2':'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('modificare negata: niente scritture sui fornitori, la lettura resta; l’import da fattura passa',run(async()=>{
 await save({'2':'deny'});
 expect(await val('SELECT public.authorization_fornitori_has_rules()')).toBe(true);
 await negato("INSERT INTO public.suppliers(company_id,name)VALUES($1,'Nuovo')",[A]);
 await negato("UPDATE public.suppliers SET iban='IT00' WHERE id=$1",[S]);
 await negato("UPDATE public.suppliers SET is_active=false WHERE id=$1",[S]);
 await negato("DELETE FROM public.suppliers WHERE id=$1",[S]);
 expect(await val('SELECT count(*)::int FROM public.suppliers')).toBe(1);
 expect(await passa("INSERT INTO public.fatture_prova(company_id)VALUES($1)",[A])).toBe(1);
}));
it('consultare negata: niente scritture, i fornitori restano leggibili per ordini e fatture',run(async()=>{
 await save({'1':'deny'});
 await negato("UPDATE public.suppliers SET name='x' WHERE id=$1",[S]);
 expect(await val('SELECT count(*)::int FROM public.suppliers')).toBe(1);
}));
it('un «consenti» non aggiunge e non toglie',run(async()=>{
 await save({'1':'allow','2':'allow'});
 expect(await passa("UPDATE public.suppliers SET iban='IT00' WHERE id=$1",[S])).toBe(1);
}));
it('azioni spente',run(async()=>{
 await db.exec('RESET ROLE');
 expect(await val(`SELECT count(*)::int FROM private.authorization_actions WHERE action_id LIKE '${N}.%' AND NOT binding_ready`)).toBe(2);
 expect(await val("SELECT has_function_privilege('authenticated','private.authorization_configurazione_fornitori_eligible(uuid,uuid,text)','EXECUTE')")).toBe(false);
}));
