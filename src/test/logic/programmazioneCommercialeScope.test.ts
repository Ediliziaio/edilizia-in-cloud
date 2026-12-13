import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {beforeAll,beforeEach,afterAll,it,expect} from 'vitest';
const A='a0000000-0000-4000-a000-000000000001',U='a0000000-0000-4000-a000-000000000003',H='a0000000-0000-4000-a000-000000000006',O='a0000000-0000-4000-a000-000000000008';
const sql=readFileSync('supabase/migrations/20290803100000_programmazione_incarichi_continuativi.sql','utf8');
let db:PGlite;let wrappers:{name:string;definition:string}[];
beforeAll(async()=>{
 db=new PGlite();await db.exec(readFileSync('src/test/fixtures/programmazioneIncarichi.sql','utf8'));
 await db.exec(readFileSync('src/test/fixtures/programmazioneCommercialeWrappers.sql','utf8'));
 wrappers=(await db.query<{name:string;definition:string}>("select p.proname name,pg_get_functiondef(p.oid)definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname in('campo_mio_ruolo','campo_squadra_oggi','campo_squadra_rapportino')order by p.proname")).rows;
 await db.exec(sql);await db.exec(sql);
 await db.exec("grant select on all tables in schema public to authenticated;alter table public.orders enable row level security;create policy allowed on public.orders for select to authenticated using(public.commercial_ancestor_access(company_id,to_jsonb(orders),'view'));alter table public.order_campo_assignments enable row level security;create policy allowed on public.order_campo_assignments for select to authenticated using(public.commercial_ancestor_access(company_id,jsonb_build_object('id',order_id),'view'));");
},30_000);
beforeEach(async()=>{await db.exec(readFileSync('src/test/fixtures/programmazioneIncarichiSeed.sql','utf8'));await db.exec("set test.commercial_active='false';set test.commercial_hidden='[]';set test.commercial_edit_denied='false';delete from public.user_roles where user_id='a0000000-0000-4000-a000-000000000003';");});
afterAll(async()=>db?.close());
it('operaio con company_staff non diventa ufficio e non legge identità degli altri incaricati',async()=>{
 await assign('operaio',[H,'a0000000-0000-4000-a000-000000000007']);
 await db.query("insert into public.user_roles values($1,'employee'),($1,'company_staff')",[U]);
 await db.exec(`set test.actor='${U}';set test.commercial_active='true';set test.office_staff='true';set role authenticated`);
 const ctx=(await db.query<{r:{ufficio:boolean;capocantiere:boolean}}>('select private.programmazione_contesto_operativo($1)r',[O])).rows[0].r;expect(ctx.ufficio).toBe(false);expect(ctx.capocantiere).toBe(false);
 expect((await db.query('select*from private.programmazione_personale_operativo($1,current_date)',[O])).rows).toHaveLength(0);
 await expect(db.query('select*from public.campo_squadra_oggi($1)',[O])).rejects.toMatchObject({code:'42501'});
});
it('scope negato o revoca non espongono la nuova squadra e il ponte non accetta altri actor',async()=>{
 await assign();await db.exec(`set test.actor='${U}';set test.commercial_active='true';set role authenticated`);
 await db.query("select set_config('test.commercial_hidden',$1,false)",[JSON.stringify([O])]);
 expect((await db.query('select*from private.programmazione_personale_operativo($1,current_date)',[O])).rows).toHaveLength(0);
 expect((await db.query('select*from public.campo_squadra_oggi($1)',[O])).rows).toHaveLength(0);
 await expect(db.query('select private.programmazione_contesto_operativo($1,$2)',[O,U])).rejects.toMatchObject({code:'42883'});
 await db.exec('reset role');await db.exec("set test.commercial_hidden='[]';update public.programmazione_incarichi_cantiere set attivo=false");await db.exec('set role authenticated');
 expect((await db.query('select*from private.programmazione_personale_operativo($1,current_date)',[O])).rows).toHaveLength(0);
});
async function assign(role='responsabile',people=[H],teams:string[]=[]){
 const args=[A,'assegna',[O],people,teams,role];const q='select public.programmazione_incarichi_operazione($1,$2,$3::uuid[],$4::uuid[],$5::uuid[],$6';const token=(await db.query<{r:{versione:string}}>(q+')r',args)).rows[0].r.versione;
 await db.query(q+',p_anteprima=>false,p_versione=>$7)',[...args,token]);
}
it('caposquadra continuativo con employee+company_staff vede soltanto la propria squadra',async()=>{
 const T='a0000000-0000-4000-a000-000000000005',T2='a0000000-0000-4000-a000-000000000055',H3='a0000000-0000-4000-a000-000000000077';
 await db.query('insert into public.hr_profili(id,company_id,nome,cognome,attivo)values($1,$2,$3,$4,true)',[H3,A,'Non','Visibile']);
 await db.query("insert into public.external_teams(id,company_id,name,kind,is_active,responsabile_hr_profilo_id)values($1,$2,'Altra squadra','interna',true,$3)",[T2,A,H3]);
 await assign('caposquadra',[],[T]);await assign('operaio',[],[T2]);
 await db.query("insert into public.user_roles values($1,'employee'),($1,'company_staff')",[U]);
 await db.exec(`set test.actor='${U}';set test.commercial_active='true';set test.office_staff='true';set role authenticated`);
 const rows=(await db.query<{nome:string}>('select*from public.campo_squadra_oggi($1)',[O])).rows;expect(rows).toHaveLength(2);expect(rows.some(x=>x.nome==='Non Visibile')).toBe(false);
 const rapporti=(await db.query<{r:{nome:string}[]}>('select public.campo_squadra_rapportino($1,current_date)r',[O])).rows[0].r;expect(rapporti).toHaveLength(2);expect(rapporti.some(x=>x.nome==='Non Visibile')).toBe(false);
});
it('nuovo responsabile continuativo funziona nel ramo RLS senza creare accessi legacy',async()=>{
 await assign();await db.query("update public.hr_profili set telefono='HR-PHONE'where id=$1",[H]);await db.query("update public.profiles set phone='PROFILE-PHONE'where id=$1",[U]);
 expect((await db.query('select*from public.order_campo_assignments')).rows).toHaveLength(0);
 await db.exec(`set test.actor='${U}';set test.commercial_active='true';set role authenticated`);
 expect((await db.query<{r:{capocantiere:boolean}}>('select public.campo_mio_ruolo($1)r',[O])).rows[0].r.capocantiere).toBe(true);
 const rows=(await db.query<{user_id:string;telefono:string}>('select*from public.campo_squadra_oggi($1)',[O])).rows;expect(rows).toHaveLength(1);expect(rows[0]).toMatchObject({user_id:U,telefono:'HR-PHONE'});
 expect((await db.query<{r:unknown[]}>('select public.campo_squadra_rapportino($1,current_date)r',[O])).rows[0].r).toHaveLength(1);
});
it('nega elenco, SELECT incarichi e modifiche quando can_see_order permette ma la risorsa no',async()=>{
 const args=[A,'assegna',[O],[H]];const q='select public.programmazione_incarichi_operazione($1,$2,$3::uuid[],$4::uuid[]';const token=(await db.query<{r:{versione:string}}>(q+')r',args)).rows[0].r.versione;
 await db.query(q+',p_anteprima=>false,p_versione=>$5)',[...args,token]);
 await db.query("select set_config('test.commercial_hidden',$1,false)",[JSON.stringify([O])]);
 const r=(await db.query<{r:{cantieri:{id:string}[]}}>('select public.programmazione_cantieri_elenco($1)r',[A])).rows[0].r;expect(r.cantieri.some(x=>x.id===O)).toBe(false);
 await expect(db.query(q+')r',args)).rejects.toMatchObject({code:'PT409'});
 await db.exec('set role authenticated');expect((await db.query('select*from public.programmazione_incarichi_cantiere')).rows).toHaveLength(0);
});
it('view resta disponibile quando edit è negato dalla risorsa',async()=>{
 await db.exec("set test.commercial_edit_denied='true'");
 const r=(await db.query<{r:{cantieri:{id:string}[]}}>('select public.programmazione_cantieri_elenco($1)r',[A])).rows[0].r;expect(r.cantieri.some(x=>x.id===O)).toBe(true);
 await expect(db.query('select public.programmazione_incarichi_operazione($1,$2,$3::uuid[],$4::uuid[])',[A,'assegna',[O],[H]])).rejects.toMatchObject({code:'PT409'});
});
it('preserva byte per byte i tre dispatcher reali e il contratto telefono a11 colonne',async()=>{
 for(const x of wrappers){const r=(await db.query<{definition:string;definer:boolean}>("select pg_get_functiondef(p.oid)definition,p.prosecdef definer from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'and p.proname=$1",[x.name])).rows[0];expect(r.definition).toBe(x.definition);expect(r.definer).toBe(false);}
 expect((await db.query<{result:string}>("select pg_get_function_result('public.campo_squadra_oggi(uuid)'::regprocedure)result")).rows[0].result).toContain('telefono text');
});
it('staff autorizzato con governo attivo usa il corpo invoker e non ripiega su definer',async()=>{
 await db.query('insert into public.order_campo_assignments(order_id,user_id,company_id,is_capocantiere)values($1,$2,$3,true)',[O,U,A]);
 await db.exec(`set test.actor='${U}';set test.commercial_active='true';set role authenticated`);
 expect((await db.query<{r:{capocantiere:boolean}}>('select public.campo_mio_ruolo($1)r',[O])).rows[0].r.capocantiere).toBe(true);
 await db.query("select set_config('test.commercial_hidden',$1,false)",[JSON.stringify([O])]);
 expect((await db.query<{r:{capocantiere:boolean}}>('select public.campo_mio_ruolo($1)r',[O])).rows[0].r.capocantiere).toBe(false);
});
