import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {contrattiStore} from './store.mts';
test('persistent contract revisions survive reopen, isolate tenants and reject concurrent updates',()=>{
 const dir=mkdtempSync(join(tmpdir(),'hr-contract-'));let db=new DatabaseSync(join(dir,'test.sqlite'));
 try{
  let store=contrattiStore(db);const config={ccnl:'Demo',calendario:[0,240,240,0,0,0,0]};
  const one=store.salva('company-a','person-a','2026-12-01',config,0,'request-1','actor');
  const retry=store.salva('company-a','person-a','2026-12-01',{calendario:config.calendario,ccnl:'Demo'},0,'request-1','actor');
  assert.equal(retry.id,one.id);assert.equal(store.elenco('company-b','person-a').length,0);assert.equal(store.elenco('company-a','other-person').length,0);
  assert.throws(()=>store.salva('company-a','person-a','2026-12-01',config,0,'request-2','actor'),/altro utente/);
  assert.throws(()=>store.salva('company-a','person-a','2026-12-02',config,1,'request-1','actor'),/diversi/);
  db.close();db=new DatabaseSync(join(dir,'test.sqlite'));store=contrattiStore(db);
  assert.equal(store.elenco('company-a','person-a')[0].id,one.id);
  const two=store.salva('company-a','person-a','2027-01-01',{...config,ccnl:'Nuova versione'},1,'request-2','actor');
  assert.equal(two.revisione,2);assert.equal(store.elenco('company-a','person-a').length,2);
  store.salva('company-a',null,'2026-12-01',config,0,'request-template','actor');
  assert.equal(store.elenco('company-a','other-person').length,1);
 }finally{db.close();rmSync(dir,{recursive:true,force:true});}
});
