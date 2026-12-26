/** Actual handlers and SDK. All HTTP, including provider HTTP, stays synthetic. */
import { strict as assert } from "node:assert";
const U="af250000-0000-4000-a000-000000000010",C="af250000-0000-4000-a000-000000000001";
const O="af250000-0000-4000-a000-000000000050",K="af250000-0000-4000-a000-000000000020";
type Handler=(request:Request)=>Response|Promise<Response>;
const handlers:Record<string,Handler>={};
const originalServe=Deno.serve,originalFetch=globalThis.fetch;
const environment:Record<string,string>={SUPABASE_URL:"https://email-positive-fixture.invalid",SUPABASE_SERVICE_ROLE_KEY:"synthetic-service"};
const saved=new Map(Object.keys(environment).map(key=>[key,Deno.env.get(key)]));
for(const[key,value]of Object.entries(environment))Deno.env.set(key,value);
try{
 Deno.serve=((h:Handler)=>{handlers.send=h;}) as typeof Deno.serve;
 await import("../../../supabase/functions/email-send/index.ts");
 Deno.serve=((h:Handler)=>{handlers.poll=h;}) as typeof Deno.serve;
 await import("../../../supabase/functions/email-poll-inbox/index.ts");
}finally{Deno.serve=originalServe;}
const request=(body:unknown)=>new Request("https://email-positive-fixture.invalid/functions/v1/test?warmup=1",{method:"POST",headers:{Authorization:"Bearer synthetic-user","Content-Type":"application/json"},body:JSON.stringify(body)});
const outbox={id:O,company_id:C,user_id:U,oauth_connection_id:K,thread_id:null,in_reply_to_id:null,to_emails:["recipient@example.test"],cc_emails:[],bcc_emails:[],subject:"Synthetic positive email",body_text:"Synthetic body",body_html:null,attachments:[],status:"draft",attempts:0};
function transport(provider:"gmail"|"outlook",mode:"send"|"sync"){
 const calls:Array<{host:string;path:string;method:string;body:Record<string,unknown>|null}>=[];
 const connection={id:K,company_id:C,user_id:U,provider,email_address:"owner@example.test",last_synced_at:new Date().toISOString(),sync_from_date:null,provider_metadata:{}};
 globalThis.fetch=async(input,init)=>{
  const r=new Request(input,init),url=new URL(r.url);
  const body=r.method==="POST"||r.method==="PATCH"?await r.clone().json().catch(()=>null):null;
  calls.push({host:url.hostname,path:url.pathname,method:r.method,body});
  const json=(data:unknown,status=200)=>Response.json(data,{status});
  if(url.hostname==="gmail.googleapis.com"){
   if(url.pathname.endsWith("/messages/send"))return json({id:"synthetic-provider-id",threadId:"synthetic-thread"});
   if(url.pathname.endsWith("/messages/synthetic-provider-id"))return json({payload:{headers:[{name:"Message-ID",value:"<synthetic@example.test>"}]}});
   if(url.pathname.endsWith("/messages"))return json({messages:[]});
   throw Error("Unexpected synthetic Gmail HTTP");
  }
  if(url.hostname==="graph.microsoft.com"){
   if(url.pathname.endsWith("/sendMail"))return new Response(null,{status:202});
   if(url.pathname.endsWith("/messages"))return json({value:[]});
   throw Error("Unexpected synthetic Graph HTTP");
  }
  assert.equal(url.hostname,"email-positive-fixture.invalid","no real HTTP is authorized");
  if(url.pathname==="/auth/v1/user")return json({id:U,email:"owner@example.test"});
  if(url.pathname==="/rest/v1/rpc/commercial_email_send_context")return json({allowed:true,advanced:false,actor_id:U,scope:null});
  if(url.pathname==="/rest/v1/rpc/authorization_email_delivery_check"){
   assert.deepEqual(body,{_company:C,_outbox:O});return json(true);
  }
  if(url.pathname==="/rest/v1/rpc/authorization_email_service_check"){
   assert.deepEqual(body,{_company:C,_actor:U,_action:"email_operativa.9"});return json(true);
  }
  if(url.pathname==="/rest/v1/rpc/commercial_email_claim")return json({outbox});
  if(url.pathname==="/rest/v1/email_outbox")return json(outbox);
  if(url.pathname==="/rest/v1/email_oauth_connections"){
   if(r.method==="PATCH")return json(null);
   return json(url.searchParams.has("id")?connection:[connection]);
  }
  if(url.pathname==="/rest/v1/rpc/email_oauth_get_decrypted_tokens")return json([{...connection,access_token:"synthetic-token",refresh_token:"synthetic-refresh",expires_at:"2050-01-01",scopes:[]}]);
  if(url.pathname==="/rest/v1/profiles")return json({first_name:"Synthetic",last_name:"Person"});
  if(url.pathname==="/rest/v1/email_inbox")return json(mode==="sync"?[]:r.method==="GET"?null:{id:O});
  if(url.pathname==="/rest/v1/rpc/email_oauth_mark_sync")return json(null);
  if(url.pathname==="/functions/v1/email-thread-resolver")return json({ok:true});
  if(url.pathname==="/rest/v1/system_health_metrics")return json(null,201);
  throw Error("Unexpected synthetic endpoint: "+url.pathname);
 };
 return calls;
}
for(const provider of ["gmail","outlook"] as const){
 Deno.test(`${provider}: allowed native personal send reaches exactly one synthetic provider and persists sent`,async()=>{
  const calls=transport(provider,"send");
  try{
   const response=await handlers.send(request({outbox_id:O}));
   const result=await response.json();
   assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.ok,true);assert.equal(result.provider,provider);
   assert.equal(calls.filter(c=>c.host===(provider==="gmail"?"gmail.googleapis.com":"graph.microsoft.com")&&c.method==="POST").length,1);
   assert.equal(calls.filter(c=>c.path.endsWith("authorization_email_delivery_check")).length,2,"fresh authorization remains before claim and provider");
   assert.equal(calls.some(c=>c.path==="/rest/v1/email_outbox"&&c.method==="PATCH"&&c.body?.status==="sent"),true);
   assert.equal(calls.some(c=>c.path.endsWith("commercial_mark_email_unknown")),false);
  }finally{globalThis.fetch=originalFetch;}
 });
 Deno.test(`${provider}: allowed manual sync retains native ownership and successful sync mark`,async()=>{
  const calls=transport(provider,"sync");
  try{
   const response=await handlers.poll(request({source:"manual_force_layout",connection_id:K,company_id:"af250000-0000-4000-a000-000000000002"}));
   const result=await response.json();
   assert.equal(response.status,200,JSON.stringify(result));assert.equal(result.connections_checked,1);assert.deepEqual(result.errors,[]);
   const permission=calls.findIndex(c=>c.path.endsWith("authorization_email_service_check"));
   const providerRead=calls.findIndex(c=>c.host===(provider==="gmail"?"gmail.googleapis.com":"graph.microsoft.com"));
   assert.ok(permission>=0&&providerRead>permission);
   assert.equal(calls.some(c=>c.path.endsWith("email_oauth_mark_sync")&&c.body?.p_success===true),true);
  }finally{globalThis.fetch=originalFetch;}
 });
}
Deno.test("fixture restores process environment",()=>{
 for(const[key,value]of saved){if(value===undefined)Deno.env.delete(key);else Deno.env.set(key,value);}
});
