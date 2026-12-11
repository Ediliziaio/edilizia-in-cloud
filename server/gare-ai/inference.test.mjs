import test from 'node:test';import assert from 'node:assert/strict';
import { groundCitation,groundResult,missingMarkers,retrieve } from './inference.mjs';
const id='11111111-1111-4111-8111-111111111111';const docs=[{id,sha256:'a'.repeat(64),version:2,name:'Disciplinare.pdf'}];const pages=[{document_id:id,page:4,section:'Punto 3',text:'Il sopralluogo è obbligatorio. La richiesta va inviata entro il 20 novembre 2026.'},{document_id:id,page:8,section:'Criteri',text:'La relazione tecnica deve seguire i criteri A e B.'}];
test('una citazione inventata non può essere importata',()=>assert.equal(groundCitation({document_id:id,page:4,section:'',quote:'La certificazione ISO 9001 è obbligatoria'},pages,docs).grounded,false));
test('un ID di documento di un altro contesto non viene accettato',()=>assert.equal(groundCitation({document_id:'other',page:4,section:'',quote:'Il sopralluogo è obbligatorio.'},pages,docs).grounded,false));
test('il riferimento di pagina viene ricavato dalla corrispondenza reale',()=>{const c=groundCitation({document_id:id,page:99,section:'inventata',quote:'Il sopralluogo è obbligatorio.'},pages,docs);assert.equal(c.grounded,true);assert.equal(c.page,4);assert.equal(c.version,2);assert.equal(c.section,'Punto 3');});
test('una citazione Word conserva il paragrafo riconosciuto e non inventa una pagina',()=>{
 const quote='Il sopralluogo è obbligatorio.';
 const wordPages=[{document_id:id,page:null,section:'Paragrafo 1',text:quote},{document_id:id,page:null,section:'Paragrafo 4',text:quote}];
 const cited=groundCitation({document_id:id,page:99,section:'Paragrafo 4',quote},wordPages,docs);
 assert.equal(cited.grounded,true);
 assert.equal(cited.page,null);
 assert.equal(cited.section,'Paragrafo 4');
});
test('una citazione senza numero di pagina privilegia la sezione riscontrata',()=>{
 const quote='Il sopralluogo è obbligatorio.';
 const extracted=[
  {document_id:id,page:null,section:'Testo introduttivo',text:quote},
  {document_id:id,page:4,section:'Obblighi di partecipazione',text:quote},
 ];
 const cited=groundCitation({document_id:id,page:null,section:'Obblighi di partecipazione',quote},extracted,docs);
 assert.equal(cited.grounded,true);
 assert.equal(cited.page,4);
 assert.equal(cited.section,'Obblighi di partecipazione');
});
test('estratti troppo corti non costituiscono prova',()=>assert.equal(groundCitation({document_id:id,page:4,section:'',quote:'Il'},pages,docs).grounded,false));
test('segnaposto di fatti mancanti e impegni restano bloccanti',()=>assert.deepEqual(missingMarkers('[DA COMPLETARE: fatturato] testo [DA APPROVARE: nuovo personale] [DA COMPLETARE: fatturato]'),['[DA COMPLETARE: fatturato]','[DA APPROVARE: nuovo personale]']));
test('la ricerca privilegia i passaggi pertinenti alla domanda',()=>assert.equal(retrieve(pages,'Quali criteri della relazione tecnica?',100)[0].page,8));

