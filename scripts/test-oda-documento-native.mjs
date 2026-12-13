import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startQaCluster } from './test-ciclo-passivo-pg-driver.mjs';
const company='00000000-0000-4000-a000-000000000001',order='00000000-0000-4000-a000-000000000002',supplier='00000000-0000-4000-a000-000000000003',request='00000000-0000-4000-a000-000000000005';
const cluster=startQaCluster(); const admin=cluster.connect(),a=cluster.connect(),b=cluster.connect();
const params=[company,order,supplier,request,{origine:'documento',attachment_url:`orders/${order}/file.pdf`,file_name:'file.pdf',file_size:100},[{description:'Materiale',quantity:2,unit_price:10,vat_rate:22}], 'a'.repeat(64)];
const bind = p => p.map((v,i) => i===4 || i===5 ? JSON.stringify(v) : v);
const sql='select crea_oda_documento_atomica($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7) as result';
try {
 await Promise.all([admin.ready,a.ready,b.ready]);
 await admin.exec(readFileSync('src/test/fixtures/oda-documento/schema.sql','utf8'));
 await admin.exec(readFileSync('supabase/migrations/20290811120000_oda_documento_creazione_atomica.sql','utf8'));
 await admin.exec(`insert into orders values('${order}','${company}');insert into suppliers values('${supplier}','${company}');`);
 await Promise.all([a.exec('set role authenticated'),b.exec('set role authenticated')]);
 // Due connessioni vere, stesso request: header+righe+allegato una volta sola.
 const [first,second]=await Promise.all([a.query(sql,bind(params)),b.query(sql,bind(params))]);
 assert.equal(first.rows[0].result.poId,second.rows[0].result.poId);
 assert.equal(Number((await admin.query('select count(*) as n from purchase_orders')).rows[0].n),1);
 assert.equal(Number((await admin.query('select count(*) as n from purchase_order_items')).rows[0].n),1);
 assert.equal(Number((await admin.query('select count(*) as n from order_attachments')).rows[0].n),1);
 // Due request diversi dello stesso file convergono sull'originale.
 const more=[...params];more[3]='00000000-0000-4000-a000-000000000006';
 const retry=await b.query(sql,bind(more));assert.equal(retry.rows[0].result.poId,first.rows[0].result.poId);
 // La riga finale che fallisce annulla l'intera transazione.
 const invalid=[...more];invalid[3]='00000000-0000-4000-a000-000000000007';invalid[6]='b'.repeat(64);invalid[5]=[params[5][0],{...params[5][0],description:'FAIL'}];
 await assert.rejects(a.query(sql,bind(invalid)));
 assert.equal(Number((await admin.query('select count(*) as n from purchase_orders')).rows[0].n),1);
 assert.equal(Number((await admin.query('select count(*) as n from purchase_order_items')).rows[0].n),1);
 // La vista protetta può negare una commessa ancora presente nella tabella.
 await a.exec("set qa.order_visible='false'");await assert.rejects(a.query(sql,bind(params)),e=>e.code==='42501');
 assert.equal(Number((await admin.query('select count(*) as n from purchase_orders')).rows[0].n),1);
 await a.exec("reset qa.order_visible");
 await admin.exec('set role anon');await assert.rejects(admin.query(sql,bind(params)),e=>e.code==='42501');
 console.log('PASS PostgreSQL17: concurrent same-request, document replay, atomic rollback, protected office visibility/revocation, anonymous denied. No production access.');
} finally { await Promise.allSettled([admin.close(),a.close(),b.close()]);cluster.stop(); }
