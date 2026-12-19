import test from'node:test';import assert from'node:assert/strict';import{mkdtemp,readFile,writeFile,rm}from'node:fs/promises';import{tmpdir}from'node:os';import path from'node:path';import{execFileSync}from'node:child_process';import{dgue,signatureCheck}from'./service.mjs';
import{fixture}from'./fixtures.mjs';
const identity={name:'Impresa <QA> & test',tax_id:'QA-000',signer:'Firmatario QA',country:'IT'},base={operation:'export',identity,lots:['LOT-1'],answers:{Q1:'false',Q2:''},confirmed:true,working_only:false};
async function temp(fn){const dir=await mkdtemp(path.join(tmpdir(),'gare-tests-'));try{return await fn(dir);}finally{await rm(dir,{recursive:true,force:true});}}
for(const version of['2.2','2.3'])test(`Request/Response UBL ${version}: XSD reale, ID e condizioni preservati`,()=>temp(async dir=>{const source=path.join(dir,'request.xml');await writeFile(source,fixture(version));const meta=await dgue({operation:'inspect',source});assert.equal(meta.request_xsd,true);assert.equal(meta.can_generate,true);assert.equal(meta.questions[1].conditions[0].id,'Q1');const result=await dgue({...base,source});assert.equal(result.validation.xsd,true);const xml=Buffer.from(result.content_base64,'base64').toString();assert.match(xml,/ValidatedCriterionPropertyID>Q1</);assert.doesNotMatch(xml,/ValidatedCriterionPropertyID>Q2</);assert.match(xml,/Impresa &lt;QA&gt; &amp; test/);assert.match(xml,/REQUEST-QA-1/);assert.equal(result.unresolved,1);}));
test('DGUE: risposta condizionata necessaria quando la condizione è vera',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture());await assert.rejects(dgue({...base,source,answers:{Q1:'true'}}),/obbligatoria/);const r=await dgue({...base,source,answers:{Q1:'true',Q2:'Dichiarazione confermata QA'}});assert.match(Buffer.from(r.content_base64,'base64').toString(),/ValidatedCriterionPropertyID>Q2</);}));
test('DGUE: lotti e ID estranei sono rifiutati',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture());await assert.rejects(dgue({...base,source,lots:[]}),/lotti/);await assert.rejects(dgue({...base,source,answers:{Q1:'false',FAKE:'true'}}),/non presente/);}));
test('DGUE: il controllo segnala lotti mancanti e risposte estranee prima di esportare',()=>temp(async dir=>{
 const source=path.join(dir,'request.xml');await writeFile(source,fixture());
 const payload={...base,operation:'check',source};
 for(const [changes,pattern] of [[{lots:[]},/lotti/],[{lots:['OTHER']},/lotti/],[{answers:{Q1:'false',OTHER:'true'}},/non presente/]]){
  const result=await dgue({...payload,...changes});
  assert.equal(result.can_compile,false);
  assert.ok(result.items.some(item=>pattern.test(item.error||'')));
 }
}));
test('DGUE: controllo ed export concordano su identità, paese e versione della dimensione aziendale',()=>temp(async dir=>{
 const source=path.join(dir,'request.xml');await writeFile(source,fixture());
 for(const[changes,id,pattern]of [
  [{signer:''},'scope:identity',/identità/],
  [{country:''},'scope:country',/Codice paese/],
  [{country:'it'},'scope:country',/Codice paese/],
  [{company_size:'MICRO'},'scope:company_size',/versione dell’elenco/],
 ]){
  const payload={...base,source,identity:{...base.identity,...changes}};
  await assert.rejects(dgue(payload),pattern);
  const report=await dgue({...payload,operation:'check'});
  assert.equal(report.can_compile,false);
  assert.ok(report.items.some(i=>i.id===id&&i.state==='invalid'&&pattern.test(i.error)));
 }
 const supported=fixture().replace('<cbc:UBLVersionID>2.2</cbc:UBLVersionID>','<cbc:UBLVersionID>2.2</cbc:UBLVersionID><cbc:CustomizationID schemeVersionID="2.1.1">urn:test:biitrdm070:profile</cbc:CustomizationID>');
 await writeFile(source,supported);
 const payload={...base,source,identity:{...base.identity,company_size:'MICRO'}};
 assert.equal((await dgue({...payload,operation:'check'})).can_compile,true);
 assert.equal((await dgue({...payload,operation:'check',working_only:true})).can_compile,false);
 assert.equal((await dgue(payload)).validation.xsd,true);
}));
test('DGUE: il controllo verifica domande condizionate e valori di ogni ripetizione',()=>temp(async dir=>{
 const source=path.join(dir,'request.xml');
 const description='<cac:TenderingCriterionProperty><cbc:ID>Q0</cbc:ID><cbc:Description>Riferimento</cbc:Description><cbc:TypeCode>QUESTION</cbc:TypeCode><cbc:ValueDataTypeCode>DESCRIPTION</cbc:ValueDataTypeCode></cac:TenderingCriterionProperty>';
 const xml=fixture().replace('<cbc:Name>Criterio sintetico</cbc:Name>','<cbc:CriterionTypeCode>CRITERION.SELECTION.TEST</cbc:CriterionTypeCode><cbc:Name>Criterio sintetico</cbc:Name>').replace('<cbc:PropertyGroupTypeCode>ON*</cbc:PropertyGroupTypeCode>','<cbc:PropertyGroupTypeCode>ON*</cbc:PropertyGroupTypeCode>'+description);
 await writeFile(source,xml);
 const payload={...base,source,answers:{Q0:'Originale',Q1:'false'},repetitions:{'g:0:0':[{Q0:'Prima occorrenza',Q1:'true'},{Q0:'Seconda occorrenza',Q1:'false'}]}};
 const invalid=await dgue({...payload,operation:'check'});
 assert.equal(invalid.can_compile,false);
 assert.equal(invalid.pending,1);
 assert.ok(invalid.items.some(i=>i.question_id==='Q2'&&i.occurrence===1&&i.state==='invalid'));
 await assert.rejects(dgue(payload),/obbligatoria.*ripetizione 1/);
 payload.repetitions['g:0:0'][0].Q2='Dettaglio confermato';
 const checked=await dgue({...payload,operation:'check'});
 assert.equal(checked.can_compile,true);
 const compiled=Buffer.from((await dgue(payload)).content_base64,'base64').toString();
 assert.ok(compiled.indexOf('Prima occorrenza')<compiled.indexOf('Seconda occorrenza'));
}));
test('DGUE: complessità non supportata produce solo un questionario esplicito',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture('2.2','PERIOD'));const meta=await dgue({operation:'inspect',source});assert.equal(meta.can_generate,false);const r=await dgue({...base,source});assert.equal(r.validation.xsd,false);assert.match(r.name,/QUESTIONARIO/);assert.match(Buffer.from(r.content_base64,'base64').toString(),/NON_Response/);}));
test('DGUE: entità esterne e XML estranei non sono analizzati',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,'<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><x>&x;</x>');await assert.rejects(dgue({operation:'inspect',source}),/entità/);await writeFile(source,'<root/>');await assert.rejects(dgue({operation:'inspect',source}),/non è/);}));
test('CAdES: integrità locale senza dichiarare fiducia o revoca',()=>temp(async dir=>{const content=path.join(dir,'content.txt'),cert=path.join(dir,'cert.pem'),key=path.join(dir,'key.pem'),signed=path.join(dir,'signed.p7m');await writeFile(content,'Test di integrità locale, non una dichiarazione');execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-keyout',key,'-out',cert,'-sha256','-days','1','-nodes','-subj','/CN=LOCAL QA ONLY'],{stdio:'ignore'});execFileSync('openssl',['cms','-sign','-binary','-in',content,'-signer',cert,'-inkey',key,'-outform','DER','-nodetach','-out',signed]);const good=await signatureCheck(signed,'signed.p7m');assert.equal(good.integrity,'verificata');assert.equal(good.trust,'non verificata');assert.equal(good.revocation,'non verificata');const bytes=await readFile(signed);bytes[bytes.length-30]^=4;await writeFile(signed,bytes);assert.equal((await signatureCheck(signed,'signed.p7m')).integrity,'non confermata');}));

test('PDF senza firma: esito esplicito con OCSP disattivato',()=>temp(async dir=>{const pdf=path.join(dir,'unsigned.pdf');const python=path.join(process.env.HOME,'.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3');execFileSync(python,['-c',"from reportlab.pdfgen import canvas;import sys;c=canvas.Canvas(sys.argv[1]);c.drawString(50,700,'PDF DEMO NON FIRMATO');c.save()",pdf]);const r=await signatureCheck(pdf,'unsigned.pdf');assert.equal(r.integrity,'firma assente');assert.equal(r.revocation,'non verificata');}));

for(const version of['2.2','2.3'])for(const[type,answer]of[['DATE','2026-11-11'],['IDENTIFIER','ID-QA'],['URL','https://example.test'],['NUMERIC','12.50'],['QUANTITY_INTEGER','3']])test(`DGUE ${version} compila il tipo ${type} con XSD`,()=>temp(async dir=>{const source=path.join(dir,'r.xml');const xml=fixture(version,type).replace(/<cac:SubsidiaryTenderingCriterionPropertyGroup>[\s\S]*?<\/cac:SubsidiaryTenderingCriterionPropertyGroup>/,'');await writeFile(source,xml);const r=await dgue({...base,source,answers:{Q1:answer}});assert.equal(r.validation.xsd,true);}));

const complexValues=[['AMOUNT',{value:'1250,50',currency:'EUR'},/ResponseAmount currencyID="EUR">1250.50/],['PERIOD',{start:'2025-01-01',end:'2026-01-01'},/ApplicablePeriod/],['CODE',{value:'LEAD',list_id:'EO',list_agency:'QA',list_version:'1'},/ResponseCode listID="EO"/],['CODE_COUNTRY',{value:'IT'},/ResponseCode>IT/],['PERCENTAGE',{value:'25'},/ResponseNumeric>0.25/],['QUANTITY',{value:'2.5'},/ResponseQuantity>2.5/],['ECONOMIC_OPERATOR_IDENTIFIER',{value:'IT-QA',scheme_id:'VAT'},/ResponseID schemeID="VAT"/],['EVIDENCE_IDENTIFIER',{url:'https://example.test/evidence',issuer:'Ente QA',reference:'QA-1'},/EvidenceSupplied/],['LOT_IDENTIFIER',{value:'LOT-1'},/ResponseID>LOT-1/]];
for(const version of['2.2','2.3'])for(const[type,answer,pattern]of complexValues)test(`DGUE complesso ${version}: ${type} XSD e valore`,()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture(version,type).replace(/<cac:SubsidiaryTenderingCriterionPropertyGroup>[\s\S]*?<\/cac:SubsidiaryTenderingCriterionPropertyGroup>/,''));const meta=await dgue({operation:'inspect',source});assert.equal(meta.can_generate,true);const result=await dgue({...base,source,answers:{Q1:answer}});assert.equal(result.validation.xsd,true);assert.match(Buffer.from(result.content_base64,'base64').toString(),pattern);}));
test('DGUE complesso: periodi invertiti, valuta assente, codice senza elenco e lotto estraneo rifiutati',()=>temp(async dir=>{for(const[type,answer,pattern]of[['PERIOD',{start:'2026-01-01',end:'2025-01-01'},/precede/],['AMOUNT',{value:'123'},/valuta/],['CODE',{value:'LEAD'},/elenco/],['LOT_IDENTIFIER',{value:'OTHER'},/lotti/],['PERCENTAGE',{value:'101'},/Percentuale/]]){const source=path.join(dir,'r.xml');await writeFile(source,fixture('2.2',type).replace(/<cac:SubsidiaryTenderingCriterionPropertyGroup>[\s\S]*?<\/cac:SubsidiaryTenderingCriterionPropertyGroup>/,''));await assert.rejects(dgue({...base,source,answers:{Q1:answer}}),pattern);}}));
test('DGUE complesso: gruppi ripetuti conservano gli originali e usano nuove proprietà collegate',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture('2.2','DESCRIPTION').replace('<cbc:Name>Criterio sintetico</cbc:Name>','<cbc:CriterionTypeCode>CRITERION.SELECTION.TECHNICAL_REFERENCES</cbc:CriterionTypeCode><cbc:Name>Criterio sintetico</cbc:Name>').replace(/<cac:SubsidiaryTenderingCriterionPropertyGroup>[\s\S]*?<\/cac:SubsidiaryTenderingCriterionPropertyGroup>/,''));const result=await dgue({...base,source,answers:{Q1:'Riferimento originale'},repetitions:{'g:0:0':[{Q1:'Riferimento aggiuntivo'}]}});const xml=Buffer.from(result.content_base64,'base64').toString();assert.equal(result.validation.xsd,true);assert.match(xml,/Riferimento aggiuntivo/);assert.match(xml,/ValidatedCriterionPropertyID>Q1</);assert.equal((xml.match(/<cac:TenderingCriterionResponse>/g)||[]).length,2);}));
test('DGUE: questionario incompleto salvabile senza identità e condizioni inattive distinte da quelle pendenti',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture());const result=await dgue({...base,source,working_only:true,identity:{},lots:[],answers:{}});assert.match(result.name,/QUESTIONARIO/);const pending=await dgue({...base,operation:'check',source,answers:{}});assert.equal(pending.items.find(i=>i.id==='Q2').state,'pending');const inactive=await dgue({...base,operation:'check',source,answers:{Q1:'false'}});assert.equal(inactive.items.find(i=>i.id==='Q2').state,'inactive');assert.equal(inactive.can_compile,true);}));
test('DGUE: lista dei lotti genera valori distinti, senza perdere alcun riferimento',()=>temp(async dir=>{const source=path.join(dir,'r.xml');await writeFile(source,fixture('2.2','LOT_IDENTIFIER').replace('<cac:TenderingCriterion>','<cac:ProcurementProjectLot><cbc:ID>LOT-2</cbc:ID></cac:ProcurementProjectLot><cac:TenderingCriterion>').replace(/<cac:SubsidiaryTenderingCriterionPropertyGroup>[\s\S]*?<\/cac:SubsidiaryTenderingCriterionPropertyGroup>/,''));const result=await dgue({...base,source,lots:['LOT-1','LOT-2'],answers:{Q1:{values:'LOT-1,LOT-2'}}});const xml=Buffer.from(result.content_base64,'base64').toString();assert.match(xml,/ResponseID>LOT-1/);assert.match(xml,/ResponseID>LOT-2/);assert.equal(result.validation.xsd,true);}));
test('DGUE: ripetizione annidata ricrea i collegamenti interni delle condizioni',()=>temp(async dir=>{const source=path.join(dir,'r.xml');const extra='<cac:TenderingCriterionProperty><cbc:ID>Q0</cbc:ID><cbc:Description>Riferimento</cbc:Description><cbc:TypeCode>QUESTION</cbc:TypeCode><cbc:ValueDataTypeCode>DESCRIPTION</cbc:ValueDataTypeCode></cac:TenderingCriterionProperty>';const xml=fixture().replace('<cbc:Name>Criterio sintetico</cbc:Name>','<cbc:CriterionTypeCode>CRITERION.SELECTION.TEST</cbc:CriterionTypeCode><cbc:Name>Criterio sintetico</cbc:Name>').replace('<cbc:PropertyGroupTypeCode>ON*</cbc:PropertyGroupTypeCode>','<cbc:PropertyGroupTypeCode>ON*</cbc:PropertyGroupTypeCode>'+extra);await writeFile(source,xml);const meta=await dgue({operation:'inspect',source});assert.equal(meta.groups.find(g=>g.key==='g:0:0').repeatable,true);const r=await dgue({...base,source,answers:{Q0:'Prima occorrenza',Q1:'false'},repetitions:{'g:0:0':[{Q0:'Seconda occorrenza',Q1:'true',Q2:'Dettaglio della seconda occorrenza'}]}});const compiled=Buffer.from(r.content_base64,'base64').toString();assert.match(compiled,/Prima occorrenza/);assert.match(compiled,/Dettaglio della seconda occorrenza/);assert.doesNotMatch(compiled,/ValidatedCriterionPropertyID>Q2</);assert.equal(r.validation.xsd,true);}));