test('date e ore sono ricavate dall’estratto e non dalla scheda gestionale',async()=>{
 const{criticalValues,groundResult}=await import('./inference.mjs');assert.deepEqual(criticalValues('Il termine è il 12 dicembre 2026, ore 12:30 Europe/Rome.'),{dates:['2026-12-12'],times:['12:30']});
 const text='La scadenza di presentazione è il 12 dicembre 2026.';const result=groundResult('analizza',{requirements:[],required_documents:[],deadlines:[{date:'2026-12-01',time:'12:00',citation:{document_id:id,page:1,quote:text}}]},[{document_id:id,page:1,text}],docs);
 assert.equal(result.deadlines[0].date,'2026-12-12');assert.equal(result.deadlines[0].time,null);assert.equal(result.deadlines[0].validation_notes.length,2);
});
test('date impossibili o più termini non diventano una scadenza unica',async()=>{const{criticalValues,groundResult}=await import('./inference.mjs');assert.deepEqual(criticalValues('31 febbraio 2026').dates,[]);const text='Termine modificato dal 12 dicembre 2026 al 18 dicembre 2026.';const r=groundResult('analizza',{requirements:[],required_documents:[],deadlines:[{date:'2026-12-18',time:null,citation:{document_id:id,page:1,quote:text}}]},[{document_id:id,page:1,text}],docs);assert.equal(r.deadlines[0].date,null);});
test('un singolo estratto non verifica una differenza fra due versioni',async()=>{const{groundResult}=await import('./inference.mjs');const r=groundResult('confronta',{changes:[{description:'Differenza non dimostrata',impact:'Da verificare',before_citation:{document_id:id,page:4,quote:'Il sopralluogo è obbligatorio.'},after_citation:null,citation:{document_id:id,page:4,quote:'Il sopralluogo è obbligatorio.'}}]},pages,docs);assert.equal(r.changes[0].comparison_verified,false);});
test('l’AI non associa automaticamente una prova generica al requisito',async()=>{const{groundResult}=await import('./inference.mjs');const r=groundResult('analizza',{requirements:[{evidence_id:'proof',citation:{document_id:id,page:4,quote:'Il sopralluogo è obbligatorio.'}}],required_documents:[],deadlines:[]},pages,docs,[{id:'proof'}]);assert.equal(r.requirements[0].evidence_id,null);assert.equal(r.requirements[0].suggested_evidence_id,'proof');});

test('uno scostamento UTC non viene scambiato per ora di presentazione',async()=>{const{criticalValues}=await import('./inference.mjs');assert.deepEqual(criticalValues('20 dicembre 2026, ore 12:30 (UTC+01:00)').times,['12:30']);});
test('contesti oltre la finestra verificata vengono rifiutati prima dell’inferenza',async()=>{const{infer}=await import('./inference.mjs');await assert.rejects(infer('rispondi','x'.repeat(20001),'domanda'),/Contesto troppo esteso/);});

test('una citazione negativa non diventa un obbligo positivo',async()=>{const{groundResult,excludesObligation}=await import('./inference.mjs');const quote="Non sono richieste un’offerta tecnica ed economica in questa fase.";const r=groundResult('analizza',{requirements:[{description:'Offerta tecnica ed economica',mandatory:true,citation:{document_id:id,page:1,quote}}],required_documents:[],deadlines:[]},[{document_id:id,page:1,text:quote}],docs);assert.equal(r.requirements.length,0);assert.match(r.risks[0],/esclusa/);assert.equal(excludesObligation('Importo non inferiore a 100.000 euro'),false);assert.equal(excludesObligation('Non è richiesta la garanzia provvisoria'),true);});

test('il budget della risposta include pagina, sezione e identificativi, anche in modalità rapida',async()=>{
 const{retrieveContext,contextText,contextLimit}=await import('./inference.mjs');const source=Array.from({length:38},(_,i)=>({document_id:'a'.repeat(36),version:1,page:i+1,section:'Pagina '+(i+1),text:('Termine presentazione offerte. ').repeat(160)}));const metadata='Dati gestionali: '+('x'.repeat(3000));const selected=retrieveContext(source,'Termine presentazione',contextLimit(false)-metadata.length-1);assert.ok(selected.length);assert.ok((metadata+'\n'+contextText(selected)).length<=contextLimit(false));assert.equal(selected[0].document_id,source[0].document_id);
});
test('il budget non produce segmenti vuoti né rimuove i riferimenti delle fonti',async()=>{
 const{retrieveContext,contextText}=await import('./inference.mjs');const source=[{document_id:'originale',version:3,page:7,section:'Titolo molto lungo '.repeat(80),text:'Testo originale non inventato'}];assert.deepEqual(retrieveContext(source,'testo',100),[]);const selected=retrieveContext(source,'testo',2000);assert.ok(contextText(selected).length<=2000);assert.equal(selected[0].page,7);assert.ok(selected[0].text.length);
});

