import {beforeAll,afterAll,it,expect} from 'vitest';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {authorizationDatabaseFixture,AUTH_COMPANY_A as A,AUTH_STAFF as U} from '../fixtures/authorizationDatabase';
import {authorizationLocationsFixture} from '../fixtures/authorizationLocations';
import {authorizationLegacyTriggerFixture} from '../fixtures/authorizationLegacyTrigger';

// 20290904390000: le 31 azioni di comunicazione diventano conferibili (ambito azienda, non
// delegabili) con le idoneità già scritte per i loro domini. Il «nega» vero sta nelle
// migrazioni email/SMS/WhatsApp; qui si prova solo il collegamento nel catalogo.
let db:PGlite;
const q=(sql:string,args:unknown[]=[])=>db.query<Record<string,unknown>>(sql,args);
const MIG='supabase/migrations/20290904390000_action_permissions_comunicazioni_conferibili.sql';
const ATTESE:Record<string,string>={
 email_operativa:'authorization_email_personal_eligible',email_caselle:'authorization_email_personal_eligible',
 email_documenti:'authorization_email_document_eligible',can_view_marketing_email:'authorization_email_settings_eligible',
 can_view_sms_marketing:'authorization_sedi_grant_eligible',can_view_marketing_whatsapp:'authorization_sedi_grant_eligible'};

beforeAll(async()=>{
 db=new PGlite();
 await db.exec(authorizationDatabaseFixture()+authorizationLocationsFixture+authorizationLegacyTriggerFixture());
 for(const[v,name]of[['010000','compatibility'],['020000','runtime'],['030000','delegation'],['040000','resource_bindings']])await db.exec(readFileSync(`supabase/migrations/20290901${v}_action_permissions_${name}.sql`,'utf8'));
 // Le idoneità email nascono in 182000/184000/185000, che chiedono lo schema email completo:
 // qui bastano firme identiche, perché si prova il catalogo e non la loro logica.
 for(const f of['authorization_email_settings_eligible','authorization_email_personal_eligible','authorization_email_document_eligible'])
  await db.exec(`CREATE FUNCTION private.${f}(_company uuid,_actor uuid,_scope text) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT _scope=''company'''`);
},60000);
afterAll(async()=>{await db?.close();});

it('collega le 31 azioni alla loro idoneità, ambito azienda, senza delega e senza binding',async()=>{
 await db.exec(readFileSync(MIG,'utf8'));
 const righe=(await q(`SELECT split_part(a.action_id,'.',1) dominio,count(*)::int n,array_agg(DISTINCT p.proname) f,
   bool_and(a.scope_options=ARRAY['company']) azienda,bool_or(a.delegable) delega,bool_or(a.delegation_check IS NOT NULL) capacita,bool_or(a.binding_ready) attiva
  FROM private.authorization_actions a JOIN pg_proc p ON p.oid=a.grant_check::oid
  WHERE split_part(a.action_id,'.',1)=ANY($1) GROUP BY 1 ORDER BY 1`,[Object.keys(ATTESE)])).rows;
 expect(righe.reduce((s,r)=>s+(r.n as number),0)).toBe(31);
 for(const r of righe){expect(r.f).toEqual([ATTESE[r.dominio as string]]);expect(r).toMatchObject({azienda:true,delega:false,capacita:false,attiva:false});}
 // binding_ready=false: nessuna regola si può ancora ricevere, anche se il grant_check c'è.
 expect((await q(`SELECT private.authorization_can_receive_action($1,$2,'email_operativa.5','company') v`,[A,U])).rows[0].v).toBe(false);
 await db.exec(`UPDATE private.authorization_actions SET binding_ready=true WHERE action_id='email_operativa.5'`);
 expect((await q(`SELECT private.authorization_can_receive_action($1,$2,'email_operativa.5','company') v`,[A,U])).rows[0].v).toBe(true);
});
it('è idempotente: rilanciata non cambia niente e il conteggio regge',async()=>{
 await db.exec(readFileSync(MIG,'utf8'));
 expect((await q(`SELECT count(*)::int n FROM private.authorization_actions WHERE grant_check IS NOT NULL AND action_id ~ '^(email_operativa|email_caselle|email_documenti|can_view_marketing_email|can_view_sms_marketing|can_view_marketing_whatsapp)\\.'`)).rows[0].n).toBe(31);
});