test('DGUE 2.1.1: metadati paese e lotto ripresi dalla Request e riferimento tipizzato, senza alterare le istruzioni',()=>temp(async dir=>{
 const source=path.join(dir,'request.xml');
 const xml=fixture('2.2','LOT_IDENTIFIER').replace('<cbc:UBLVersionID>2.2</cbc:UBLVersionID>','<cbc:UBLVersionID>2.2</cbc:UBLVersionID><cbc:CustomizationID schemeVersionID="2.1.1">urn:www.cenbii.eu:transaction:biitrdm070:ver3.0</cbc:CustomizationID>').replace('<cbc:Name>Ente sintetico</cbc:Name></cac:PartyName>','<cbc:Name>Ente sintetico</cbc:Name></cac:PartyName><cac:PostalAddress><cac:Country><cbc:IdentificationCode listID="CountryCodeIdentifier" listAgencyID="ISO" listVersionID="1.0">IT</cbc:IdentificationCode></cac:Country></cac:PostalAddress>').replace('<cbc:ID>LOT-1</cbc:ID>','<cbc:ID schemeAgencyID="AUTHORITY-QA">LOT-1</cbc:ID>').replace(/<cac:SubsidiaryTenderingCriterionPropertyGroup>[\s\S]*?<\/cac:SubsidiaryTenderingCriterionPropertyGroup>/,'');
 await writeFile(source,xml);const r=await dgue({...base,source,answers:{Q1:{values:'LOT-1'}}});const compiled=Buffer.from(r.content_base64,'base64').toString();
 assert.match(compiled,/ResponseID schemeAgencyID="AUTHORITY-QA">LOT-1/);
 assert.equal((compiled.match(/IdentificationCode listID="CountryCodeIdentifier" listAgencyID="ISO" listVersionID="1.0">IT/g)||[]).length,2);
 assert.match(compiled,/DocumentTypeCode listID="DocRefContentType" listAgencyID="EU-COM-GROW" listVersionID="2.1.1">ESPD_REQUEST/);
 assert.match(compiled,/ContractFolderID>QA-FOLDER/);assert.match(compiled,/ProfileExecutionID>QA-LOCAL-2.2/);assert.equal(r.validation.xsd,true);assert.equal(r.unresolved,1);
}));