test('la ricerca distingue una scadenza esplicita dai riferimenti generici alla piattaforma',async()=>{
 const{retrieveContext}=await import('./inference.mjs');const question='Qual è il termine ultimo per la presentazione delle offerte? Riporta la data e l’orario esatti presenti nel disciplinare e cita la fonte.';const source=[{document_id:'originale',version:1,page:1,section:'Pagina 1',text:'Oggetto dei lavori. '.repeat(130)+'Scadenza offerte: 16/11/2026 alle ore 10:00. '+ 'Istruzioni della procedura. '.repeat(50)},{document_id:'originale',version:1,page:2,section:'Pagina 2',text:('La piattaforma è accessibile fino al termine di presentazione delle offerte. La data e l’orario sono nel disciplinare. ').repeat(30)}];const selected=retrieveContext(source,question,4500);assert.ok(selected.some(p=>p.page===1&&p.text.includes('Scadenza offerte: 16/11/2026 alle ore 10:00.')));
});

test('la sintesi operativa distribuisce il contesto tra gli atti senza perdere i riferimenti', async () => {
 const { operationalPassages, contextText } = await import('./inference.mjs');
 const originals = [
  { id: 'dis', document_kind: 'disciplinare' },
  { id: 'ban', document_kind: 'bando' },
  { id: 'clar', document_kind: 'rettifica' },
  { id: 'extra', document_kind: 'allegato' },
 ];
 const pages = originals.slice(0,3).map((doc, index) => ({
  document_id: doc.id, version: 2, page: index + 1, section: 'Condizioni',
  text: 'Termine di presentazione delle offerte e requisiti di partecipazione. '.repeat(200),
 }));
 const selected = operationalPassages(pages, originals, 4000);
 assert.ok(contextText(selected).length <= 4000);
 assert.deepEqual(selected.map(p => [p.document_id, p.page, p.version]), [['dis',1,2],['ban',2,2],['clar',3,2]]);
});


test('punteggi e limiti assenti restano vuoti senza interrompere una sintesi operativa',async()=>{
 const{validateInferenceResult}=await import('./inference.mjs');
 const result=validateInferenceResult('analisi_operativa',{summary:'Dati da verificare',requirements:[],required_documents:[],deadlines:[],technical_criteria:[{code:'A',title:'Criterio citato',max_points:null,limits:null,citation:{document_id:id,page:4,section:'',quote:'Il sopralluogo è obbligatorio.'}}],risks:[]});
 assert.equal(result.technical_criteria[0].max_points,'');assert.equal(result.technical_criteria[0].limits,'');
});
test('una risposta con dati obbligatori invalidi resta rifiutata con un messaggio comprensibile',async()=>{
 const{validateInferenceResult}=await import('./inference.mjs');
 assert.throws(()=>validateInferenceResult('analisi_operativa',{summary:'Sintesi',requirements:[],required_documents:[],deadlines:[],technical_criteria:[{code:'A',title:null,max_points:5,limits:'',citation:null}],risks:[]}),(error)=>{
  assert.equal(error.code,'MODEL_INVALID_FIELDS');assert.match(error.message,/risposta AI/);assert.doesNotMatch(error.message,/invalid_type|expected/);assert.ok(error.fields.includes('technical_criteria.0.title'));return true;
 });
});

