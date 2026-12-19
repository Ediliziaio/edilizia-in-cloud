import{ok,fail}from'../gare-preparation/data.mjs';import{todayRome}from'../gare-preparation/knowledge.mjs';
export const subjectIdentity=s=>({name:s.name,tax_id:s.tax_id,signer:s.profile.firmatario||'',country:s.profile.paese||''});
export const subjectProfile=s=>({...s.profile,ragione_sociale:s.name,partita_iva:s.tax_id});
export async function loadSubject(ctx,id,{verified=false}={}){const s=await ok(ctx.client.from('gare_company_subjects').select('*').eq('company_id',ctx.companyId).eq('id',id).single());if(s.status==='archiviato')fail('Soggetto archiviato: seleziona un operatore corrente');const replaced=s.source_file_id?await ok(ctx.client.from('gare_evidence_files').select('id').eq('previous_id',s.source_file_id).limit(1)):[];const current=s.status==='confermato'&&s.reviewed_by&&s.verified_on&&s.verified_on<=todayRome()&&(!s.expires_on||s.expires_on>=todayRome())&&!replaced.length;if(verified&&!current)fail('Soggetto da verificare o prova sostituita: conferma prima il fascicolo dell’operatore',409);return{...s,current:!!current};}
export const snapshotSubject=s=>({id:s.id,revision:s.revision,name:s.name,tax_id:s.tax_id,kind:s.kind,profile:s.profile,source_file_id:s.source_file_id,verified_on:s.verified_on,expires_on:s.expires_on});
export async function subjectContext(ctx,id,{verified=false}={}){if(!id)return{ctx,subject:null};const subject=await loadSubject(ctx,id,{verified});return{ctx:{...ctx,subject,company:{...ctx.company,profile:subjectProfile(subject)}},subject};}
export function assetBelongsToSubject(asset,subject){
 if(asset.subject_id)return asset.subject_id===subject.id;
 return asset.entity_tax_id?.toLowerCase()===subject.tax_id.toLowerCase();
}
export function dossierCoverage(subject,assets,facts=[],date=todayRome()){
 const available=assets.filter(a=>a.status==='confermato'&&!a.source_replaced&&a.reviewed_by&&a.verified_on<=date&&(!a.expires_on||a.expires_on>=date)&&(!subject||assetBelongsToSubject(a,subject)));
 const profile={...(subject?.kind==='impresa'?Object.fromEntries(facts.filter(f=>f.status==='confermato'&&f.verified_on<=date&&(!f.expires_on||f.expires_on>=date)).map(f=>[f.key,f.value])):{}),...(subject?subjectProfile(subject):{})};
 const groups=[{id:'identity',title:'Identità e contatti',fields:['ragione_sociale','partita_iva','paese','pec','sede'],kinds:['registration']},{id:'signer',title:'Firmatari e poteri',fields:['firmatario'],kinds:['authority']},{id:'qualifications',title:'Qualificazioni e certificazioni',fields:[],kinds:['qualification','certification']},{id:'experience',title:'Lavori eseguiti e CEL',fields:[],kinds:['experience','cel']},{id:'resources',title:'Persone e mezzi',fields:[],kinds:['person','equipment']},{id:'economic',title:'Dati economici e coperture',fields:[],kinds:['economic','insurance']}];
 return groups.map(g=>({...g,missing_fields:g.fields.filter(k=>!profile[k]?.trim()),available_assets:available.filter(a=>g.kinds.includes(a.kind)).map(a=>a.id),note:'La pertinenza e i requisiti applicabili dipendono dalla singola gara; nessuna qualificazione è presunta.'}));
}
