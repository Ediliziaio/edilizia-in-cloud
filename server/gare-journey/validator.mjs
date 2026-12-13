import{execFile,python}from'../gare-ai/runtime.mjs';import{fileURLToPath}from'node:url';
// Validation rules and the database handoff contract remain at revision 1.
// Source comparison only annotates findings; it does not change their outcome.
export const VALIDATOR_REVISION=1;
export function compareRequestFindings(report,request){
 const key=f=>JSON.stringify([f.rule_id,f.layer,f.criterion_id||null,f.question_id||null,f.message]);
 const available=new Map();for(const f of request.findings)available.set(key(f),(available.get(key(f))||0)+1);
 let shared=0;const findings=report.findings.map(f=>{const k=key(f),also=f.layer==='schematron'&&(available.get(k)||0)>0;if(also){available.set(k,available.get(k)-1);shared++;}return{...f,origin:also?'also_in_request':'response_only'};});
 return{...report,findings,source_comparison:{comparison_revision:1,request_sha256:request.sha256,request_findings:request.finding_count,also_in_request:shared,response_only:findings.length-shared,complete:!request.truncated&&!report.truncated&&!request.engine_errors.length&&!report.engine_errors.length}};
}
export async function validateXml(source,requestSource){const report=await new Promise((resolve,reject)=>{const child=execFile(python,[fileURLToPath(new URL('./validate_xml.py',import.meta.url))],{timeout:60000,maxBuffer:12_000_000},(error,out,err)=>{if(error)return reject(Error((err.split('\n').filter(Boolean).at(-1)||error.message).slice(0,1000)));try{resolve(JSON.parse(out));}catch{reject(Error('Rapporto del validatore non valido'));}});child.stdin.end(JSON.stringify({source,request_source:requestSource}));});const result=requestSource&&report.kind==='Response'?compareRequestFindings(report,await validateXml(requestSource)):report;return{...result,validator_revision:VALIDATOR_REVISION};}