test('Ollama accetta solo un singolo blocco JSON completo o il JSON puro', async t => {
 const saved = Object.fromEntries(['GARE_AI_BACKEND','GARE_AI_MODEL','GARE_AI_ORIGIN'].map(key=>[key,process.env[key]]));
 Object.assign(process.env,{GARE_AI_BACKEND:'ollama',GARE_AI_MODEL:'qwen3.5:4b',GARE_AI_ORIGIN:'http://127.0.0.1:11434'});
 let inferLocal;
 try {
  ({infer:inferLocal}=await import('./inference.mjs?ollama-json-test'));
 } finally {
  for(const [key,value] of Object.entries(saved)) {
   if(value===undefined)delete process.env[key];else process.env[key]=value;
  }
 }
 const payload={summary:'Sintesi locale',requirements:[],required_documents:[],deadlines:[],technical_criteria:[],risks:[]};
 const json=JSON.stringify(payload);
 const fence=String.fromCharCode(96).repeat(3);
 const wrap=value=>[fence+'json',value,fence].join('\n');
 let content=json;
 t.mock.method(globalThis,'fetch',async url=>{
  assert.equal(url,'http://127.0.0.1:11434/api/chat');
  const rows=[
   {message:{content:content.slice(0,14)}},
   {message:{content:content.slice(14)}},
   {done:true,done_reason:'stop',model:'qwen3.5:4b',prompt_eval_count:42,eval_count:25,total_duration:1000000},
  ];
  return new Response(rows.map(row=>JSON.stringify(row)).join('\n')+'\n');
 });
 const run=()=>inferLocal('analisi_operativa','Testo sintetico','Riassumi',{deep:false});
 assert.deepEqual((await run()).result,payload);
 content=wrap(json);
 const parsed=await run();
 assert.deepEqual(parsed.result,payload);
 assert.equal(parsed.usage.output_tokens,25);

 for(const invalid of ['Ecco il risultato\n'+wrap(json),wrap(json)+'\nCommento finale',wrap(json)+'\n'+wrap(json),
   wrap(json.slice(0,-1)),[fence+'json',json].join('\n'),wrap(json+json),[fence+'js',json,fence].join('\n')]){
  content=invalid;
  await assert.rejects(run(),{code:'MODEL_INVALID_JSON'});
 }
 content=wrap(JSON.stringify({...payload,summary:42}));
 await assert.rejects(run(),{code:'MODEL_INVALID_FIELDS'});
});

test('Domande, facoltà e adempimenti successivi restano fuori dalla checklist con il testo della fonte', async () => {
 const {groundResult}=await import('./inference.mjs');
 const quotes=[
  "L'operatore economico intende subappaltare parte del contratto a terzi?",
  "L’operatore economico ha facoltà di presentare un’offerta successiva che sostituisce la precedente, oppure ritirarla.",
  "In caso di aggiudicazione ed entro sei mesi dalla conclusione del contratto, l’operatore consegna la relazione.",
  "È richiesta la presentazione dei documenti indicati nel seguito.",
  "L’operatore deve presentare la relazione tecnica con la domanda.",
  "In sede di presentazione dell’offerta, l’operatore deve dichiarare l’impegno assunto in caso di aggiudicazione.",
 ];
 const extracted=quotes.map((text,i)=>({document_id:id,page:i+1,section:'Clausola '+(i+1),text}));
 const citation=i=>({document_id:id,page:i+1,section:'Clausola '+(i+1),quote:quotes[i]});
 const grounded=groundResult('analizza',{
  requirements:[
   {description:'Deve subappaltare a terzi',mandatory:true,citation:citation(0)},
   {description:'Deve ritirare l’offerta',mandatory:true,citation:citation(1)},
   {description:'Dichiarazione di impegno da presentare ora',mandatory:true,citation:citation(5)},
  ],
  required_documents:[
   {title:'Relazione da presentare',category:'amministrativa',mandatory:true,citation:citation(2)},
   {title:'Documentazione tecnica ed economica',category:'tecnica',mandatory:true,citation:citation(3)},
   {title:'Relazione tecnica',category:'tecnica',mandatory:true,citation:citation(4)},
  ],
  deadlines:[],technical_criteria:[],risks:[],
 },extracted,docs);
 assert.deepEqual(grounded.requirements.map(row=>row.description),['Dichiarazione di impegno da presentare ora']);
 assert.deepEqual(grounded.required_documents.map(row=>row.title),['Relazione tecnica']);
 assert.equal(grounded.risks.length,4);
 for(let i=0;i<4;i++){
  assert.ok(grounded.risks.some(note=>note.includes(quotes[i])&&note.includes('Disciplinare.pdf')&&note.includes(`pagina ${i+1}`)));
 }
 assert.ok(grounded.requirements[0].citation.grounded);
 assert.ok(grounded.required_documents[0].citation.grounded);
});

