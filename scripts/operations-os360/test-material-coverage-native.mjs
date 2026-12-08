/** Local canonical-schema test, all fixtures and operations rolled back.
 * Uses real GoTrue identities and the existing reservation RPC; no schema patch. */
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const admin=await nativeSession(v,'admin'), foreign=await nativeSession(v,'other_tenant');
const claims=s=>JSON.parse(Buffer.from(s.access_token.split('.')[1],'base64url').toString());
const literal=s=>"'"+s.replaceAll("'","''")+"'";
const id=n=>`d2000000-0000-4000-b000-${String(n).padStart(12,'0')}`;
const company='d2000000-0000-4000-a000-000000000002',g=id(9000),o=id(9001),w=id(9002),stock=id(9003),item=id(9004);
const auth=s=>`DO $auth$ BEGIN PERFORM set_config('request.jwt.claims',${literal(JSON.stringify(claims(s)))},true);END $auth$;SET LOCAL ROLE authenticated;`;
const source=nativeSql(v,`BEGIN;
SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
INSERT INTO orders(id,company_id,workflow_kind,description,order_code,assigned_to)VALUES('${g}','${company}','generale','OS360 materials fixture','OS360-MAT-TEST-G','${admin.user.id}');
INSERT INTO orders(id,company_id,workflow_kind,commessa_generale_id,description,order_code,assigned_to)VALUES('${o}','${company}','commessa','${g}','OS360 materials fixture child','OS360-MAT-TEST-C','${admin.user.id}');
INSERT INTO warehouses(id,company_id,name)VALUES('${w}','${company}','OS360 materials fixture warehouse');
INSERT INTO warehouse_stock(id,company_id,warehouse_id,name,quantity,unita_misura)VALUES('${stock}','${company}','${w}','OS360 materials fixture stock',12,'pz');
INSERT INTO order_items(id,order_id,name,quantity,unita_misura,status,natura_riga)VALUES('${item}','${o}','OS360 materials fixture item',20,'pz','da_ordinare','materiale');
INSERT INTO order_items(id,order_id,name,quantity,unita_misura,status,natura_riga)VALUES('${id(9006)}','${o}','OS360 competing demand',20,'pz','da_ordinare','materiale');
${auth(admin)}
SELECT json_build_object('nativeReservation',commessa_riserva_materiale('${g}','${item}','${stock}',12,0,'${id(9005)}'));
SELECT json_build_object('item',row_to_json(x))FROM(SELECT id,name,quantity,unita_misura,stock_item_id,warehouse_supply_quantity,warehouse_reserved_quantity,fulfillment_status FROM order_items WHERE id='${item}')x;
SELECT json_build_object('stock',row_to_json(x))FROM(SELECT id,quantity,quantity_reserved,quantity_available FROM warehouse_stock WHERE id='${stock}')x;
SELECT json_build_object('replay',commessa_riserva_materiale('${g}','${item}','${stock}',12,0,'${id(9005)}'));
DO $compete$ DECLARE denied boolean:=false;BEGIN
 BEGIN PERFORM commessa_riserva_materiale('${g}','${id(9006)}','${stock}',12,0,'${id(9007)}');EXCEPTION WHEN SQLSTATE 'PT409' THEN
 IF position('Prenotazione non disponibile' in SQLERRM)=0 THEN RAISE;END IF;denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Shared stock was allocated twice';END IF;
END $compete$;
SELECT json_build_object('competingReservation',coalesce(warehouse_reserved_quantity,0))FROM order_items WHERE id='${id(9006)}';
RESET ROLE;
${auth(foreign)}
SELECT json_build_object('foreignItemCount',count(*))FROM order_items WHERE id='${item}';
SELECT json_build_object('foreignStockCount',count(*))FROM warehouse_stock WHERE id='${stock}';
RESET ROLE;ROLLBACK;`);
const values=source.trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
const pick=key=>values.find(row=>key in row)?.[key];
assert.equal(pick('nativeReservation').da_ordinare,8);assert.equal(pick('nativeReservation').reserved,12);
assert.equal(pick('stock').quantity_available,0);assert.equal(pick('stock').quantity_reserved,12);assert.equal(pick('stock').quantity,12);
assert.deepEqual(pick('replay'),pick('nativeReservation'));assert.equal(pick('competingReservation'),0);assert.equal(pick('foreignItemCount'),0);assert.equal(pick('foreignStockCount'),0);
const bundle=await build({entryPoints:['src/lib/operations/materialCoverage.ts'],bundle:true,format:'esm',platform:'node',write:false,alias:{'@':resolve('src')},logLevel:'silent'});
const adapter=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].text).toString('base64'));
const result=adapter.operationalMaterialCoverage(pick('item'),{state:'ready',data:[]},{today:'2026-12-04'});
assert.equal(result.quantities.required,20);assert.equal(result.quantities.reserved,12);assert.equal(result.quantities.procurementRemaining,pick('nativeReservation').da_ordinare);assert.equal(result.quantities.stockOutsideReservation,0);
const after=nativeSql(v,`SELECT count(*)FROM orders WHERE id IN('${g}','${o}');`);assert.equal(Number(after.trim()),0);
console.log(JSON.stringify({ok:true,nativeAuth:true,nativeRLS:true,existingReservationRPC:true,required:20,reserved:12,purchaseResidual:8,replaySameReservation:true,foreignTenantDenied:true,fixturesRolledBack:true,competingDemandDenied:true,checks:14}));
