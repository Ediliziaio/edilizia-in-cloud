import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Portale formativo: creare, modificare, pubblicare, assegnare, gestire.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_manage_portal',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string,args:unknown[]=[A])=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,args)).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string,args:unknown[]=[A])=>{await q(sql,args);};
const corso=(id:string,extra:Record<string,unknown>={})=>JSON.stringify({id,title:'Sicurezza',status:'bozza',modules:[{id:'m1',title:'Uno'}],...extra});
const salva="SELECT public.upsert_portal_course($1,$2::jsonb)";
const OP:Record<string,[string,unknown[]?]>={
 crea:[salva,[A,corso('nuovo')]],
 modifica:[salva,[A,corso('c1',{title:'Altro titolo'})]],
 pubblica:["UPDATE public.portal_courses SET status='pubblicato' WHERE company_id=$1 AND id='c1'"],
 assegna:["INSERT INTO public.portal_course_enrollments(company_id,course_id,user_id) VALUES($1,'c1',gen_random_uuid())"],
 elimina:["DELETE FROM public.portal_courses WHERE company_id=$1 AND id='c1'"],
};
const tutte=Object.keys(OP);
const attese=async(negate:string[])=>{for(const op of tutte){const[sql,args]=OP[op];if(negate.includes(op))await negato(sql,args);else await passa(sql,args);}};
const semina=async()=>{await db.exec('RESET ROLE');
 await q("INSERT INTO public.portal_courses(company_id,id,title,status) VALUES($1,'c1','Sicurezza','bozza')",[A]);
 await q("INSERT INTO public.portal_course_modules(company_id,course_id,id,title) VALUES($1,'c1','m1','Uno')",[A]);
 await q("INSERT INTO public.portal_course_enrollments(company_id,course_id,user_id) VALUES($1,'c1',$2)",[A,U]);
 await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 await db.exec(`
  CREATE TABLE public.portal_courses(id text,company_id uuid,title text,description text DEFAULT '',status text DEFAULT 'bozza',published_at timestamptz,enrolled_count int DEFAULT 0,completion_percent int DEFAULT 0,updated_at timestamptz,UNIQUE(company_id,id));
  CREATE TABLE public.portal_course_modules(id text,company_id uuid,course_id text,title text);
  CREATE TABLE public.portal_course_assets(id text,company_id uuid,course_id text,title text);
  CREATE TABLE public.portal_course_enrollments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,course_id text,user_id uuid,completed_at timestamptz,due_at timestamptz,assigned_by uuid,status text DEFAULT 'assegnato',progress_percent int DEFAULT 0,UNIQUE(company_id,course_id,user_id));
  DO $d$ DECLARE t text;BEGIN FOREACH t IN ARRAY ARRAY['portal_courses','portal_course_modules','portal_course_assets','portal_course_enrollments'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO authenticated;CREATE POLICY nativa ON public.%I FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id())',t,t,t);
  END LOOP;END $d$;
  CREATE FUNCTION public.upsert_portal_course(p_company_id uuid,p_course jsonb) RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path=public AS $f$
  DECLARE v_id text:=p_course->>'id';v_status text:=coalesce(p_course->>'status','bozza');BEGIN
   INSERT INTO public.portal_courses(id,company_id,title,status,published_at) VALUES(v_id,p_company_id,p_course->>'title',v_status,CASE WHEN v_status='pubblicato' THEN now() END)
   ON CONFLICT(company_id,id) DO UPDATE SET title=EXCLUDED.title,status=EXCLUDED.status,
    published_at=CASE WHEN EXCLUDED.status='pubblicato' THEN coalesce(public.portal_courses.published_at,now()) END;
   DELETE FROM public.portal_course_modules WHERE company_id=p_company_id AND course_id=v_id;
   INSERT INTO public.portal_course_modules(id,company_id,course_id,title)
    SELECT m->>'id',p_company_id,v_id,m->>'title' FROM jsonb_array_elements(coalesce(p_course->'modules','[]'))m;
  END $f$;
  GRANT EXECUTE ON FUNCTION public.upsert_portal_course(uuid,jsonb) TO authenticated;`);
 await db.exec(readFileSync('supabase/migrations/20290904290000_action_permissions_portale.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite decide il nativo',run(async()=>{await semina();await attese([]);}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.1`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('creare negata: un corso nuovo no, risalvare quello che c’è sì',run(async()=>{await semina();await save({[`${S}.1`]:'deny'});await attese(['crea']);}));
it('modificare negata: niente titolo né moduli, la pubblicazione diretta resta',run(async()=>{await semina();await save({[`${S}.2`]:'deny'});
 await attese(['crea','modifica']);
}));
it('pubblicare negata: lo stato «pubblicato» non si tocca, il resto sì',run(async()=>{await semina();await save({[`${S}.3`]:'deny'});
 await attese(['pubblica']);
 await negato(salva,[A,corso('altro',{status:'pubblicato'})]);
 await passa("UPDATE public.portal_courses SET status='revisione' WHERE company_id=$1 AND id='c1'");
}));
it('assegnare negata: niente iscrizioni né scadenze, l’avanzamento sì',run(async()=>{await semina();await save({[`${S}.4`]:'deny'});
 await attese(['assegna']);
 await negato("UPDATE public.portal_course_enrollments SET due_at=now() WHERE company_id=$1");
 await passa("UPDATE public.portal_course_enrollments SET progress_percent=50,status='in_corso' WHERE company_id=$1");
 // l'upsert dell'avanzamento e il corso cominciato da sé
 await passa("INSERT INTO public.portal_course_enrollments(company_id,course_id,user_id,progress_percent) VALUES($1,'c1',$2,80) ON CONFLICT(company_id,course_id,user_id) DO UPDATE SET progress_percent=EXCLUDED.progress_percent",[A,U]);
 await passa("INSERT INTO public.portal_course_enrollments(company_id,course_id,user_id) VALUES($1,'altro',$2)",[A,U]);
}));
it('gestire negata: il corso non si cancella',run(async()=>{await semina();await save({[`${S}.5`]:'deny'});await attese(['elimina']);}));
it('i contatori non sono una modifica',run(async()=>{await semina();await save({[`${S}.2`]:'deny'});
 await passa('UPDATE public.portal_courses SET enrolled_count=3,completion_percent=10 WHERE company_id=$1');
}));
it('l’amministratore e il database passano',run(async()=>{await semina();await save({[`${S}.2`]:'deny',[`${S}.5`]:'deny'});
 await actor(AUTH_ADMIN);await passa(...OP.modifica as [string,unknown[]]);
 await db.exec('RESET ROLE');await passa(OP.elimina[0]);
}));
