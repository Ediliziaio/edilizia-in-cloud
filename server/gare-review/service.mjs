import{missingValue}from'../../src/modules/gare-appalti/dossier/placeholders.js';
import{z}from'zod';import{createHash}from'node:crypto';import{mkdtemp,writeFile,rm}from'node:fs/promises';import{tmpdir}from'node:os';import path from'node:path';
import{ok,stableJson,fail}from'../gare-preparation/data.mjs';import{todayRome}from'../gare-preparation/knowledge.mjs';import{validateXml,VALIDATOR_REVISION}from'../gare-journey/validator.mjs';
const digest=v=>createHash('sha256').update(v).digest('hex');
const REQUEST_AS_OFFER='DGUE_REQUEST_AS_OFFER';
const requestInOffer=(doc,detail)=>detail?.kind==='Request'&&doc.category!=='fonte';
const isOfferDocument=doc=>!['fonte','ricevuta'].includes(doc.category);
export function formReadiness(doc,contract){
 const s=doc.generation_snapshot||{},values=s.mapping||{},fields=s.fields||contract?.fields||[],required=s.required_fields||[],blockers=[],warnings=[];
 for(const key of required){const f=fields.find(f=>f.key===key);if(missingValue(values[key]))blockers.push({code:'MISSING_FIELD',field_key:key,message:`Completa il campo obbligatorio: ${f?.label||key}`});}
 for(const f of fields.filter(f=>f.required&&!f.supported))blockers.push({code:'UNSUPPORTED_FIELD',field_key:f.key,message:`Campo obbligatorio da trattare manualmente: ${f.label}`});
 const manualChoices=s.manual_choices??contract?.constraints?.manual_choices??0;
 if(manualChoices>0)blockers.push({code:'MANUAL_DECLARATIONS',message:`Il modello contiene ${manualChoices} righe con scelte dichiarative SI/NO da compilare e verificare nell’originale. Carica la versione completata per la revisione.`});
 for(const[key,value]of Object.entries(values))if(String(value||'').trim()&&missingValue(value))blockers.push({code:'PLACEHOLDER',field_key:key,message:`Valore ancora da completare nel campo ${key}`});
 if(contract?.format==='pdf_mapped'&&!contract.constraints?.mapping_confirmed)blockers.push({code:'PDF_MAPPING',message:'Conferma la mappatura delle regioni del PDF'});
 if(!doc.preview_path)blockers.push({code:'NO_PREVIEW',message:'Anteprima mancante: genera o carica una versione revisionata con anteprima'});
 const omitted=fields.filter(f=>f.supported&&f.required&&!required.includes(f.key));if(omitted.length)warnings.push(`${omitted.length} campi riconosciuti sono stati resi facoltativi: verifica la scelta nelle istruzioni del modello.`);
 if(!fields.length)warnings.push('File senza contratto dei campi: è necessario il controllo manuale integrale.');
 return{blockers,warnings,required_fields:required.length,completed_fields:required.filter(k=>!missingValue(values[k])).length,manual_values:Object.keys(values).filter(k=>!(s.form_sources||[]).some(x=>x.field_key===k)&&!(s.reusable_facts||[]).some(f=>f.value===values[k])).length};
}
async function blob(ctx,doc){const b=await ok(ctx.client.storage.from('gare-private').download(doc.storage_path));const bytes=Buffer.from(await b.arrayBuffer());if(digest(bytes)!==doc.sha256)fail('Impronta del file non coerente');return bytes;}
async function dependencies(ctx,doc,referenceId){
 const s=doc.generation_snapshot||{},contract=doc.template_contract_id?await ok(ctx.client.from('gare_document_contracts').select('*').eq('id',doc.template_contract_id).eq('company_id',ctx.companyId).single()):null;
 const facts=[];for(const old of s.reusable_facts||[]){const rows=await ok(ctx.client.from('gare_company_facts').select('*').eq('id',old.id).eq('company_id',ctx.companyId));facts.push(rows[0]||{id:old.id,missing:true});}
 const assets=[];for(const old of s.reusable_assets||[]){const rows=await ok(ctx.client.from('gare_company_assets').select('*').eq('id',old.id).eq('company_id',ctx.companyId));assets.push(rows[0]||{id:old.id,missing:true});}
 if(referenceId&&s.source_id&&referenceId!==s.source_id)fail('La bozza è legata alla sua Request originale');const sourceId=s.source_id||referenceId;const source=sourceId?await ok(ctx.client.from('gare_documents').select('id,sha256,archived,tender_id,category').eq('id',sourceId).eq('company_id',ctx.companyId).eq('tender_id',doc.tender_id).eq('category','fonte').single()):null;
 const current=await ok(ctx.client.rpc('gare_source_current',{did:doc.id}));const company=await ok(ctx.client.from('gare_companies').select('profile').eq('id',ctx.companyId).single());
 for(const asset of assets){if(asset.source_file_id){const newer=await ok(ctx.client.from('gare_evidence_files').select('id').eq('company_id',ctx.companyId).eq('previous_id',asset.source_file_id).limit(1));asset.source_replaced=!!newer.length;}}
 const subject=s.subject_snapshot?await ok(ctx.client.from('gare_company_subjects').select('*').eq('id',s.subject_snapshot.id).eq('company_id',ctx.companyId).maybeSingle()):null;const caseData=s.dgue_case_id?await ok(ctx.client.from('gare_dgue_cases').select('revision,subject_revision').eq('id',s.dgue_case_id).eq('company_id',ctx.companyId).maybeSingle()):null;const readings=[];for(const f of s.form_sources||[])readings.push({id:f.document_id,fingerprint:await ok(ctx.client.rpc('gare_reading_fingerprint',{did:f.document_id})),current:await ok(ctx.client.rpc('gare_source_current',{did:f.document_id}))});
 const dep={document_sha256:doc.sha256,category:doc.category,signature_required:doc.signature_required,request_source:source?{id:source.id,sha256:source.sha256}:null,contract_fields:contract?.fields||null,profile_values:s.profile_values||{}};
 return{contract,facts,assets,subject,caseData,source,readings,current,profile:company.profile,dep,hash:digest(stableJson({dep,facts,assets,subject,caseData,source,readings,current,profile:Object.fromEntries(Object.keys(dep.profile_values).map(k=>[k,company.profile[k]])),today:todayRome(),validator:VALIDATOR_REVISION}))};
}
async function checkDocument(ctx,doc,scope){
 const bytes=await blob(ctx,doc),s=doc.generation_snapshot||{},blockers=[],warnings=[];let detail;
 if(!await ok(ctx.client.rpc('gare_subject_current',{did:doc.id})))blockers.push({code:'SUBJECT_CHANGED',message:'Soggetto o fascicolo DGUE cambiato: riconferma i dati e rigenera'});if(!scope.current)blockers.push({code:'HISTORICAL',message:'Versione storica o esclusa: usa il file corrente'});
 if((s.source_id||scope.source)&&(!scope.source||s.source_sha256&&scope.source.sha256!==s.source_sha256||!await ok(ctx.client.rpc('gare_source_current',{did:scope.source.id}))))blockers.push({code:'SOURCE_CHANGED',message:'Modello o Request sostituiti: rigenera il documento'});
 for(const old of s.reusable_facts||[]){const now=scope.facts.find(f=>f.id===old.id);if(!now||now.missing||now.revision!==old.revision||now.status!=='confermato'||now.verified_on>todayRome()||now.expires_on&&now.expires_on<todayRome())blockers.push({code:'FACT_CHANGED',message:`Dato aziendale cambiato, da verificare o scaduto: ${old.key||old.id}`});}
 for(const old of s.reusable_assets||[]){const now=scope.assets.find(a=>a.id===old.id);if(!now||now.missing||now.revision!==old.revision||now.status!=='confermato'||!now.reviewed_by||!now.verified_on||now.verified_on>todayRome()||now.source_replaced||now.expires_on&&now.expires_on<todayRome())blockers.push({code:'ASSET_CHANGED',message:`Scheda aziendale cambiata o scaduta: ${old.title||old.id}`});}
 for(const old of s.form_sources||[]){const now=scope.readings.find(f=>f.id===old.document_id);if(!now?.current||now.fingerprint!==old.reading_fingerprint)blockers.push({code:'READING_CHANGED',field_key:old.field_key,message:'Fonte o testo del campo cambiati: riconferma i valori e rigenera'});}
 if(scope.contract&&stableJson(scope.contract.fields)!==stableJson(s.fields||[]))blockers.push({code:'MAPPING_CHANGED',message:'Mappatura del modello cambiata: genera una nuova bozza'});
 for(const[key,value]of Object.entries(s.profile_values||{}))if(scope.profile[key]!==value)blockers.push({code:'PROFILE_CHANGED',message:`Anagrafica aziendale cambiata: ${key}`});
 if(/\.xml$/i.test(doc.name)){
  const dir=await mkdtemp(path.join(tmpdir(),'gare-validation-'));try{const file=path.join(dir,'document.xml');await writeFile(file,bytes);let requestSource;
   if(scope.source){const sourceDoc=await ok(ctx.client.from('gare_documents').select('*').eq('id',scope.source.id).eq('company_id',ctx.companyId).single());requestSource=path.join(dir,'request.xml');await writeFile(requestSource,await blob(ctx,sourceDoc));}
   detail=await validateXml(file,requestSource);
   if(requestInOffer(doc,detail))blockers.push({code:REQUEST_AS_OFFER,message:'La Request è un originale della procedura. Collega la Request e carica la Response compilata per la revisione.'});
   if(detail.kind==='Response'&&!requestSource)blockers.push({code:'MISSING_REQUEST',message:'Collega la Request originale della procedura per confrontare gara, criteri e lotti'});if(!detail.local_consistency||detail.engine_errors.length||detail.truncated)blockers.push({code:'DGUE_VALIDATION',message:'Il DGUE presenta errori strutturali, di collegamento o di esecuzione dei controlli'});
   if(detail.profile.strict_match&&!detail.european_rules_passed)blockers.push({code:'DGUE_RULES',message:'Correggi le regole Schematron del profilo europeo prima dell’invio alla revisione'});
   if(!detail.european_rules_passed)warnings.push('La compatibilità del profilo della procedura resta da verificare. Il documento può essere revisionato, senza dichiararlo valido per il portale.');warnings.push(...detail.warnings);
  }finally{await rm(dir,{recursive:true,force:true});}
 }else if(doc.template_contract_id){detail=formReadiness(doc,scope.contract);blockers.push(...detail.blockers);warnings.push(...detail.warnings);
  if(doc.preview_path){const b=await ok(ctx.client.storage.from('gare-private').download(doc.preview_path));if(digest(Buffer.from(await b.arrayBuffer()))!==doc.preview_sha256)blockers.push({code:'PREVIEW_HASH',message:'Anteprima non coerente con l’impronta salvata'});}
 }else{detail={kind:'manual'};if(doc.unresolved_fields>0)blockers.push({code:'OPEN_FIELDS',message:`Il file ha ${doc.unresolved_fields} dati ancora da completare`});warnings.push('File inserito manualmente: confronta il contenuto integrale con le istruzioni e le prove.');}
 if(/\.json$/i.test(doc.name)&&s.answers)blockers.push({code:'WORKING_QUESTIONNAIRE',message:'È un questionario di lavoro, non una Response da revisionare: completa e genera l’XML'});
 return{validator_revision:VALIDATOR_REVISION,document_id:doc.id,document_sha256:doc.sha256,blockers,warnings:[...new Set(warnings)],detail,reviewable:blockers.length===0,status:blockers.length?'blocked':warnings.length?'attention':'passed'};
}
async function publishHandoff(service,ctx,input,review){
 const args={
  p_company_id:ctx.companyId,p_actor_id:ctx.userId,p_document_id:input.document_id,
  p_expected_revision:input.expected_revision,p_request_hash:digest(stableJson(input)),p_review:review,
 };
 let result=await service.rpc('gare_publish_review_handoff',args);
 if(review&&result.error&&(!result.error.code||result.status>=500)){
  // A lost response does not tell us whether the transaction committed.
  result=await service.rpc('gare_publish_review_handoff',{...args,p_review:null});
 }
 if(result.error){
  if(result.error.code==='PT403')fail(result.error.message,403);
  if(result.error.code==='PT409')fail(result.error.message,409);
  if(result.error.code&&result.status<500)fail(result.error.message);
 }
 if(!result.data)fail('Esito della consegna da verificare. Riprova o ricarica il documento.',503);
 return result.data;
}
export function installGareReview(middlewares,{auth,service}){
 middlewares.use('/api/gare-review',async(req,res,next)=>{try{
  if(req.method!=='POST')return next();const route=new URL(req.url,'http://127.0.0.1').pathname;if(!['/validate','/handoff','/list'].includes(route))return next();const ctx=await auth(req);let raw='';for await(const b of req){raw+=b;if(raw.length>100000)fail('Richiesta troppo estesa');}const body=JSON.parse(raw);
  if(route==='/list'){
   const input=z.object({participation_id:z.string().uuid()}).parse(body);
   const p=await ok(ctx.client.from('gare_participations').select('id,tender_id').eq('company_id',ctx.companyId).eq('id',input.participation_id).single());
   const docs=await ok(ctx.client.from('gare_documents').select('id,status,category').eq('company_id',ctx.companyId).eq('tender_id',p.tender_id).or(`participation_id.eq.${p.id},category.eq.fonte`));
   const latest=await Promise.all(docs.map(async doc=>{
    const check=await ok(ctx.client.from('gare_review_checks').select('*').eq('company_id',ctx.companyId).eq('document_id',doc.id).order('created_at',{ascending:false}).limit(1).maybeSingle());
    // A newer validation can follow a historical handoff. A stored report
    // still identifies the XML kind because the document bytes are immutable.
    const requestAsOffer=requestInOffer(doc,check?.report?.detail);
    const handedOff=isOfferDocument(doc)&&!requestAsOffer&&(doc.status==='in_verifica'||doc.status==='approvato');
    const currentReport=check&&(!requestAsOffer||check.report.blockers?.some(blocker=>blocker.code===REQUEST_AS_OFFER));
    const[current,checkCurrent]=await Promise.all([handedOff?ok(ctx.client.rpc('gare_review_current',{did:doc.id})):false,currentReport?ok(ctx.client.rpc('gare_review_check_current',{cid:check.id})):false]);
    return{document_id:doc.id,latest:check||null,handoff_current:current,latest_current:checkCurrent};
   }));
   res.setHeader('Cache-Control','no-store');
   res.setHeader('Content-Type','application/json');
   res.end(JSON.stringify(latest));
   return;
  }
  if(!['admin','editor','reviewer'].includes(ctx.role))fail('Permesso operativo richiesto per eseguire i controlli',403);
  const input=z.object({document_id:z.string().uuid(),request_document_id:z.string().uuid().optional(),expected_revision:z.number().int().positive().optional(),preview_confirmed:z.boolean().default(false),declarations_confirmed:z.boolean().default(false),scope_ack:z.boolean().default(false),note:z.string().max(2000).default('')}).parse(body);
  const doc=await ok(ctx.client.from('gare_documents').select('*').eq('id',input.document_id).eq('company_id',ctx.companyId).single());if(!doc.participation_id&&doc.category!=='fonte')fail('File senza fascicolo');
  const handoff=route==='/handoff';
  if(handoff&&(!['admin','editor'].includes(ctx.role)||!isOfferDocument(doc)))fail('La consegna alla revisione richiede un compilatore e una bozza di offerta',403);
  if(handoff&&!input.expected_revision)fail('Ricarica il documento prima di consegnarlo',409);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Content-Type','application/json');
  if(handoff&&doc.revision!==input.expected_revision){
   res.end(JSON.stringify(await publishHandoff(service,ctx,input,null)));
   return;
  }
  const scope=await dependencies(ctx,doc,input.request_document_id),report=await checkDocument(ctx,doc,scope);
  if((await dependencies(ctx,doc,input.request_document_id)).hash!==scope.hash)fail('Dati o fonti cambiati durante il controllo: ripeti la verifica',409);
  const fields={dependency_snapshot:scope.dep,report,preview_confirmed:input.preview_confirmed,declarations_confirmed:input.declarations_confirmed,scope_ack:input.scope_ack,note:input.note};
  if(handoff){
   if(!input.preview_confirmed||!input.declarations_confirmed||input.note.trim().length<10)fail('Conferma lettura, dati e nota di consegna');
   if(report.warnings.length&&!input.scope_ack)fail('Riconferma gli aspetti ancora da verificare');
   if(!report.reviewable){res.statusCode=422;res.end(JSON.stringify({error:'Completa i punti aperti prima di inviare alla revisione',report}));return;}
   res.end(JSON.stringify(await publishHandoff(service,ctx,input,fields)));
   return;
  }
  const hash=digest(stableJson({scope:scope.hash,purpose:route,input:null}));
  const check=await ok(service.from('gare_review_checks').insert({...fields,company_id:ctx.companyId,document_id:doc.id,document_sha256:doc.sha256,created_by:ctx.userId,purpose:'validation',validator_revision:VALIDATOR_REVISION,status:report.status,reviewable:report.reviewable,request_hash:hash}).select().single());
  await ok(service.from('gare_audit').insert({company_id:ctx.companyId,actor:ctx.userId,entity_type:'gare_review_checks',entity_id:check.id,action:'INSERT',details:{source_document_id:doc.id,scope:'Validazione locale',after:{document_id:doc.id,purpose:check.purpose,status:check.status}}}));
  res.end(JSON.stringify({check,report,document:doc}));
 }catch(e){res.statusCode=e.status||400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:e instanceof z.ZodError?'Dati del controllo non validi':e.message}));}});
}