test('Mantiene gli impegni da dichiarare nella domanda e distingue le clausole miste', () => {
 const quoteAndEntries=[
  ["È richiesta con la domanda la dichiarazione di impegno in caso di aggiudicazione.",'Presentare la dichiarazione di impegno',true],
  ["La domanda deve contenere l’impegno che, in caso di aggiudicazione, l’operatore assumerà il personale.",'Indicare l’impegno nella domanda',true],
  ["L’operatore può ritirare l’offerta ma deve usare il portale.",'L’operatore deve usare il portale',true],
  ["L’operatore può ritirare l’offerta ma deve usare il portale.",'L’operatore deve ritirare l’offerta',false],
  ["L’operatore intende subappaltare parte del contratto a terzi? Sì ☐ No ☐",'Deve subappaltare a terzi',false],
  ["L’operatore intende subappaltare parte del contratto a terzi? [ ]SI [ ]NO",'Deve subappaltare a terzi',false],
 ];
 const sourcePages=quoteAndEntries.map(([text],i)=>({document_id:id,page:i+1,section:'Clausola '+(i+1),text}));
 const requirements=quoteAndEntries.map(([quote,description],i)=>({
  description,mandatory:true,citation:{...sourcePages[i],quote},
 }));
 const allowed=quoteAndEntries.filter(([, ,keep])=>keep).map(([,description])=>description);
 const result=groundResult('analizza',{requirements,required_documents:[],deadlines:[],risks:[]},sourcePages,docs);
 assert.deepEqual(result.requirements.map(r=>r.description),allowed);
 assert.equal(result.risks.length,3);
 assert.ok(result.risks.some(note=>note.includes('pagina 5')&&note.includes('Sì ☐ No ☐')));
 assert.ok(result.risks.some(note=>note.includes('pagina 6')&&note.includes('[ ]SI [ ]NO')));
 assert.ok(result.requirements.every(entry=>entry.citation.grounded));
});

test('La busta e gli obblighi positivi di un documento devono avere riscontro nella citazione', () => {
 const entries=[
  ['Gli operatori economici devono versare il contributo a favore di ANAC.',
   'Versamento contributo ANAC','economica',true,false,false],
  ['Dichiarazione sostitutiva ai sensi dell’art. 102, comma 2, del D.LGS. 36/2023.',
   'Dichiarazione sostitutiva','amministrativa',true,true,false],
  ['Domanda di partecipazione compilata e sottoscritta digitalmente dal legale rappresentante.',
   'Domanda di partecipazione','amministrativa',true,true,true],
  ['L’operatore deve presentare la relazione tecnica con la domanda.',
   'Relazione tecnica','tecnica',true,true,false],
  ['L’operatore deve presentare l’offerta economica con il ribasso proposto.',
   'Offerta economica','economica',true,false,true],
 ];
 const sourcePages=entries.map(([text],i)=>({document_id:id,page:i+1,section:'Clausola '+(i+1),text}));
 const required_documents=entries.map(([quote,title,category,mandatory,signature_required],i)=>({
  title,category,mandatory,signature_required,citation:{...sourcePages[i],quote},
 }));
 const result=groundResult('analizza',{requirements:[],required_documents,deadlines:[],risks:[]},sourcePages,docs);
 assert.deepEqual(result.required_documents.map(row=>row.title),entries.filter(entry=>entry[5]).map(entry=>entry[1]));
 assert.deepEqual(result.required_documents.map(row=>[row.mandatory,row.signature_required]),[[true,true],[true,false]]);
 for(const index of [0,1,3]){
  assert.ok(result.risks.some(note=>note.includes(entries[index][0])&&note.includes(`pagina ${index+1}`)));
 }
});