for(const[ubl,listVersion]of[['2.2','2.1.1'],['2.3','3.3.0']])test(`DGUE ${ubl}: dimensione aziendale solo da una scelta esplicita e con elenco riconosciuto`,()=>temp(async dir=>{
 const source=path.join(dir,'request.xml');
 await writeFile(source,fixture(ubl).replace(`<cbc:UBLVersionID>${ubl}</cbc:UBLVersionID>`,`<cbc:UBLVersionID>${ubl}</cbc:UBLVersionID><cbc:CustomizationID schemeVersionID="${listVersion}">urn:test:biitrdm070:profile</cbc:CustomizationID>`));
 const input={...base,source,answers:{Q1:'false'}};
 const unspecified=await dgue(input);
 assert.doesNotMatch(Buffer.from(unspecified.content_base64,'base64').toString(),/IndustryClassificationCode/);
 const chosen=await dgue({...input,identity:{...base.identity,company_size:'MICRO'}});
 assert.equal(chosen.validation.xsd,true);
 const xml=Buffer.from(chosen.content_base64,'base64').toString();
 assert.match(xml,new RegExp(`IndustryClassificationCode listID="EOIndustryClassificationCode" listAgencyID="EU-COM-GROW" listVersionID="${listVersion}">MICRO`));
 assert.match(xml,/ContractFolderID>QA-FOLDER/);
 await assert.rejects(dgue({...input,identity:{...base.identity,company_size:'guessed'}}),/Dimensione aziendale/);
}));
test('DGUE: la dimensione aziendale non inventa la versione di un elenco non riconosciuto',()=>temp(async dir=>{
 const source=path.join(dir,'request.xml');await writeFile(source,fixture());
 await assert.rejects(dgue({...base,source,answers:{Q1:'false'},identity:{...base.identity,company_size:'MICRO'}}),/versione dell’elenco non riconosciuta/);
}));
