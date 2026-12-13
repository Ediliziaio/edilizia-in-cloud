import{test}from'node:test';import assert from'node:assert/strict';import{mkdtemp,writeFile,rm,readFile}from'node:fs/promises';import{tmpdir}from'node:os';import path from'node:path';import JSZip from'jszip';import{archiveInventory}from'./archive.mjs';import{readingCoverage,reusableReading,READER_REVISION}from'../gare-ai/extract.mjs';import{currentDocuments}from'../../src/modules/gare-appalti/source-current.js';import{payloadExtension}from'./formats.mjs';
async function fixture(run){const dir=await mkdtemp(path.join(tmpdir(),'gare-intake-test-'));try{await run(dir);}finally{await rm(dir,{recursive:true,force:true});}}
async function zipfile(dir,configure){const zip=new JSZip();configure(zip);const source=path.join(dir,'source.zip');await writeFile(source,await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',platform:'UNIX'}));return source;}
test('inventories and imports nested paths byte-identically using generated paths',()=>fixture(async dir=>{const source=await zipfile(dir,z=>{z.file('lotto 1/allegato.pdf','original PDF bytes');z.file('disegno.dwg','manual');});const catalog=await archiveInventory(source);assert.equal(catalog.file_count,2);const file=catalog.entries.find(e=>e.path==='lotto 1/allegato.pdf');assert.equal(file.supported,true);assert.equal(catalog.entries.find(e=>e.path==='disegno.dwg').supported,false);const extracted=await archiveInventory(source,{selected:[file.key],output:dir});assert.equal((await readFile(extracted.entries.find(e=>e.key===file.key).file)).toString(),'original PDF bytes');assert.equal(path.dirname(extracted.entries.find(e=>e.key===file.key).file),dir);}));
test('rejects traversal before creating any output',()=>fixture(async dir=>{const source=await zipfile(dir,z=>z.file('../outside.pdf','bad'));await assert.rejects(archiveInventory(source),/Percorso ZIP non sicuro/);}));
test('rejects symlinks',()=>fixture(async dir=>{const source=await zipfile(dir,z=>z.file('link.pdf','/etc/passwd',{unixPermissions:0o120777}));await assert.rejects(archiveInventory(source),/Collegamenti/);}));
test('rejects expansion bombs from the central directory',()=>fixture(async dir=>{const source=await zipfile(dir,z=>z.file('bomb.pdf','0'.repeat(2*1024*1024)));await assert.rejects(archiveInventory(source),/espansione/);}));
test('rejects ambiguous case-folded names',()=>fixture(async dir=>{const source=await zipfile(dir,z=>{z.file('A.pdf','a');z.file('a.pdf','b');});await assert.rejects(archiveInventory(source),/duplicati/);}));
test('refuses unsupported selected members and duplicate selection',()=>fixture(async dir=>{const source=await zipfile(dir,z=>{z.file('nested.zip','manual');z.file('ok.pdf','ok');});const cat=await archiveInventory(source);await assert.rejects(archiveInventory(source,{selected:[cat.entries.find(e=>e.path==='nested.zip').key],output:dir}),/non valida/);const key=cat.entries.find(e=>e.path==='ok.pdf').key;await assert.rejects(archiveInventory(source,{selected:[key,key],output:dir}),/non valida/);}));
test('OCR review is independent of complete page coverage',()=>{const cov=readingCoverage({id:'d',name:'scan.pdf'},[{page:1,method:'OCR',needs_visual_review:true}],{totalPages:1,done:[1],warnings:['check'],status:'complete'});assert.equal(cov.partial,false);assert.equal(cov.needs_visual_review,true);assert.equal(reusableReading({coverage:cov}),true);});
test('partial and obsolete caches must resume or be regenerated',()=>{const cov=readingCoverage({id:'d',name:'scan.pdf'},[{page:1,method:'OCR'}],{totalPages:3,done:[1],status:'partial'});assert.deepEqual(cov.unread_pages,[2,3]);assert.equal(reusableReading({coverage:cov}),false);assert.equal(reusableReading({coverage:{...cov,reader_revision:READER_REVISION-1,status:'complete',partial:false}}),false);});
test('superseded archive invalidates descendants without removing originals',()=>{const rows=[{id:'parent',sha256:'a'},{id:'child',sha256:'b',source_parent_id:'parent',source_parent_sha256:'a'},{id:'next',sha256:'c',previous_id:'parent'}];assert.deepEqual(currentDocuments(rows).map(r=>r.id),['next']);assert.equal(rows.length,3);});
test('missing or mismatched parent cannot be treated as current',()=>{assert.deepEqual(currentDocuments([{id:'child',source_parent_id:'missing',source_parent_sha256:'a'}]),[]);assert.deepEqual(currentDocuments([{id:'a',sha256:'1',source_parent_id:'b',source_parent_sha256:'2'},{id:'b',sha256:'2',source_parent_id:'a',source_parent_sha256:'1'}]),[]);});
test('P7M payload identification fails closed for unknown binary content',()=>{assert.equal(payloadExtension(Buffer.from('%PDF-1.7')) ,'.pdf');assert.throws(()=>payloadExtension(Buffer.from([0,1,2,3])),/non riconosciuto/);});
test('rejects encrypted archive flags without attempting extraction',()=>fixture(async dir=>{const source=await zipfile(dir,z=>z.file('a.pdf','test'));const bytes=await readFile(source);for(let i=0;i<bytes.length-4;i++){if(bytes.readUInt32LE(i)===0x02014b50)bytes.writeUInt16LE(bytes.readUInt16LE(i+8)|1,i+8);}await writeFile(source,bytes);await assert.rejects(archiveInventory(source),/cifrato/);}));
test('detects a damaged member CRC before it can become an imported document',()=>fixture(async dir=>{const zip=new JSZip();zip.file('a.pdf','CRC-ORIGINAL-CONTENT');const bytes=await zip.generateAsync({type:'nodebuffer',compression:'STORE'});const at=bytes.indexOf(Buffer.from('CRC-ORIGINAL-CONTENT'));assert.ok(at>0);bytes[at]=88;const source=path.join(dir,'broken.zip');await writeFile(source,bytes);const catalog=await archiveInventory(source);await assert.rejects(archiveInventory(source,{selected:[catalog.entries[0].key],output:dir}),/CRC/);}));
test('including archived root rows for history does not reactivate their members',()=>{const rows=[{id:'zip',sha256:'x',archived:true},{id:'child',source_parent_id:'zip',source_parent_sha256:'x'}];assert.deepEqual(currentDocuments(rows,{includeArchived:true}).map(r=>r.id),['zip']);});

async function importFixture({ auditFails = false, loseStorageResponse = false, loseInsertResponse = false, concurrentUploads = false } = {}) {
 const {createHash} = await import('node:crypto');
 const {installGareIntake} = await import('./service.mjs');
 const companyId = 'd2000000-0000-4000-a000-000000000002';
 const zip = new JSZip();
 zip.file('allegato.txt', 'Testo sintetico');
 const archive = await zip.generateAsync({type:'nodebuffer'});
 const parent = {
  id:'e3000000-0000-4000-a000-000000000001', company_id:companyId,
  name:'originale.zip', storage_path:'originale.zip', tender_id:'gara',
  sha256:createHash('sha256').update(archive).digest('hex'),
 };
 let route;
 let registered;
 const removed = [];
 const objects = new Map();
 const arrivals = Promise.withResolvers();
 let attempts = 0;
 const bucket = {
  download:async key => ({data:new Blob([key===parent.storage_path?archive:objects.get(key)])}),
  upload:async (key, bytes) => {
   if(concurrentUploads){if(++attempts===2)arrivals.resolve();await arrivals.promise;}
   if(objects.has(key))return {error:{message:'Originale già acquisito'}};
   objects.set(key,bytes);
   if(loseStorageResponse){loseStorageResponse=false;return {error:{message:'Risposta Storage persa'}};}
   return {data:{}};
  },
  remove:async paths => {removed.push(...paths); return {data:[]};},
 };
 const docQuery = {
  select:() => docQuery, eq:() => docQuery, order:() => docQuery, limit:() => docQuery,
  single:async () => ({data:parent}), maybeSingle:async () => ({data:registered}),
  then:resolve => resolve({data:registered?[registered]:[]}),
 };
 const client = {from:() => docQuery, rpc:async () => ({data:true}), storage:{from:() => bucket}};
 const auditQuery = {
  update:() => auditQuery, eq:() => auditQuery,
  is:async () => auditFails?{error:{message:'Aggiornamento audit non disponibile'}}:{data:[]},
 };
 const service = {
  from:table => table === 'gare_audit' ? auditQuery : {
   insert(row) { return {select:() => ({single:async () => {
    if(registered)return {error:{message:'Allegato già registrato'}};
    registered=row;
    if(loseInsertResponse){loseInsertResponse=false;return {error:{message:'Risposta metadati persa'}};}
    return {data:row};
   }})}; },
  },
 };
 installGareIntake({use:(_prefix, handler) => {route = handler;}}, {
  auth:async () => ({companyId, client, role:'editor', userId:'compilatore'}),
  service,
 });
 async function run() {
  const req = {
   method:'POST', url:'/import',
   async *[Symbol.asyncIterator]() {yield JSON.stringify({document_id:parent.id, selected:['0'], confirmed:true});},
  };
  let result;
  const res = {setHeader() {}, end(body) {result = JSON.parse(body);}};
  await route(req, res, () => assert.fail('Rotta di importazione non riconosciuta'));
  assert.equal(res.statusCode, 200);
  return result;
 }
 return {run, removed, objects, registered:() => registered};
}

test('ZIP import keeps a registered member when audit attribution is unavailable', async () => {
 const {run, removed, registered}=await importFixture({auditFails:true});
 const result=await run();
 assert.equal(result.entries[0].imported_document_id, registered().id);
 assert.deepEqual(removed, []);
 assert.deepEqual(result.failures, []);
 assert.deepEqual(result.audit_warnings.map(warning => warning.path), ['allegato.txt']);
});

test('ZIP import recovers a lost Storage and metadata response without copying or removing the original', async () => {
 const {run, removed, objects, registered}=await importFixture({loseStorageResponse:true,loseInsertResponse:true});
 const result=await run();
 assert.deepEqual(result.failures, []);
 assert.equal(result.entries[0].imported_document_id, registered().id);
 assert.equal((await run()).entries[0].imported_document_id, registered().id);
 assert.deepEqual(removed, []);
 assert.equal(objects.size, 1);
 assert.equal(objects.get(registered().storage_path).toString(), 'Testo sintetico');
});

test('Concurrent ZIP imports share one original and one registered member', async () => {
 const {run, removed, objects, registered}=await importFixture({concurrentUploads:true});
 for(const result of await Promise.all([run(),run()])) {
  assert.deepEqual(result.failures, []);
  assert.equal(result.entries[0].imported_document_id, registered().id);
 }
 assert.deepEqual(removed, []);
 assert.equal(objects.size, 1);
});
