// Local simulation only. Generates drafts; never signs, approves or submits.
import{readFile,writeFile,mkdir}from'node:fs/promises';
import{createHash}from'node:crypto';
import{trialClient}from'./trial-client.mjs';
if(process.env.GARE_COMPLETE_COPY_DEMO!=='1')throw Error('Opt-in della copia dimostrativa richiesto');
const dir='/tmp/eic-gare-demo-complete-20261128';await mkdir(dir,{recursive:true,mode:0o700});
const input=JSON.parse(await readFile(`${dir}/inputs.json`,'utf8'));
const target='a5755b54-7bf7-4f4e-946f-d24a985c98e0';
if(input.clone.id!==target||!input.tender.title.startsWith('COPIA TEST AI REALE'))throw Error('Destinazione diversa dalla copia autorizzata');
const{client,api,ok,trial}=await trialClient();
const subject=await ok(client.from('gare_company_subjects').select('*').eq('id',trial.subjectId).single());
const changes={
 '2- MODULO DOMANDA-DICHIARAZIONI.doc':{inline_6_8:'Comune di Prova',inline_6_9:'Via del Collaudo',inline_6_15:subject.profile.pec,inline_279_0:subject.profile.pec},
 '3 -Integrazione_EDGUE_AcquistinretePA.docx':{inline_4_8:'Comune di Prova',inline_4_9:'Via del Collaudo'},
 '4 -Dichiarazione art 102 DLgs 36_2023.docx':{inline_12_0:'Comune di Prova',inline_13_0:'Via del Collaudo',inline_18_0:subject.profile.pec},
};
const report={target,subjectId:subject.id,scenario:'Solo dati sintetici, impresa singola MICRO, 8 addetti, fatturato 1.200.000 EUR; nessun avvalimento o subappalto. Qualificazione OG1 II puramente dimostrativa, senza prova reale.',documents:[],changes:[]};
async function save(){await writeFile(`${dir}/generation.json`,JSON.stringify(report,null,2),{mode:0o600});}
for(const contract of input.plan.models){
 const source=await ok(client.from('gare_documents').select('*').eq('id',contract.source_document_id).single());
 const reference=input.originalDocuments.find(d=>d.generation_snapshot?.fields&&d.name===`BOZZA_compilata_${contract.name.replace(/\.docx?$/i,'')}.docx`);
 if(!reference)throw Error(`Bozza di riferimento assente: ${contract.name}`);
 if(JSON.stringify(reference.generation_snapshot.fields)!==JSON.stringify(contract.fields))throw Error('Campi differenti dal riferimento verificato');
 const originalContract=await ok(client.from('gare_document_contracts').select('source_sha256').eq('id',reference.template_contract_id).single());
 if(source.tender_id!==input.tender.id||source.sha256!==originalContract.source_sha256)throw Error('Originale diverso nella copia');
 const values={...reference.generation_snapshot.mapping,...changes[contract.name]};
 for(const[key,after]of Object.entries(changes[contract.name]))report.changes.push({contract:contract.id,key,label:contract.fields.find(f=>f.key===key)?.label,before:reference.generation_snapshot.mapping[key],after});
 if(Object.keys(values).length!==contract.fields.length)throw Error('Mappatura non completa');
 const request={contract_id:contract.id,expected_revision:contract.revision,subject_id:subject.id,values,required_fields:reference.generation_snapshot.required_fields,asset_bindings:{},source_bindings:{},category:'amministrativa',signature_required:true,conversion_confirmed:true,confirmed:true};
 await writeFile(`${dir}/fill-${contract.id}.json`,JSON.stringify(request,null,2),{mode:0o600});
 const result=await api('templates','fill',request);if(result.missing_fields.length||!result.preview_available)throw Error(`Anteprima o dati mancanti: ${contract.name}`);
 const document=result.document;
 for(const [name,path,hash]of [[`${contract.id}.docx`,document.storage_path,document.sha256],[`${contract.id}.pdf`,document.preview_path,document.preview_sha256]]){
  const blob=await ok(client.storage.from('gare-private').download(path));const bytes=Buffer.from(await blob.arrayBuffer());if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Impronta generato errata');await writeFile(`${dir}/${name}`,bytes,{mode:0o600});
 }
 report.documents.push({kind:'template',contractId:contract.id,referenceId:reference.id,document,required:request.required_fields.length,missing:result.missing_fields});await save();console.log(JSON.stringify({generated:contract.name,id:document.id,fields:request.required_fields.length,missing:result.missing_fields.length}));
}
const dgue=JSON.parse(await readFile(`${dir}/dgue-preparation.json`,'utf8'));
if(dgue.saved.participation_id!==target||!dgue.check.can_compile||dgue.check.pending)throw Error('Fascicolo DGUE non pronto');
const result=await api('office','case-compile',dgue.payload);const document=result.document;
const blob=await ok(client.storage.from('gare-private').download(document.storage_path));const bytes=Buffer.from(await blob.arrayBuffer());if(createHash('sha256').update(bytes).digest('hex')!==document.sha256)throw Error('Impronta DGUE errata');await writeFile(`${dir}/DGUE_Response_demo.xml`,bytes,{mode:0o600});
report.documents.push({kind:'dgue',document,case:result.case,validation:result.validation});await save();console.log(JSON.stringify({generated:document.name,id:document.id,caseId:result.case?.id,localConsistency:result.validation?.official?.local_consistency,profileConfirmed:result.validation?.official?.european_rules_passed}));
