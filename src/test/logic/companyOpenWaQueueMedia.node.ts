// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { A, B, makeDb, USER } from "../helpers/companyOpenWaDb";
import {
  cancelCompanyOpenWaJob,
  dispatchCompanyOpenWaQueue,
  enqueueCompanyOpenWa,
} from "../../../supabase/functions/_shared/companyOpenWaQueue";
const SESSION = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  CONTACT = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
let ctx: Awaited<ReturnType<typeof makeDb>>, admin: any;
const input = (patch: any = {}) => ({
  companyId: A,
  sessionId: SESSION,
  contactId: CONTACT,
  actorId: USER,
  sourceKey: "automation:step:1",
  text: "Promemoria",
  purpose: "marketing" as const,
  ...patch,
});
const clock = () => new Date("2026-12-01T10:00:00Z");
beforeEach(async () => {
  ctx = await makeDb();
  const hasQueue = (await ctx.db.query<any>(
    "SELECT to_regclass('public.company_openwa_jobs') IS NOT NULL AS ready",
  )).rows[0].ready;
  if (!hasQueue) {
    await ctx.db.exec(
      readFileSync(
        "supabase/migrations/20261201172931_company_openwa_automation_queue.sql",
        "utf8",
      ),
    );
  }
  const hasSuppression = (await ctx.db.query<any>(
    "SELECT to_regclass('public.company_openwa_suppressions') IS NOT NULL AS ready",
  )).rows[0].ready;
  if (!hasSuppression) {
    await ctx.db.exec(
      readFileSync(
        "supabase/migrations/20261201172933_company_openwa_suppression.sql",
        "utf8",
      ),
    );
  }
  await ctx.db.exec(
    "ALTER TABLE marketing_contacts ADD COLUMN IF NOT EXISTS marketing_consent boolean DEFAULT false",
  );
  await ctx.db.exec(
    "CREATE TABLE automation_flows(id uuid,company_id uuid,created_by uuid,status text,deleted_at timestamptz);CREATE TABLE automation_queue(id uuid,company_id uuid,flow_id uuid,status text);CREATE TABLE automation_enrollments(id uuid,company_id uuid,flow_id uuid,status text)",
  );
  await ctx.db.query(
    "INSERT INTO profiles(id,company_id,is_blocked) VALUES($1,$2,false)",
    [USER, A],
  );
  await ctx.db.query("INSERT INTO user_roles VALUES($1,'company_staff')", [
    USER,
  ]);
  await ctx.db.query(
    "INSERT INTO company_openwa_access(company_id,enabled) VALUES($1,true)",
    [A],
  );
  await ctx.db.query(
    "INSERT INTO company_openwa_sessions(id,company_id,provider_session_id,state,identity_verified,phone) VALUES($1,$2,'company-only','connected',true,'393331234567')",
    [SESSION, A],
  );
  await ctx.db.query(
    "INSERT INTO marketing_contacts(id,company_id,phone,optout_whatsapp,marketing_consent) VALUES($1,$2,'+393330000000',false,true)",
    [CONTACT, A],
  );
  admin = {
    ...ctx.admin,
    rpc: async (name: string, args: any) =>
      name === "has_permission_for_company"
        ? { data: true, error: null as null }
        : ctx.admin.rpc(name, args),
  };
  vi.stubGlobal("Deno", { env: { get: (): string | undefined => undefined } });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await ctx.db.close();
});

