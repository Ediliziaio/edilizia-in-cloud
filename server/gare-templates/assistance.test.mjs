import test from'node:test';import assert from'node:assert/strict';import{createHash}from'node:crypto';import{canonicalField}from'../../src/modules/gare-appalti/dossier/field-key.js';import{READER_REVISION}from'../gare-ai/extract.mjs';import{dossierProposals,groundedFormProposals,procurementField,suggestForm,validateSourceBindings}from'./assistance.mjs';
const fields=[{key:'piva',label:'Partita IVA',supported:true},{key:'cig',label:'CIG',supported:true},{key:'declaration',label:'Dichiara assenza di cause di esclusione',supported:true},{key:'soa',label:'Categoria SOA',supported:true},{key:'check',label:'CIG',supported:true,options:['true','false']}];
test('Moduli: solo dati della procedura riconosciuti, mai dichiarazioni o dati di un altro operatore',()=>{assert.equal(procurementField(fields[0]),false);assert.equal(procurementField(fields[1]),true);assert.equal(procurementField(fields[2]),false);assert.equal(procurementField(fields[4]),false);const fact={id:'fact',key:'partita_iva',value:'IT-QA',status:'confermato',revision:1,verified_on:'2026-01-01'};const asset={id:'asset',entity_name:'Altra impresa',entity_tax_id:'OTHER',kind:'qualification',title:'Altra attestazione',revision:1,status:'confermato',reviewed_by:'reviewer',verified_on:'2026-01-01',data:{category:'OG1'}};const list=dossierProposals(fields,[fact],[asset],{partita_iva:'IT-QA',ragione_sociale:'Impresa QA'});assert.deepEqual(list.map(v=>v.field_key),['piva']);assert.equal(dossierProposals(fields,[{...fact,expires_on:'2026-01-02'}],[],{}).length,0);});
test('Moduli: proposte AI ammesse soltanto se valore ed estratto sono riscontrati nella fonte',()=>{const documents=[{id:'source',name:'Disciplinare',sha256:'abc',version:1}],pages=[{document_id:'source',page:1,section:'Pagina 1',text:'CIG della procedura QA12345678. Non compilare le dichiarazioni.'}],proposal={field_key:'cig',value:'QA12345678',citation:{document_id:'source',page:1,section:'Pagina 1',quote:'CIG della procedura QA12345678.'}};const valid=groundedFormProposals(fields,[proposal],pages,documents);assert.equal(valid.accepted.length,1);assert.equal(valid.accepted[0].citation.grounded,true);assert.equal(groundedFormProposals(fields,[{...proposal,value:'FAKE'}],pages,documents).accepted.length,0);assert.equal(groundedFormProposals(fields,[{...proposal,field_key:'declaration'}],pages,documents).accepted.length,0);assert.equal(groundedFormProposals(fields,[{...proposal,field_key:'piva'}],pages,documents).accepted.length,0);});

test('Moduli reali: etichette comuni riconosciute senza confondere il codice fiscale di una persona',()=>{assert.equal(canonicalField({key:'cell_12',label:'dell’impresa()'}),'ragione_sociale');assert.equal(canonicalField({key:'cell_26',label:'partita IVA n.'}),'partita_iva');assert.equal(canonicalField({key:'cell_4',label:'codice fiscale n.'}),null);assert.equal(canonicalField({key:'codice_fiscale',label:'Codice fiscale'}),null);assert.equal(canonicalField({key:'codice_fiscale_impresa'}),'codice_fiscale');});

test('Moduli: una scheda assegnata a un altro soggetto non diventa una proposta per partita IVA condivisa',async()=>{
 const subject={id:'selected',name:'Impresa test',tax_id:'IT-QA',profile:{},current:true,verified_on:'2026-01-01'};
 const common={kind:'qualification',title:'Attestazione',entity_tax_id:'IT-QA',entity_name:'Impresa test',status:'confermato',reviewed_by:'reviewer',verified_on:'2026-01-01',revision:1,data:{category:'OG1'}};
 const tables={gare_company_facts:[],gare_evidence_files:[],gare_company_assets:[
  {...common,id:'own',subject_id:'selected'},
  {...common,id:'other',subject_id:'different',data:{category:'OG3'}},
  {...common,id:'legacy'},
 ]};
 const client={
  rpc:async()=>({data:true}),
  from(table){
   const query={select:()=>query,eq:()=>query,not:()=>query,order:()=>query,range:()=>query,
    single:async()=>({data:{tender_id:'tender'}}),then:resolve=>resolve({data:tables[table]})};
   return query;
  },
 };
 const ctx={client,companyId:'company',company:{profile:{partita_iva:subject.tax_id}},subject};
 const result=await suggestForm(ctx,{participation_id:'participation',source_document_id:'template',fields:[fields[3]]},[]);
 assert.deepEqual(result.proposals.map(proposal=>proposal.asset_id),['own','legacy']);
});

test('Moduli: la citazione Word salva l’unità e il digest del paragrafo scelto',async()=>{
 const value='QA12345678',quote=`CIG della procedura ${value}.`;
 const doc={id:'source',tender_id:'tender',sha256:'a'.repeat(64),name:'Disciplinare.docx',version:1};
 const paragraphs=[
  {document_id:doc.id,page:null,section:'Paragrafo 1',text:`Premessa. ${quote}`},
  {document_id:doc.id,page:null,section:'Paragrafo 4',text:`Dati identificativi della gara. ${quote}`},
 ];
 const tables={gare_documents:doc,gare_participations:{tender_id:doc.tender_id}};
 const reading={coverage:{reader_revision:READER_REVISION,status:'complete',partial:false},pages:paragraphs};
 const client={
  rpc:async(name)=>({data:name==='gare_reading_fingerprint'?'reading-digest':true}),
  from(table){
   const query={select:()=>query,eq:()=>query,order:()=>query,range:()=>query,single:async()=>({data:tables[table]}),
    maybeSingle:async()=>({data:reading}),then:resolve=>resolve({data:[]})};
   return query;
  },
 };
 const input={field_key:'cig',value,citation:{document_id:doc.id,page:null,section:'Paragrafo 4',quote}};
 const grounded=groundedFormProposals(fields,[input],paragraphs,[doc]).accepted[0];
 assert.equal(grounded.citation.section,'Paragrafo 4');
 const ctx={client,companyId:'company'};
 const contract={participation_id:'participation',fields};
 const [binding]=await validateSourceBindings(ctx,contract,{cig:value},{cig:grounded});
 assert.equal(binding.unit_key,'s:2');
 assert.equal(binding.extracted_sha256,createHash('sha256').update(paragraphs[1].text).digest('hex'));
 await assert.rejects(validateSourceBindings(ctx,contract,{cig:value},{cig:{...grounded,citation:{...grounded.citation,section:'Paragrafo 10'}}}),/non riscontrato/);
});
