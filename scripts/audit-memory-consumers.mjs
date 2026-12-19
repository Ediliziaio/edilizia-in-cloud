// Inventory of direct memory readers and AI call sites. Run from the repository root.
import { readFileSync,readdirSync } from "node:fs";
const files=readdirSync("supabase/functions",{recursive:true}).filter(x=>x.endsWith(".ts") && !x.includes(".test."));
const sources=files.map(file=>[file,readFileSync("supabase/functions/"+file,"utf8")]);
const consumers=sources.filter(([,s])=>/ai_persona_memory|silvio_recall_persona_memory|silvio_agent_memory|leggiStileSocial/.test(s)).map(([file])=>file);
const known=["_shared/socialEditorial.ts","ai-ads-copy-generate/index.ts","ai-orchestrator/index.ts","silvio-agent-orchestrator/index.ts","silvio-chat/index.ts"];
if(files.includes("_shared/socialPilot.ts")) known.push("_shared/socialPilot.ts");
if(JSON.stringify(consumers.sort())!==JSON.stringify(known.sort())) throw Error("Rivedere i lettori di memoria: "+consumers.join(", "));
for(const file of known){
 const src=sources.find(([f])=>f===file)[1];
 const required=file.includes("silvio-agent")?["expires_at","memory_status"]:
 file.includes("socialEditorial")?["r.user_id !== null","r.company_id !== azienda","expires_at","user_explicit"]:
 file.includes("socialPilot")?['p.modo === "assistito"','leggiStileSocial(admin,p.company_id)']:
 file.includes("ai-ads")?["body.social ?","leggiStileSocial(admin,body.company_id)"]:
 ["silvio_recall_persona_memory","p_user_id: userId","p_company_id: companyId","selezionaRicordi","correzioni("];
 for(const item of required) if(!src.includes(item)) throw Error(file+" "+item);
}
console.log(JSON.stringify({scanned:files.length,readers:consumers,routerFiles:sources.filter(([,s])=>/aiRouterComplete\(/.test(s)).length}));
