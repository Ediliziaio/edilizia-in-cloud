import test from 'node:test';import assert from 'node:assert/strict';
import {sourceCoverage}from'./source-coverage.mjs';
const source={id:'request',name:'DGUEREQUEST.xml',sha256:'corrente',version:1};
const run={snapshot:{sources:[{id:source.id,sha256:source.sha256}]},result:{dgue_inventory:[{source_id:source.id,questions:186}]}};
test('Una Request XML analizzata dal compilatore non richiede di ripetere inutilmente la lettura AI',()=>{const [row]=sourceCoverage([source],[],run);assert.equal(row.complete,true);assert.equal(row.structured,true);assert.equal(row.coverage,null);});
test('Request sostituita o non ancora letta conserva il controllo aperto',()=>{assert.equal(sourceCoverage([{...source,sha256:'nuova'}],[],run)[0].complete,false);assert.equal(sourceCoverage([source],[],null)[0].complete,false);});
test('Il testo digitale mantiene i controlli di revisione e copertura',()=>{const doc={...source,name:'disciplinare.pdf'};const text={document_id:doc.id,sha256:doc.sha256,coverage:{reader_revision:2,status:'complete',partial:false}};assert.equal(sourceCoverage([doc],[text],null)[0].complete,true);assert.equal(sourceCoverage([doc],[{...text,coverage:{...text.coverage,partial:true}}],null)[0].complete,false);});
