import type { SupabaseClient } from '@supabase/supabase-js';
import type { GareDocument, GareExport, Workspace } from './types';
import { safeFilename, sha256 } from './domain';

const tableMap = { companyAssets:'gare_company_assets', journeys:'gare_journeys',companyFacts:'gare_company_facts',communications:'gare_communications',technicalLibrary:'gare_technical_library',submissionLots:'gare_submission_lots', technicalCriteria:'gare_technical_criteria',evidenceFiles:'gare_evidence_files', tenders:'gare_tenders', lots:'gare_lots', participations:'gare_participations', evidence:'gare_evidence', documents:'gare_documents', requirements:'gare_requirements', tasks:'gare_tasks', exports:'gare_exports', submissions:'gare_submissions', participationLots:'gare_participation_lots', audit:'gare_audit',documentRequests:'gare_document_requests',drafts:'gare_ai_drafts',economicScenarios:'gare_economic_scenarios',savedSearches:'gare_saved_searches',preferences:'gare_tender_preferences' } as const;
type UploadTable = 'documents' | 'evidenceFiles';
const describeError = (error: unknown) => typeof error === 'object' && error && 'message' in error ? String(error.message) : String(error);

const detailOnly = new Set(['exports','drafts','economicScenarios','audit','technicalLibrary']);
export class GareApi {
 constructor(public client:SupabaseClient,public companyId:string) {}
 async workspace():Promise<Workspace> {
  const [base,detail]=await Promise.all([this.workspacePart(false),this.workspacePart(true)]);
  return {...base,...detail} as Workspace;
 }
 async workspacePart(detail:boolean):Promise<Partial<Workspace>> {
  const entries=await Promise.all(Object.entries(tableMap).filter(([key])=>detailOnly.has(key)===detail).map(async([key,table])=>{
   const collected:unknown[]=[];
   for(let offset=0;offset<50_000;offset+=1000){
    let query=this.client.from(table).select('*').eq('company_id',this.companyId);
    if(key==='audit')query=query.order('created_at',{ascending:false}).limit(100);
    else if(key==='participationLots')query=query.order('participation_id').order('lot_id').range(offset,offset+999);
    else query=query.order('id').range(offset,offset+999);
    const {data,error}=await query;if(error)throw error;collected.push(...(data??[]));
    if(key==='audit'||(data?.length??0)<1000)return [key,collected] as const;
   }
   throw new Error('Archivio molto esteso: è necessario restringere la consultazione. Nessun risultato parziale viene mostrato.');
  }));
  const workspace=Object.fromEntries(entries) as unknown as Workspace;
  if(detail)return workspace;
  const replaced=new Set(workspace.evidenceFiles.map(f=>f.previous_id).filter(Boolean));workspace.companyAssets=workspace.companyAssets?.map(a=>({...a,source_replaced:!!a.source_file_id&&replaced.has(a.source_file_id)}));return workspace;
 }
 async insert(table:keyof typeof tableMap,payload:Record<string,unknown>) {
  const {data,error}=await this.client.from(tableMap[table]).insert({...payload,company_id:this.companyId}).select().single();
  if(error) throw error; return data;
 }
 async update(table:keyof typeof tableMap,id:string,payload:Record<string,unknown>,revision?:number) {
  let q=this.client.from(tableMap[table]).update(payload).eq('company_id',this.companyId).eq('id',id);
  if(revision!==undefined) q=q.eq('revision',revision);
  const {data,error}=await q.select().maybeSingle();
  if(error)throw error;
  if(!data)throw new Error('Questo elemento è cambiato oppure non è modificabile. Ricarica i dati prima di riprovare.');
  return data;
 }
 async blockers(id:string):Promise<string[]> {
  const {data,error}=await this.client.rpc('gare_blockers',{pid:id});
  if(error)throw error;
  if(!Array.isArray(data)||data.some(v=>typeof v!=='string'))throw Error('Controlli della gara incompleti. Riprova.');
  return data;
 }
 async tool<T>(action:'terms'|'ted-search',payload:Record<string,unknown>):Promise<T>{
  const {data,error}=await this.client.functions.invoke('gare-pilot-tools',{body:{...payload,action}});
  if(error||!data){
   const details=await error?.context?.json?.().catch(():null=>null);
   throw Error(details?.error||'Servizio di ricerca non disponibile. Riprova.');
  }
  return data as T;
 }
 async ai<T>(endpoint:string,body?:Record<string,unknown>):Promise<T>{return this.local<T>('ai',endpoint,body);}
 async local<T>(service:'ai'|'templates'|'sources'|'journey'|'preparation'|'intake'|'review'|'office',endpoint:string,body?:Record<string,unknown>):Promise<T>{
  const long=(service==='intake'&&['read','import'].includes(endpoint))||(service==='preparation'&&['start','resume','extract-company','review-draft','technical-draft'].includes(endpoint))||(service==='ai'&&['jobs','retry'].includes(endpoint));const{data,error}=long?await this.client.auth.refreshSession():await this.client.auth.getSession();if(error)throw error;if(!data.session)throw new Error('Sessione scaduta.');
  const response=await fetch(`/api/gare/${service}/${endpoint}`,{method:body?'POST':'GET',headers:{Authorization:`Bearer ${data.session.access_token}`,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  const result=await response.json().catch((): null => null);if(!response.ok||result===null)throw new Error(result?.error||'Elaborazioni Gare indisponibili');
  if(service==='office'&&endpoint==='plan'){
   const lists=['subjects','models','cases','source_coverage','updates','blockers','measurements'];
   if(!body?.participation_id||result.participation?.id!==body.participation_id||
    result.participation.company_id!==this.companyId||lists.some(key=>!Array.isArray(result[key])))
    throw Error('Piano della gara incompleto o non aggiornato. Ricarica i controlli.');
  }
  if(service==='review'&&endpoint==='list'&&!Array.isArray(result))throw Error('Elenco delle revisioni non disponibile.');
  return result;
 }
 async startParticipation(tenderId:string,lotIds:string[],responsible:string,reason:string) {
  const {data,error}=await this.client.rpc('gare_start_participation',{tender: tenderId,lot_ids:lotIds,owner_name:responsible,reason});
  if(error)throw error;return data as string;
 }
 private async existingUpload(table:UploadTable,payload:Record<string,unknown>,hash:string) {
  let query=this.client.from(tableMap[table]).select('*').eq('company_id',this.companyId);
  const scope=table==='documents'?['tender_id','category','participation_id','lot_id']:['evidence_id'];
  if(payload.previous_id)query=query.eq('previous_id',payload.previous_id);
  else {
   query=query.eq('sha256',hash);
   for(const key of scope)query=payload[key]==null?query.is(key,null):query.eq(key,payload[key]);
  }
  const {data,error}=await query.order('version',{ascending:false}).limit(1);
  if(error)throw new Error(error.message,{cause:error});
  const existing=data?.[0];
  if(!existing)return null;
  if(payload.previous_id&&(existing.sha256!==hash||existing.version!==(payload.version??1)||scope.some(key=>(payload[key]??null)!==(existing[key]??null)))) {
   throw new Error('È già stata registrata una nuova versione. Ricarica i dati e usa la versione corrente per riprovare con questo file.');
  }
  const {data:newer,error:nextError}=await this.client.from(tableMap[table]).select('id').eq('company_id',this.companyId).eq('previous_id',existing.id).limit(1);
  if(nextError)throw new Error(nextError.message,{cause:nextError});
  if(newer?.length) {
   if(table==='documents'||payload.previous_id)throw new Error('Il file corrisponde a una versione storica. Apri il documento corrente e usa Carica nuova versione.');
   return null;
  }
  if(table==='documents'&&existing.archived)throw new Error('Questo file è già conservato tra gli esclusi. Apri Storico e scegli Carica nuova versione per riutilizzarlo con una nuova revisione.');
  if(table==='documents'&&['document_kind','mandatory','signature_required','signature_declared'].some(key=>payload[key]!==undefined&&payload[key]!==existing[key])) {
   throw new Error('File già acquisito con dati diversi. Usa Nuova versione per revisionare tipo, obblighi o firma dichiarata.');
  }
  return existing;
 }
 /** Il pilota nasce «solo bozze»: la funzione esiste solo dopo la migrazione che accende la consegna. */
 async consegnaAttiva():Promise<boolean>{
  try{const {data,error}=await this.client.rpc('gare_consegna_attiva');return !error&&data===true;}catch{return false;}
 }
 private async uploadPath(table:UploadTable,previousId:unknown,id:string,hash:string) {
  const prefix=`${this.companyId}/upload-${table}/`;
  let family=id;
  if(previousId) {
   const {data:previous,error}=await this.client.from(tableMap[table]).select('id,storage_path').eq('company_id',this.companyId).eq('id',previousId).single();
   if(error)throw new Error(error.message,{cause:error});
   const previousFamily=previous.storage_path.startsWith(prefix)?previous.storage_path.slice(prefix.length).split('/')[0]:'';
   family=/^[a-f0-9-]{36}$/.test(previousFamily)?previousFamily:previous.id;
  }
  const base=`${prefix}${family}/${hash}/`;
  const {data,error}=await this.client.from(tableMap[table]).select('id,storage_path').eq('company_id',this.companyId)
   .like('storage_path',`${base}%`).order('storage_path',{ascending:false}).limit(1);
  if(error)throw new Error(error.message,{cause:error});
  const latest=data?.[0];
  if(latest?.id===id)return latest.storage_path;
  // A historical record can already own these bytes. A staged candidate has no
  // record and remains at the same next path after refreshing the version.
  const previousOccurrence=latest?latest.storage_path.slice(base.length).split('/')[0]:null;
  if(previousOccurrence!==null&&!/^\d{8}$/.test(previousOccurrence))throw new Error('Percorso dell’originale conservato non coerente.');
  const occurrence=previousOccurrence===null?0:Number(previousOccurrence)+1;
  return `${base}${String(occurrence).padStart(8,'0')}/originale`;
 }
 async upload(file:File,payload:Record<string,unknown>,table:UploadTable='documents') {
  const max=table==='documents'&&payload.category==='fonte'?50:20;
  if(file.size<1||file.size>max*1024*1024) throw new Error(`Il file deve essere compreso tra 1 byte e ${max} MB.`);
  const content=await file.arrayBuffer();const hash=await sha256(content);
  const existing=await this.existingUpload(table,payload,hash);
  if(existing)return existing;

  // The record is scoped to its version. The object follows the bytes so the
  // same file can be retried from the current version after a conflict.
  const scope=table==='documents'?[payload.tender_id,payload.category,payload.participation_id??null,payload.lot_id??null]:[payload.evidence_id];
  const key=await sha256(new TextEncoder().encode(JSON.stringify([this.companyId,table,scope,payload.previous_id??null,payload.version??1,hash])).buffer);
  const id=`${key.slice(0,8)}-${key.slice(8,12)}-8${key.slice(13,16)}-8${key.slice(17,20)}-${key.slice(20,32)}`;
  const storage_path=await this.uploadPath(table,payload.previous_id,id,hash);
  const bucket=this.client.storage.from('gare-private');
  const {error}=await bucket.upload(storage_path,content,{contentType:file.type||'application/octet-stream',upsert:false});
  if(error) {
   const {data}=await bucket.download(storage_path);
   if(!data)throw new Error(`Caricamento interrotto. Riprova con lo stesso file. ${describeError(error)}`, {cause:error});
   if(await sha256(await data.arrayBuffer())!==hash)throw new Error('Il file conservato ha un’impronta diversa. Caricamento interrotto.');
  }
  try {
   return await this.insert(table,{...payload,id,name:file.name,storage_path,sha256:hash,size_bytes:file.size});
  } catch(error) {
   const committed=await this.existingUpload(table,payload,hash);
   if(committed)return committed;
   throw new Error(`Metadati da confermare. L’originale resta conservato. Riprova con lo stesso file. ${describeError(error)}`, {cause:error});
  }
 }
 async blob(document:Pick<GareDocument,'storage_path'|'sha256'>) {
  const {data,error}=await this.client.storage.from('gare-private').download(document.storage_path);
  if(error)throw error;
  if(await sha256(await data.arrayBuffer())!==document.sha256) throw new Error('Hash del file diverso dall’originale. Esportazione interrotta.');
  return data;
 }
 async buildExport(participationId:string,draft:boolean) {
  const exported=await this.insert('exports',{participation_id:participationId,draft}) as GareExport;
  return this.exportBlob(exported);
 }
 async exportBlob(exported:GareExport) {
  const {default:JSZip}=await import('jszip');
  const zip=new JSZip();
  const docs=exported.manifest.documents;
  for(const doc of docs) {
   const blob=await this.blob(doc);
   zip.file(`${doc.category}/${doc.id.slice(0,8)}_v${doc.version}_${safeFilename(doc.name)}`,await blob.arrayBuffer());
  }
  for(const file of exported.manifest.evidence_files||[]){const blob=await this.blob(file);zip.file(`prove_impresa/${file.id.slice(0,8)}_v${file.version}_${safeFilename(file.name)}`,await blob.arrayBuffer());}
  zip.file('manifest.json',JSON.stringify({...exported.manifest,export_id:exported.id,created_at:exported.created_at},null,2));
  const escape=(s:string)=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
  zip.file('INDICE.html',`<!doctype html><html lang="it"><meta charset="utf-8"><title>Indice fascicolo</title><body><h1>${exported.draft?'BOZZA — ':''}${escape(exported.manifest.tender.title)}</h1><p>Pacchetto interno. L’esportazione non costituisce presentazione sul portale.</p><p>ID ${exported.id} · ${escape(exported.created_at)}</p><ul>${docs.map(d=>`<li>${escape(d.category)} · ${escape(d.name)} · versione ${d.version} · ${escape(d.status)} · SHA-256 ${d.sha256}</li>`).join('')}</ul></body></html>`);
  return {blob:await zip.generateAsync({type:'blob',compression:'DEFLATE'}),name:`${exported.draft?'BOZZA_':''}Fascicolo_${exported.id.slice(0,8)}.zip`,exported};
 }
}
export function downloadBlob(blob:Blob,name:string) {
 const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=safeFilename(name);a.click();setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
