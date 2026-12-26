import{afterAll,beforeAll,describe,expect,it}from"vitest";
import{PGlite}from"@electric-sql/pglite";
import{readFileSync}from"node:fs";
const U="af230000-0000-4000-a000-000000000010",C="af230000-0000-4000-a000-000000000001",CONN="af230000-0000-4000-a000-000000000020";
let db:PGlite;
const row=(status:string,connection:string|null=null)=>({company_id:C,user_id:U,status,oauth_connection_id:connection,to_emails:["recipient@example.test"]});
const decision=async(r:Record<string,unknown>,draft=false)=>Object.values((await db.query<Record<string,unknown>>("SELECT private.commercial_email_row_context($1::jsonb,$2::uuid,$3)",[JSON.stringify(r),U,draft])).rows[0])[0];
beforeAll(async()=>{
 db=new PGlite();await db.exec(`CREATE SCHEMA private;
 CREATE TABLE public.email_oauth_connections(id uuid,company_id uuid,user_id uuid,status text);
 CREATE TABLE public.commercial_access_revisions(company_id uuid,revision bigint);
 CREATE TABLE public.staff_permissions(company_id uuid,user_id uuid,sola_lettura boolean);
 CREATE FUNCTION private.commercial_uuid(v text)RETURNS uuid LANGUAGE sql IMMUTABLE AS $$SELECT nullif(v,'')::uuid$$;
 CREATE FUNCTION private.commercial_email_private_recipient(uuid,jsonb)RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
 CREATE FUNCTION private.commercial_message_row_scope(jsonb)RETURNS jsonb LANGUAGE sql AS $$SELECT NULL::jsonb$$;
 -- Controlled commercial dependencies isolate the unmodified native sender
 -- requirement. Real commercial authorization is tested by canonical replay.
 CREATE FUNCTION private.commercial_member(uuid,uuid)RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
 CREATE FUNCTION private.commercial_ancestor_allowed(uuid,uuid,jsonb,text)RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
 CREATE FUNCTION private.commercial_actor_scope_allowed(uuid,uuid,uuid,uuid,uuid,text)RETURNS boolean LANGUAGE sql AS $$SELECT true$$;
 CREATE FUNCTION private.commercial_admin(uuid,uuid)RETURNS boolean LANGUAGE sql AS $$SELECT false$$;
 INSERT INTO public.email_oauth_connections VALUES('${CONN}','${C}','${U}','active');`);
 const source=readFileSync("supabase/migrations/20290801124200_commercial_email_scope.sql","utf8");
 const begin=source.indexOf("CREATE FUNCTION private.commercial_email_row_context(");
 const end=source.indexOf("CREATE FUNCTION public.commercial_email_send_context(",begin);
 await db.exec(source.slice(begin,end));
});
afterAll(async()=>{await db?.close();});
describe("native sender source of queueable email drafts",()=>{
 it("permits an editable unconnected draft but refuses the same queued row",async()=>{
  expect(await decision(row("draft"),true)).toMatchObject({allowed:true});
  expect(await decision(row("queued"))).toMatchObject({allowed:false});
 });
 it("permits the real queued draft with the persisted owned active connection",async()=>{
  expect(await decision(row("queued",CONN))).toMatchObject({allowed:true,actor_id:U});
 });
 it("never substitutes another owner's connection or a revoked sender",async()=>{
  await db.exec("BEGIN");try{
   await db.query("UPDATE public.email_oauth_connections SET user_id=$1",[C]);
   expect(await decision(row("queued",CONN))).toMatchObject({allowed:false});
   await db.query("UPDATE public.email_oauth_connections SET user_id=$1,status='inactive'",[U]);
   expect(await decision(row("queued",CONN))).toMatchObject({allowed:false});
  }finally{await db.exec("ROLLBACK");}
 });
 it("canonical positive fixture persists exactly that sender before queueing",()=>{
  const fixture=readFileSync("scripts/fixtures/action-permissions-email-grants-chain.sql","utf8");
  expect(fixture).toContain("email_outbox(id,company_id,user_id,oauth_connection_id,to_emails,subject,status)");
  expect(fixture).toContain("'af230000-0000-4000-a000-000000000010','af230000-0000-4000-a000-000000000020',ARRAY['recipient@example.test']");
  expect(fixture).toContain("UPDATE public.email_outbox SET status='queued'");
 });
});
