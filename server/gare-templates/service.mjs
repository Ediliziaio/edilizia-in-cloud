import{assetProofs}from'../gare-preparation/proofs.mjs';
import{missingValue}from'../../src/modules/gare-appalti/dossier/placeholders.js';
import{assetBelongsToSubject,subjectContext,snapshotSubject}from'../gare-office/subjects.mjs';
import { mkdir,readFile,writeFile,rm } from 'node:fs/promises';
import path from 'node:path';
import { createHash,randomUUID } from 'node:crypto';
import { z } from 'zod';
import { runtimeDir } from '../gare-ai/runtime.mjs';
import { safeName } from '../gare-ai/documents.mjs';
import{inspectFile,fillFile,formHelper}from'./engine.mjs';
import{canonicalField}from'../../src/modules/gare-appalti/dossier/field-key.js';
import{formSuggestions,usedFormAssets}from'../gare-preparation/form-data.mjs';
import {normalizeSource} from '../gare-intake/formats.mjs';
import{suggestForm,validateSourceBindings}from'./assistance.mjs';
import { previewTemplate } from './pdf-preview.mjs';
import { publishTemplateDraft } from './publication.mjs';
async function ok(p){const{data,error}=await p;if(error)throw Error(error.message);return data;}
const defaults=(fields,profile)=>Object.fromEntries(fields.map(f=>{
 const key=canonicalField(f)||f.key.toLocaleLowerCase('it').replace(/^azienda[._]/,'');const map={ragione_sociale:profile.ragione_sociale,azienda:profile.ragione_sociale,partita_iva:profile.partita_iva,piva:profile.partita_iva,pec:profile.pec,sede:profile.sede,rappresentante:profile.rappresentante};let value=map[key]||'';
 if(/DATO DIMOSTRATIVO|DA COMPLETARE|DA VERIFICARE/i.test(value))value='';return[f.key,f.supported&&!f.options?.length?value:''];
}));
export function installGareTemplates(middlewares,{auth,service}){
 middlewares.use('/api/gare-templates',async(req,res,next)=>{let dir;
  try{
   if(req.method!=='POST')return next();const ctx=await auth(req);
   let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>100_000)throw Error('Richiesta troppo grande');}const body=JSON.parse(raw);const route=new URL(req.url,'http://127.0.0.1').pathname;
   if(route!=='/preview'&&!['admin','editor'].includes(ctx.role)){const error=Error('Permesso di compilazione richiesto');error.status=403;throw error;}
   dir=path.join(runtimeDir,'templates',randomUUID());await mkdir(dir,{recursive:true});let result;
   if(route==='/preview'){result=await previewTemplate(ctx,body);}
   else if(route==='/suggest'){const input=z.object({contract_id:z.string().uuid(),document_ids:z.array(z.string().uuid()).max(12).default([]),subject_id:z.string().uuid().optional()}).parse(body);const contract=await ok(ctx.client.from('gare_document_contracts').select('*').eq('id',input.contract_id).eq('company_id',ctx.companyId).single());const scoped=await subjectContext(ctx,input.subject_id);result=await suggestForm(scoped.ctx,contract,input.document_ids);}
   else if(route==='/inspect'){
    const input=z.object({participation_id:z.string().uuid(),document_id:z.string().uuid(),subject_id:z.string().uuid().optional()}).parse(body);
    const scoped=await subjectContext(ctx,input.subject_id);const modelCtx=scoped.ctx;const p=await ok(ctx.client.from('gare_participations').select('*').eq('id',input.participation_id).single());
    const doc=await ok(ctx.client.from('gare_documents').select('*').eq('id',input.document_id).eq('company_id',ctx.companyId).eq('tender_id',p.tender_id).eq('category','fonte').single());
    const blob=await ok(ctx.client.storage.from('gare-private').download(doc.storage_path));const buffer=Buffer.from(await blob.arrayBuffer());if(createHash('sha256').update(buffer).digest('hex')!==doc.sha256)throw Error('Hash del modello non coerente');
    if(!await ok(ctx.client.rpc('gare_source_current',{did:doc.id})))throw Error('Fonte o archivio aggiornato: usare il modello corrente');
    const meta=await inspectFile(buffer,doc.name,dir);
    if(meta.format!=='pdf_mapped'&&!meta.fields.some(f=>f.supported))throw Error('Nessun campo supportato: percorso manuale richiesto');
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());const facts=await ok(ctx.client.from('gare_company_facts').select('*').eq('company_id',ctx.companyId).eq('status','confermato').lte('verified_on',today));const valid=Object.fromEntries(facts.filter(f=>(!scoped.subject||scoped.subject.kind==='impresa')&&(!f.expires_on||f.expires_on>=today)).map(f=>[f.key,f.value]));const mapping=defaults(meta.fields,{...modelCtx.company.profile,...valid});for(const field of meta.fields){const key=canonicalField(field)||field.key.toLocaleLowerCase('it').replace(/^azienda[._]/,'');if(field.supported&&!field.options?.length&&valid[key])mapping[field.key]=valid[key].length<=300?valid[key]:'';}
    result=await ok(service.rpc('gare_get_template_contract',{
     p_cid:ctx.companyId,p_actor_id:ctx.userId,p_participation_id:p.id,p_source_id:doc.id,p_source_sha256:doc.sha256,
     p_contract:{format:meta.format,name:doc.name,fields:meta.fields,mapping,constraints:{
      detector_revision:meta.detector_revision||null,manual_choices:meta.manual_choices||0,mapping_confirmed:meta.format!=='pdf_mapped',
      warning:meta.warning||null,converted:!!meta.converted,source_format:meta.source_format||null,pages:meta.pages??null,
      unsupported:meta.fields.filter(f=>!f.supported).map(f=>f.key),preserve_structure:true,subject_id:scoped.subject?.id||null,
     }},
    }));
    if(meta.detector_revision&&result.constraints.detector_revision!==meta.detector_revision){
     const previous=result;const currentMapping=Object.fromEntries(meta.fields.map(f=>[f.key,previous.mapping[f.key]||mapping[f.key]||'']));
     const updated=await ok(service.from('gare_document_contracts').update({fields:meta.fields,mapping:currentMapping,constraints:{...previous.constraints,detector_revision:meta.detector_revision,manual_choices:meta.manual_choices||0,warning:meta.warning},revision:previous.revision+1}).eq('id',previous.id).eq('company_id',ctx.companyId).eq('revision',previous.revision).select().maybeSingle());
     if(!updated)throw Error('Il modello è cambiato durante il riconoscimento: ricarica i campi');result=updated;
    }
    const assets=await assetProofs(ctx,await ok(ctx.client.from('gare_company_assets').select('*').eq('company_id',ctx.companyId)));if((!Object.hasOwn(result.constraints,'subject_id')&&!result.confirmed_by)||(result.constraints.subject_id||null)!==(scoped.subject?.id||null))result={...result,mapping,constraints:{...result.constraints,subject_id:scoped.subject?.id||null,asset_bindings:{},source_bindings:{}}};result={...result,asset_suggestions:formSuggestions(result.fields,scoped.subject?assets.filter(a=>assetBelongsToSubject(a,scoped.subject)):assets),fact_changes:meta.fields.filter(f=>valid[canonicalField(f)||f.key.toLocaleLowerCase('it').replace(/^azienda[._]/,'')]&&result.mapping[f.key]!==mapping[f.key]).map(f=>({field:f.key,previous:result.mapping[f.key]||'',current:mapping[f.key]||'Dato troppo esteso: compilazione manuale'}))};
    if(Object.prototype.hasOwnProperty.call(result.constraints,'asset_bindings'))result.asset_bindings=result.constraints.asset_bindings;
    else{const previous=await ok(ctx.client.from('gare_documents').select('generation_snapshot').eq('template_contract_id',result.id).order('version',{ascending:false}).limit(1));const used=previous[0]?.generation_snapshot?.reusable_assets||[];result.asset_bindings=Object.fromEntries(Object.entries(result.asset_suggestions).map(([key,list])=>[key,list.find(s=>s.value===result.mapping[key]&&used.some(a=>a.id===s.asset_id))?.asset_id]).filter(([,id])=>id));}
   }else if(route==='/source-preview'||route==='/map-fields'){
    const input=z.object({contract_id:z.string().uuid(),page:z.number().int().min(1).max(30).default(1),expected_revision:z.number().int().optional(),fields:z.array(z.object({key:z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/),label:z.string().min(1).max(250),page:z.number().int().min(1).max(30),rect:z.tuple([z.number().finite(),z.number().finite(),z.number().finite(),z.number().finite()]),confirmed_blank:z.literal(true),supported:z.literal(true).default(true),required:z.boolean().default(true),type:z.literal('text').default('text'),max_length:z.number().int().min(1).max(300).default(300)})).max(100).optional(),confirmed:z.boolean().optional()}).parse(body);
    const contract=await ok(ctx.client.from('gare_document_contracts').select('*').eq('id',input.contract_id).eq('company_id',ctx.companyId).single());if(contract.format!=='pdf_mapped')throw Error('Mappatura geometrica disponibile per PDF senza campi canonici');
    const doc=await ok(ctx.client.from('gare_documents').select('*').eq('id',contract.source_document_id).eq('company_id',ctx.companyId).single());const blob=await ok(ctx.client.storage.from('gare-private').download(doc.storage_path));const bytes=Buffer.from(await blob.arrayBuffer());if(createHash('sha256').update(bytes).digest('hex')!==contract.source_sha256)throw Error('Originale della mappatura cambiato');const newer=await ok(ctx.client.from('gare_documents').select('id').eq('previous_id',doc.id).limit(1));if(newer.length)throw Error('Il modello è stato aggiornato: usa la versione corrente');const source=path.join(dir,'mapped.pdf');await writeFile(source,contract.constraints.source_format?(await normalizeSource(bytes,'original'+contract.constraints.source_format,dir)).buffer:bytes);
    if(route==='/source-preview')result=await formHelper({operation:'preview-pdf',source,page:input.page},true);
    else{if(!input.confirmed||!input.fields?.length||input.expected_revision!==contract.revision)throw Error('Confermare la mappatura corrente e almeno un campo');await formHelper({operation:'validate-regions',source,fields:input.fields},true);result=await ok(service.from('gare_document_contracts').update({fields:input.fields,revision:contract.revision+1,confirmed_by:ctx.userId,constraints:{...contract.constraints,mapping_confirmed:true}}).eq('id',contract.id).eq('revision',contract.revision).select().single());await ok(ctx.client.from('gare_documents').update({status:'bozza'}).eq('template_contract_id',contract.id).eq('status','approvato'));}
   }else if(route==='/fill'){
    const input=z.object({contract_id:z.string().uuid(),expected_revision:z.number().int().positive().optional(),values:z.record(z.string().max(300)),asset_bindings:z.record(z.string().uuid()).default({}),source_bindings:z.record(z.object({value:z.string().max(300),citation:z.object({document_id:z.string().uuid(),sha256:z.string().regex(/^[a-f0-9]{64}$/),quote:z.string().min(12).max(800),page:z.number().int().nullable(),section:z.string().max(300)})})).default({}),category:z.enum(['amministrativa','tecnica','economica']),required_fields:z.array(z.string()).max(200),signature_required:z.boolean(),conversion_confirmed:z.boolean().optional(),confirmed:z.literal(true),subject_id:z.string().uuid().optional()}).parse(body);
    const scoped=await subjectContext(ctx,input.subject_id,{verified:true});const contract=await ok(ctx.client.from('gare_document_contracts').select('*').eq('id',input.contract_id).eq('company_id',ctx.companyId).single());
    if(!input.expected_revision||input.expected_revision>contract.revision||input.expected_revision<contract.revision-1){
     throw Object.assign(Error('Modulo aggiornato: riapri i campi e verifica prima di riprovare.'),{status:409});
    }
    const doc=await ok(ctx.client.from('gare_documents').select('*').eq('id',contract.source_document_id).single());
    const newer=await ok(ctx.client.from('gare_documents').select('id').eq('previous_id',doc.id).limit(1));if(newer.length||doc.sha256!==contract.source_sha256||!await ok(ctx.client.rpc('gare_source_current',{did:doc.id})))throw Error('Il modello è stato aggiornato: ispeziona e compila la versione attuale.');
    if(contract.constraints.converted&&!input.conversion_confirmed)throw Error('Confermare il controllo visivo della conversione DOC prima di generare la bozza');
    if(contract.format==='pdf_mapped'&&!contract.constraints.mapping_confirmed)throw Error('Conferma prima le regioni nel pannello di mappatura');
    if(scoped.subject)for(const field of contract.fields){const key=canonicalField(field);const expected=key==='ragione_sociale'?scoped.subject.name:key==='partita_iva'?scoped.subject.tax_id:key==='firmatario'?scoped.subject.profile.firmatario||null:null;if(expected&&input.values[field.key]?.trim()&&input.values[field.key].trim()!==expected.trim())throw Error('Identità del campo diversa dal soggetto selezionato: correggi il fascicolo o scegli l’operatore corretto');}
    const allowed=new Set(contract.fields.filter(f=>f.supported).map(f=>f.key));if(Object.keys(input.values).some(k=>!allowed.has(k))||input.required_fields.some(k=>!contract.fields.some(f=>f.key===k)))throw Error('Campi del contratto non coerenti');
    const blob=await ok(ctx.client.storage.from('gare-private').download(doc.storage_path));const buffer=Buffer.from(await blob.arrayBuffer());if(createHash('sha256').update(buffer).digest('hex')!==doc.sha256)throw Error('Hash del modello non coerente');
    const formSources=await validateSourceBindings(ctx,contract,input.values,input.source_bindings);
    const ext=contract.format.startsWith('docx')?'.docx':'.pdf';const{output,preview}=await fillFile(buffer,contract,input.values,dir);
    const reusableFacts=await ok(ctx.client.from('gare_company_facts').select('id,key,value,revision,expires_on,verified_on').eq('company_id',ctx.companyId).eq('status','confermato').lte('verified_on',new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())));const usedFacts=(!scoped.subject||scoped.subject.kind==='impresa'?reusableFacts:[]).filter(f=>(!f.expires_on||f.expires_on>=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))&&Object.entries(input.values).some(([k,v])=>(canonicalField(contract.fields.find(field=>field.key===k)||{key:k})||k.toLocaleLowerCase('it').replace(/^azienda[._]/,''))===f.key&&v===f.value));
    const profileValues={};for(const field of contract.fields){const key=canonicalField(field);if(!scoped.subject&&key&&ctx.company.profile[key]&&input.values[field.key]===ctx.company.profile[key]&&!usedFacts.some(f=>f.key===key&&f.value===input.values[field.key]))profileValues[key]=input.values[field.key];}
    const assets=await assetProofs(ctx,await ok(ctx.client.from('gare_company_assets').select('*').eq('company_id',ctx.companyId)));const usedAssets=usedFormAssets(contract.fields,input.values,input.asset_bindings,scoped.subject?assets.filter(a=>assetBelongsToSubject(a,scoped.subject)):assets);
    const missing = input.required_fields.filter(key => missingValue(input.values[key]));
    const id = randomUUID();
    const filename = `BOZZA_compilata_${safeName(path.parse(doc.name).name)}${ext}`;
    const storagePath = `${ctx.companyId}/${id}/${filename}`;
    const previewPath = preview ? ext === '.pdf' ? storagePath : `${ctx.companyId}/${id}/anteprima.pdf` : null;
    const contentType = ext === '.pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const hash = bytes => createHash('sha256').update(bytes).digest('hex');
    const files = [{path:storagePath, contents:output, contentType}];
    if (preview && previewPath !== storagePath) {
      files.push({path:previewPath, contents:preview, contentType:'application/pdf'});
    }
    const candidate = {
      id, name:filename, storage_path:storagePath, sha256:hash(output), size_bytes:output.length, category:input.category,
      signature_required:input.signature_required, preview_path:previewPath, preview_sha256:preview ? hash(preview) : null,
      unresolved_fields:missing.length + (preview ? 0 : 1) +
        contract.fields.filter(field => !field.supported && field.required).length + (contract.constraints.manual_choices || 0),
      generation_snapshot:{
        ...(scoped.subject ? {subject_snapshot:snapshotSubject(scoped.subject)} : {}),
        review_flow_version:1, manual_choices:contract.constraints.manual_choices || 0,
        profile_values:profileValues, form_sources:formSources, reusable_assets:usedAssets, reusable_facts:usedFacts,
        fields:contract.fields, mapping:input.values, required_fields:input.required_fields, asset_bindings:input.asset_bindings,
      },
    };
    const {document, reused, contract_revision} = await publishTemplateDraft(
      ctx, service, contract, input.expected_revision, candidate, input.source_bindings, files,
    );
    result = {
      document, contract_revision, missing_fields:missing, preview_available:!!document.preview_path,
      ...(reused ? {reused:true} : {}),
      warning:document.preview_path ? null : 'Anteprima non disponibile. Aprire il file con un editor e caricare una versione revisionata prima dell’approvazione.',
    };
   }else return next();
   res.statusCode=200;res.setHeader('Content-Type','application/json');res.setHeader('Cache-Control','no-store');res.end(JSON.stringify(result));
  }catch(error){res.statusCode=error.status||400;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({error:error instanceof z.ZodError?'Dati di compilazione non validi':error.message}));}
  finally{if(dir)await rm(dir,{recursive:true,force:true});}
 });
}
