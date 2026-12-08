import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Render AI: generare dalle edge function, gestire i risultati dal browser.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_render_ai',P=S;
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negate=async(utente=U)=>{await db.exec('RESET ROLE');const r:boolean[]=[];for(const n of[1,2,3])r.push(await val('SELECT public.authorization_render_ai_negata($1,$2,$3)',[utente,A,n]) as boolean);return r;};
const TAB=['render_sessions','render_bagno_sessions','render_facciata_sessions','render_pavimento_sessions','render_pergole_sessions','render_persiane_sessions','render_piscine_sessions','render_stanza_sessions','render_technical_sessions','render_tetto_sessions','render_gallery'];
const nuova="INSERT INTO public.render_sessions(company_id) VALUES($1) RETURNING id";
const cambia="UPDATE public.render_gallery SET titolo='x' WHERE company_id=$1";
const togli='DELETE FROM public.render_gallery WHERE company_id=$1';
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{const r=await q(sql,[A]);return r.affectedRows??r.rows.length;};
const semina=async()=>{await db.exec('RESET ROLE');await q('INSERT INTO public.render_gallery(company_id) VALUES($1)',[A]);await actor();};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 for(const t of TAB)await db.exec(`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,titolo text);
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`);
 await db.exec(`CREATE FUNCTION public.salva_render_definer(_c uuid) RETURNS int LANGUAGE sql SECURITY DEFINER SET search_path='' AS $f$
  UPDATE public.render_gallery SET titolo='d' WHERE company_id=_c RETURNING 1 $f$;GRANT EXECUTE ON FUNCTION public.salva_render_definer(uuid) TO authenticated;`);
 await db.exec(readFileSync('supabase/migrations/20290904280000_action_permissions_render_ai.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});

it('senza regole esplicite niente è negato',run(async()=>{
 await semina();expect(await negate()).toEqual([false,false,false]);
 await actor();for(const s of[nuova,cambia,togli])expect(await passa(s)).toBe(1);
}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('generare negata: le edge function lo sanno, il browser non crea sessioni, i risultati si gestiscono',run(async()=>{
 await semina();await save({[`${S}.2`]:'deny'});expect(await negate()).toEqual([false,true,false]);
 await actor();await negato(nuova);expect(await passa(cambia)).toBe(1);
}));
it('gestire negata: niente modifiche né cancellazioni dal browser, si genera',run(async()=>{
 await semina();await save({[`${S}.3`]:'deny'});expect(await negate()).toEqual([false,false,true]);
 await actor();await negato(cambia);await negato(togli);expect(await passa(nuova)).toBe(1);
}));
it('consultare negata ferma tutto, non la lettura',run(async()=>{
 await semina();await save({[`${S}.1`]:'deny'});expect(await negate()).toEqual([true,true,true]);
 await actor();for(const s of[nuova,cambia,togli])await negato(s);
 expect((await q('SELECT 1 FROM public.render_gallery WHERE company_id=$1',[A])).rows.length).toBe(1);
}));
it('amministratore, funzioni del database e service role passano; authenticated non chiama la funzione',run(async()=>{
 await semina();await save({[`${S}.1`]:'deny'});
 expect(await negate(AUTH_ADMIN)).toEqual([false,false,false]);
 expect(await val('SELECT public.authorization_render_ai_negata($1,NULL,2)',[U])).toBe(false);
 await actor();expect(await val('SELECT public.salva_render_definer($1)',[A])).toBe(1);
 await db.exec('SAVEPOINT n');await expect(q('SELECT public.authorization_render_ai_negata($1,$2,1)',[U,A])).rejects.toMatchObject({code:'42501'});await db.exec('ROLLBACK TO n');
 await db.exec('RESET ROLE');expect(await passa(togli)).toBe(1);
}));
