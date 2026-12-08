import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U,AUTH_ADMIN} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// Listino e prezzi: i «nega» sulle voci, sulle regole dei prezzi e sui modelli.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const val=async(sql:string,args:unknown[]=[])=>Object.values((await q(sql,args)).rows[0])[0];
const actor=async(id=U)=>{await db.exec('RESET ROLE');await q("SELECT set_config('request.jwt.claim.sub',$1,true)",[id]);await db.exec("SET LOCAL request.jwt.claim.role='authenticated';SET LOCAL ROLE authenticated");};
const run=(fn:()=>Promise<void>)=>async()=>{await db.exec('BEGIN');try{await fn();}finally{await db.exec('ROLLBACK;RESET ROLE');}};
const S='can_view_settings_pricing';
const save=async(rules:Record<string,'allow'|'deny'|'inherit'>,pronte=true)=>{
 await db.exec('RESET ROLE');if(pronte)await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id LIKE '${S}.%'`);
 await actor(AUTH_ADMIN);const revision=await val('SELECT action_permissions_revision::int FROM staff_permissions WHERE user_id=$1',[U]);
 await q("SELECT public.authorization_save_user($1,$2,$3,'{}',$4)",[A,U,revision,JSON.stringify(Object.fromEntries(Object.entries(rules).map(([id,decision])=>[id,{decision,scope:'company'}])))]);await actor();
};
const negato=async(sql:string)=>{await db.exec('SAVEPOINT n');try{await expect(q(sql,[A])).rejects.toMatchObject({code:'42501'});}finally{await db.exec('ROLLBACK TO n');}};
const passa=async(sql:string)=>{const r=await q(sql,[A]);return r.affectedRows??r.rows.length;};
const OP={
 crea:"INSERT INTO public.articoli_native(company_id,nome) VALUES($1,'Nuova') RETURNING id",
 modifica:"UPDATE public.articoli_native SET nome='Cambiata' WHERE company_id=$1",
 archivia:'UPDATE public.articoli_native SET attivo=false WHERE company_id=$1',
 cancella:'DELETE FROM public.articoli_native WHERE company_id=$1',
 tariffa:'UPDATE public.tariffe_aziendali SET attiva=false WHERE company_id=$1',
 regole:'UPDATE public.preventivo_impostazioni SET margine=30 WHERE company_id=$1',
 modello:"UPDATE public.quote_templates SET name='Altro' WHERE company_id=$1",
 nuovoModello:"INSERT INTO public.quote_templates(company_id,name) VALUES($1,'M') RETURNING id",
};
type Op=keyof typeof OP;
const tutte=Object.keys(OP) as Op[];
const attese=async(negate:Op[])=>{for(const op of tutte){if(negate.includes(op))await negato(OP[op]);else expect(await passa(OP[op])).toBeGreaterThan(0);}};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290809${v}_action_permissions_${name}.sql`,'utf8'));
 await q('UPDATE staff_permissions SET permessi_dettagliati=true,must_change_password=false WHERE user_id=$1',[U]);
 const tabelle:Record<string,string>={
  articoli_native:'nome text,attivo boolean DEFAULT true',tariffe_aziendali:'nome text,attiva boolean DEFAULT true',
  preventivo_impostazioni:'margine numeric',quote_templates:'name text,is_active boolean DEFAULT true',
  articoli_native_documenti:'x text',article_families:'x text',article_family_axes:'x text',article_family_axis_values:'x text',
  article_family_documents:'x text',article_templates:'x text',listino_categorie:'x text',listino_macrocategorie:'x text',
  listino_griglia:'x text',listino_schede_linea:'x text',tariffa_costi_varianti:'x text',order_variation_templates:'x text',
  order_variation_template_files:'x text',listino_prezzi:'x text',modelli_libreria_azienda:'x text',computo_modelli:'x text',
 };
 for(const[t,cols]of Object.entries(tabelle))await db.exec(`CREATE TABLE public.${t}(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid,${cols},updated_at timestamptz);
  ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;GRANT SELECT,INSERT,UPDATE,DELETE ON public.${t} TO authenticated;
  CREATE POLICY nativa ON public.${t} FOR ALL TO authenticated USING(company_id=public.get_my_company_id()) WITH CHECK(company_id=public.get_my_company_id());`);
 await db.exec(readFileSync('supabase/migrations/20290904270000_action_permissions_listino.sql','utf8'));
},60000);
afterAll(async()=>{await db?.close();});
const semina=async()=>{await db.exec('RESET ROLE');
 for(const[t,c,v]of[['articoli_native','nome',"'A'"],['tariffe_aziendali','nome',"'T'"],['preventivo_impostazioni','margine','10'],['quote_templates','name',"'Q'"]])
  await q(`INSERT INTO public.${t}(company_id,${c}) VALUES($1,${v})`,[A]);
 await actor();};

it('senza regole esplicite decide il nativo',run(async()=>{await semina();await attese([]);}));
it('finché le azioni non sono agganciate non si possono conferire',run(async()=>{
 await expect(save({[`${S}.2`]:'deny'},false)).rejects.toThrow(/non sono ancora disponibili/);
}));
it('creare negata ferma solo i nuovi inserimenti di voci',run(async()=>{await semina();await save({[`${S}.2`]:'deny'});await attese(['crea']);}));
it('modificare negata ferma i cambi e le regole dei prezzi, non l’archiviazione',run(async()=>{await semina();await save({[`${S}.3`]:'deny'});await attese(['modifica','regole']);}));
it('archiviare negata ferma disattivazione e cancellazione',run(async()=>{await semina();await save({[`${S}.5`]:'deny'});await attese(['archivia','cancella','tariffa']);}));
it('importare negata non tocca il database: decide l’interfaccia',run(async()=>{await semina();await save({[`${S}.4`]:'deny'});await attese([]);}));
it('modelli negata ferma solo i modelli',run(async()=>{await semina();await save({[`${S}.6`]:'deny'});await attese(['modello','nuovoModello']);}));
it('consultare negata ferma ogni scrittura, non la lettura',run(async()=>{await semina();await save({[`${S}.1`]:'deny'});
 await attese(tutte);expect((await q('SELECT 1 FROM public.articoli_native WHERE company_id=$1',[A])).rows.length).toBe(1);}));
it('l’amministratore e le funzioni del database passano',run(async()=>{await semina();await save({[`${S}.1`]:'deny'});
 await actor(AUTH_ADMIN);expect(await passa(OP.modifica)).toBe(1);
 await db.exec('RESET ROLE');expect(await passa(OP.archivia)).toBe(1);}));
