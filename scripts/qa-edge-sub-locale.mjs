import {loadNativeRuntime,assertNativeIsolation,nativeToken} from "../dev/operations-os360-local/native-runtime.mjs";
import {createClient} from "@supabase/supabase-js";
import {createHash,randomUUID} from "node:crypto";
import {PDFDocument} from "pdf-lib";
import {build} from "esbuild";
import assert from "node:assert/strict";
const v=loadNativeRuntime();assertNativeIsolation(v);
const url="http://127.0.0.1:8086",key=nativeToken(v,"service_role");
const orig=globalThis.fetch;
globalThis.fetch=async (input,opts)=>{
 const u=new URL(input.url??input);
 if(u.origin!==url||!/^\/(rest|storage)\/v1\//.test(u.pathname))throw Error("Destinazione bloccata");
 return orig(input,{...opts,redirect:"error"});
};
const sb=createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}});
const company_id="d2000000-0000-4000-a000-000000000002",id=randomUUID(),token=randomUUID(),created_by=v.actors.find(x=>x.key==="admin").id;
const doc=await PDFDocument.create();doc.addPage().drawText("SUBAPPALTO SIMULATO - QA LOCALE - PRIVO DI VALORE");
const bytes=await doc.save(),hash=b=>createHash("sha256").update(b).digest("hex"),path=company_id+"/qa/"+id+".pdf";
function check(r){if(r.error)throw Error(r.error.message);return r.data}
check(await sb.storage.from("quote-pdfs").upload(path,bytes,{contentType:"application/pdf"}));
const c=check(await sb.from("contratti_subappalto").insert({company_id,subappaltatore_id:"d2000000-0000-4000-a000-000000000253",order_id:"d2000000-0000-4000-a000-000000000020",descrizione_lavori:"Firma di prova isolata",numero_contratto:"QA-"+id.slice(0,7),pdf_path:path}).select("id").single());
check(await sb.from("signature_requests").insert({id,token,company_id,created_by,signer_email:"firma@example.invalid",signer_name:"Firmatario Locale",tipo_documento:"subappalto",tipo_firmatario:"b2b",contratto_subappalto_id:c.id,documento_hash:hash(bytes),documento_path:path,status:"pending",expires_at:new Date(Date.now()+3600000).toISOString()}));
let otp,handlers={};
globalThis.qaMail=async m=>{if(m.templateName==="fea_otp")otp=m.text.match(/\b\d{6}\b/)?.[0];return {ok:true}};
for(const name of ["fea-genera-otp","fea-verifica-otp","fea-completa-firma","fea-documento-pubblico"]){
 globalThis.Deno={env:{get:n=>({SUPABASE_URL:url,SUPABASE_SERVICE_ROLE_KEY:key})[n]},serve:h=>handlers[name]=h};
 const out=await build({entryPoints:["supabase/functions/"+name+"/index.ts"],bundle:true,platform:"node",format:"cjs",write:false,plugins:[{name:"offline",setup(b){
 b.onResolve({filter:/^https:|sendEmailUnified\.ts$|inviaSmsFirma\.ts$/},a=>({path:a.path,namespace:"local"}));
 b.onLoad({filter:/.*/,namespace:"local"},a=>({contents:a.path.includes("supabase-js")?"export const createClient=globalThis.qaClient":a.path.includes("pdf-lib")?"export * from 'pdf-lib'":a.path.includes("sendEmail")?"export const sendEmailUnified=globalThis.qaMail":a.path.includes("inviaSms")?"export const inviaSmsCodiceFirma=async()=>false":'throw Error("Modulo non locale")',resolveDir:process.cwd()}))
 }}]});
 globalThis.qaClient=()=>sb;
 new Function(out.outputFiles[0].text)();
}
export async function invoke(name,body){
 const res=await handlers[name](new Request(url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...body,token})}));
 const data=await res.json();console.log(name,res.status,data.error??"");
 return {data};
}
export function code(){assert.ok(otp);return otp}
export async function verify(){
 const row=check(await sb.from("signature_requests").select("status,signed_pdf_path,signed_pdf_hash,documento_hash_firma").eq("id",id).single());
 assert.equal(row.status,"signed");assert.equal(row.documento_hash_firma,hash(bytes));
 const result=await check(await sb.storage.from("quote-pdfs").download(row.signed_pdf_path)).arrayBuffer();
 assert.equal(hash(Buffer.from(result)),row.signed_pdf_hash);
 const pdf=await PDFDocument.load(result);assert.ok(pdf.getPageCount()>=2);console.log("PDF verificato",pdf.getPageCount());
}