import { uploadCompanyOpenWaQueueMedia,readCompanyOpenWaQueueMedia,companyOpenWaQueuePayload,cleanupCompanyOpenWaQueueMedia } from "../../../supabase/functions/_shared/companyOpenWaQueueMedia";
const pdf=btoa("%PDF-1.7\nexample fixture");
async function upload(patch:any={}) {return uploadCompanyOpenWaQueueMedia(admin,{companyId:A,sessionId:SESSION,actorId:USER,base64:pdf,mimeType:"application/pdf",...patch});}
async function job(){return (await ctx.db.query<any>("SELECT * FROM company_openwa_jobs")).rows[0];}
// Exercise actual private object retrieval; no HTTP URL is accepted anywhere.
beforeEach(()=>{const original=admin.storage.from;admin={...admin,storage:{from:(bucket:string)=>({...original(bucket),download:async(path:string)=>({data:ctx.files.has(path)?new Blob([Uint8Array.from(ctx.files.get(path)!).buffer]):null,error:ctx.files.has(path)?null:{message:"missing object"}})})}};});
describe("Company photo/PDF automation assets",()=>{
 it("uploads a private scoped PDF and enqueues it with an empty caption",async()=>{const media=await upload();expect(ctx.files.size).toBe(1);const j=await enqueueCompanyOpenWa(admin,input({text:"",mediaId:media.id}));expect(j.status).toBe("queued");expect(await job()).toMatchObject({media_id:media.id,body:"",provider:"openwa"});const payload=await companyOpenWaQueuePayload(admin,await job());expect(payload).toMatchObject({action:"send_media",media_type:"application/pdf",media_base64:pdf,request_id:j.id});expect(payload).not.toHaveProperty("url");});
 it("deduplicates unchanged attachments and rejects changed attachments on the same source",async()=>{const first=await upload();const i=input({mediaId:first.id});const a=await enqueueCompanyOpenWa(admin,i);expect((await enqueueCompanyOpenWa(admin,i)).id).toBe(a.id);const second=await upload({base64:btoa("%PDF-1.7 changed")});await expect(enqueueCompanyOpenWa(admin,input({mediaId:second.id}))).rejects.toThrow("idempotency_conflict");});
 it("rejects tenant/session attachment substitution even with a valid asset id",async()=>{const m=await upload();await expect(readCompanyOpenWaQueueMedia(admin,B,SESSION,m.id)).rejects.toThrow();const other="dddddddd-dddd-4ddd-8ddd-dddddddddddd";await expect(readCompanyOpenWaQueueMedia(admin,A,other,m.id)).rejects.toThrow();});
 it("rejects a spoofed MIME, URL, empty bytes, and decoded files over8MB",async()=>{for(const p of [{base64:btoa("not a PDF")},{mimeType:"text/html"},{base64:"https://example.com/file.pdf"},{base64:""},{base64:btoa("x".repeat(8_000_001))}])await expect(upload(p)).rejects.toThrow();expect(ctx.files.size).toBe(0);});
 it("accepts JPEG, PNG and WebP signatures",async()=>{for(const [mimeType,bytes] of [["image/jpeg",[255,216,255,1]],["image/png",[137,80,78,71,13,10,26,10]],["image/webp",Array.from("RIFF0000WEBP",c=>c.charCodeAt(0))]] as [string,number[]][]){expect((await upload({mimeType,base64:btoa(String.fromCharCode(...bytes))})).mimeType).toBe(mimeType);}});
 it("limits captions to1024 and still requires text without an asset",async()=>{const m=await upload();await expect(enqueueCompanyOpenWa(admin,input({mediaId:m.id,text:"a".repeat(1025)}))).rejects.toThrow();await expect(enqueueCompanyOpenWa(admin,input({text:""}))).rejects.toThrow();});
 it("enforces composite media tenant/session scope in PostgreSQL",async()=>{const m=await upload();const other="dddddddd-dddd-4ddd-8ddd-dddddddddddd";await ctx.db.query("INSERT INTO company_openwa_sessions(id,company_id,provider_session_id) VALUES($1,$2,'another')",[other,A]);const r=await admin.rpc("company_openwa_enqueue_job",{p_company:A,p_session:other,p_contact:CONTACT,p_actor:USER,p_source:"sql",p_fingerprint:"fingerprint",p_purpose:"marketing",p_body:"caption",p_start:"08:00",p_end:"20:00",p_timezone:"UTC",p_flow:null,p_enrollment:null,p_queue:null,p_media:m.id});expect(r.error?.message).toContain("media_unavailable");});
 it("blocks corrupted or replaced bytes before contacting the sender",async()=>{const m=await upload();await enqueueCompanyOpenWa(admin,input({mediaId:m.id}));const path=[...ctx.files.keys()][0];ctx.files.set(path,new TextEncoder().encode("%PDF-1.7\nchanged fixture"));const send=vi.fn();await dispatchCompanyOpenWaQueue(admin,{now:clock,send});expect(send).not.toHaveBeenCalled();expect((await job()).status).toBe("cancelled");});
 it("cancels expired media before attempting delivery",async()=>{const m=await upload();await enqueueCompanyOpenWa(admin,input({mediaId:m.id}));await ctx.db.query("UPDATE company_openwa_queue_media SET expires_at=now()-interval '1 second'");const send=vi.fn();await dispatchCompanyOpenWaQueue(admin,{now:clock,send});expect(send).not.toHaveBeenCalled();expect((await job()).attempts).toBe(0);});
 it("delivers an attachment through the same job idempotency key",async()=>{const m=await upload();const queued=await enqueueCompanyOpenWa(admin,input({mediaId:m.id}));const send=vi.fn(async(j:any)=>{expect(await companyOpenWaQueuePayload(admin,j)).toMatchObject({action:"send_media",request_id:queued.id});return {status:200,body:{ok:true}};});await dispatchCompanyOpenWaQueue(admin,{now:clock,send});expect(send).toHaveBeenCalledTimes(1);expect((await job()).status).toBe("sent");await dispatchCompanyOpenWaQueue(admin,{now:clock,send});expect(send).toHaveBeenCalledTimes(1);});
 it("keeps assets referenced by active jobs and removes cancelled assets only at expiry",async()=>{const m=await upload();const j=await enqueueCompanyOpenWa(admin,input({mediaId:m.id}));await ctx.db.query("UPDATE company_openwa_queue_media SET expires_at=now()-interval '1 second'");expect(await cleanupCompanyOpenWaQueueMedia(admin)).toEqual({purged:0,failed:0});await cancelCompanyOpenWaJob(admin,A,j.id,USER);expect(await cleanupCompanyOpenWaQueueMedia(admin)).toEqual({purged:1,failed:0});expect(ctx.files.size).toBe(0);expect(await cleanupCompanyOpenWaQueueMedia(admin)).toEqual({purged:0,failed:0});expect((await job()).fingerprint).toMatch(/^[a-f0-9]{64}$/);});
 it("preserves active attachments across retention and fails closed on download errors",async()=>{const m=await upload();await enqueueCompanyOpenWa(admin,input({mediaId:m.id}));ctx.files.clear();await expect(readCompanyOpenWaQueueMedia(admin,A,SESSION,m.id)).rejects.toThrow("Servizio allegati");});
 it("denies asset upload to a user lacking queue/send permissions",async()=>{admin={...admin,rpc:async()=>({data:false,error:null as null})};await expect(upload()).rejects.toThrow();expect(ctx.files.size).toBe(0);});
 it("never exposes attachment metadata to authenticated browser SQL clients",async()=>{const r=await ctx.db.query<any>("SELECT has_table_privilege('authenticated','public.company_openwa_queue_media','SELECT') AS permitted,has_function_privilege('authenticated','public.company_openwa_queue_media_claim_cleanup(integer)','EXECUTE') AS rpc");expect(r.rows[0]).toEqual({permitted:false,rpc:false});});
 it("revalidates policy cancellation between claim and lease before deleting bytes",async()=>{const m=await upload();await ctx.db.query("UPDATE company_openwa_access SET retention_days=30");await ctx.db.query("UPDATE company_openwa_queue_media SET created_at=now()-interval '40 days'");const rpc=admin.rpc;admin={...admin,rpc:async(name:string,args:any)=>{const r=await rpc(name,args);if(name==='company_openwa_queue_media_claim_cleanup')await ctx.db.query("UPDATE company_openwa_access SET retention_days=NULL");return r;}};expect(await cleanupCompanyOpenWaQueueMedia(admin)).toEqual({purged:0,failed:0});expect(ctx.files.size).toBe(1);const row=(await ctx.db.query<any>("SELECT * FROM company_openwa_queue_media WHERE id=$1",[m.id])).rows[0];expect(row.deleting_at).toBeNull();});
 it("retention cleanup holds the company lease while removing Storage bytes",async()=>{await upload();await ctx.db.query("UPDATE company_openwa_queue_media SET expires_at=now()-interval '1 second'");const original=admin.storage.from;let checked=false;admin={...admin,storage:{from:(b:string)=>({...original(b),remove:async(paths:string[])=>{const edit=await ctx.admin.from('company_openwa_access').update({retention_days:90}).eq('company_id',A);expect(edit.error?.message).toContain('retention_busy_retry');checked=true;return original(b).remove(paths);}})}};expect(await cleanupCompanyOpenWaQueueMedia(admin)).toEqual({purged:1,failed:0});expect(checked).toBe(true);});

 it("returns the original idempotent terminal job after asset retention purge",async()=>{const m=await upload();const i=input({mediaId:m.id});const queued=await enqueueCompanyOpenWa(admin,i);await cancelCompanyOpenWaJob(admin,A,queued.id,USER);await ctx.db.query("UPDATE company_openwa_queue_media SET expires_at=now()-interval '1 second'");await cleanupCompanyOpenWaQueueMedia(admin);expect(ctx.files.size).toBe(0);expect(await enqueueCompanyOpenWa(admin,i)).toMatchObject({id:queued.id,status:'cancelled',duplicate:true});});

});
