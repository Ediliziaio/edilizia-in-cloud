import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Condizioni contrattuali: contano solo i «nega».
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_condizioni',P='can_riscrivere_condizioni';
const M='e3000000-0000-4000-8000-000000000001',M2='e3000000-0000-4000-8000-000000000002',C='e3000000-0000-4000-8000-000000000003';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%' OR action_id LIKE '${P}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[])=>{const r=await q(sql,args);return r.affectedRows??r.rows.length;};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tab=(t:string,cols:string)=>`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols});
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT ALL ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`;
 await db.exec(tab('condizioni_clausole',"titolo text,testo text,attiva boolean DEFAULT true,updated_at timestamptz")
  +tab('condizioni_modelli',"nome text,attivo boolean DEFAULT true,predefinito boolean DEFAULT false,versione int DEFAULT 1,updated_at timestamptz")
  +`CREATE TABLE public.condizioni_modelli_versioni(modello_id uuid,versione int,nome text);
  ALTER TABLE public.condizioni_modelli_versioni ENABLE ROW LEVEL SECURITY;GRANT SELECT ON public.condizioni_modelli_versioni TO authenticated;
  CREATE POLICY nativa ON public.condizioni_modelli_versioni FOR SELECT TO authenticated USING(true);
  -- Il trigger vero fotografa ogni versione: qui basta che scriva dentro il trigger.
  CREATE FUNCTION public.fotografia() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $f$BEGIN
   INSERT INTO public.condizioni_modelli_versioni VALUES(NEW.id,NEW.versione,NEW.nome);RETURN NULL;END$f$;
  CREATE TRIGGER condizioni_modello_fotografia AFTER INSERT OR UPDATE ON public.condizioni_modelli FOR EACH ROW EXECUTE FUNCTION public.fotografia();
  INSERT INTO public.condizioni_modelli(id,company_id,nome,predefinito) VALUES('${M}','${A}','Base',true),('${M2}','${A}','Altro',false);
  INSERT INTO public.condizioni_clausole(id,company_id,titolo,testo) VALUES('${C}','${A}','Pagamenti','30 gg');`);
 await db.exec(readFileSync('supabase/migrations/20290904210000_action_permissions_condizioni.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{
 await actor();expect(await val('SELECT public.authorization_condizioni_has_rules()')).toBe(false);
 expect(await passa("UPDATE public.condizioni_clausole SET testo='60 gg'")).toBe(1);
 expect(await passa("UPDATE public.condizioni_modelli SET nome='x' WHERE id=$1",[M])).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('creare negato: niente clausole né modelli nuovi, il resto sì',run(async()=>{
 await save({[`${S}.2`]:'deny'});
 await negato("INSERT INTO public.condizioni_clausole(company_id,titolo,testo)VALUES($1,'a','b')",[A]);
 await negato("INSERT INTO public.condizioni_modelli(company_id,nome)VALUES($1,'Nuovo')",[A]);
 expect(await passa("UPDATE public.condizioni_clausole SET testo='60 gg'")).toBe(1);
 expect(await passa("UPDATE public.condizioni_modelli SET nome='y' WHERE id=$1",[M])).toBe(1);
}));
it('modificare negato: testo e nome fermi; creare e archiviare no',run(async()=>{
 await save({[`${S}.3`]:'deny'});
 await negato("UPDATE public.condizioni_clausole SET testo='60 gg'");
 await negato("UPDATE public.condizioni_modelli SET nome='y' WHERE id=$1",[M]);
 expect(await passa("INSERT INTO public.condizioni_modelli(company_id,nome)VALUES($1,'Nuovo')",[A])).toBe(1);
 // Salvare un modello nuovo come predefinito spegne gli altri: basta «creare».
 expect(await passa("UPDATE public.condizioni_modelli SET predefinito=false WHERE id=$1",[M])).toBe(1);
 expect(await passa("UPDATE public.condizioni_clausole SET attiva=false")).toBe(1);
}));
it('archiviare negato: attiva/attivo e cancellazione fermi',run(async()=>{
 await save({[`${S}.4`]:'deny'});
 await negato("UPDATE public.condizioni_clausole SET attiva=false");
 await negato("UPDATE public.condizioni_modelli SET attivo=false,predefinito=false WHERE id=$1",[M]);
 await negato("DELETE FROM public.condizioni_clausole");
 await negato("DELETE FROM public.condizioni_modelli WHERE id=$1",[M2]);
 expect(await passa("UPDATE public.condizioni_clausole SET testo='60 gg'")).toBe(1);
}));
it('archiviare consentito spegne anche il predefinito senza chiedere «modificare»',run(async()=>{
 await save({[`${S}.3`]:'deny'});
 expect(await passa("UPDATE public.condizioni_modelli SET attivo=false,predefinito=false WHERE id=$1",[M])).toBe(1);
 await negato("UPDATE public.condizioni_modelli SET attivo=true,nome='z' WHERE id=$1",[M]);
}));
it('creare e modificare negati: il predefinito non si sposta',run(async()=>{
 await save({[`${S}.2`]:'deny',[`${S}.3`]:'deny'});
 await negato("UPDATE public.condizioni_modelli SET predefinito=false WHERE id=$1",[M]);
}));
it('consultare negata: niente righe, versioni comprese, e nessuna scrittura',run(async()=>{
 await save({[`${S}.1`]:'deny'});
 expect((await q('SELECT 1 FROM public.condizioni_clausole')).rows.length).toBe(0);
 expect((await q('SELECT 1 FROM public.condizioni_modelli')).rows.length).toBe(0);
 expect((await q('SELECT 1 FROM public.condizioni_modelli_versioni')).rows.length).toBe(0);
 await negato("INSERT INTO public.condizioni_clausole(company_id,titolo,testo)VALUES($1,'a','b')",[A]);
}));
it('la fotografia del modello la scrive il trigger, anche con modificare negato altrove',run(async()=>{
 await save({[`${S}.4`]:'deny'});
 expect(await passa("INSERT INTO public.condizioni_modelli(company_id,nome)VALUES($1,'Con foto')",[A])).toBe(1);
 expect(Number(await val("SELECT count(*) FROM public.condizioni_modelli_versioni WHERE nome='Con foto'"))).toBe(1);
}));
it('riscrivere le condizioni del documento si può negare',run(async()=>{
 await save({[`${P}.1`]:'deny'});
 await db.exec('RESET ROLE');
 expect(await val("SELECT action_permissions->'actions'->'can_riscrivere_condizioni.1'->>'decision' FROM staff_permissions WHERE user_id=$1",[U])).toBe('deny');
}));
