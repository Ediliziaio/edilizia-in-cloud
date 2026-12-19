/** Explicit synthetic preview only. Idempotent: existing user trial values are preserved.
 * No schema changes; real native settings/general/reservation procedures under GoTrue identity. */
import {writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const company='d2000000-0000-4000-a000-000000000002',session=await nativeSession(v,'admin');
if(v.companyId!==company)throw new Error('Only the synthetic OS360 Demo company is supported');
const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url').toString());
const literal=s=>"'"+s.replaceAll("'","''")+"'";
const id=n=>`d2000000-0000-4000-b000-${String(n).padStart(12,'0')}`;
const o=id(9101),warehouse=id(9102),stock=id(9103),item=id(9104),request=id(9105);
const output=nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
DO $auth$ BEGIN PERFORM set_config('request.jwt.claims',${literal(JSON.stringify(claims))},true);END $auth$;SET LOCAL ROLE authenticated;
DO $seed$ DECLARE g uuid;models text[];created_item uuid;BEGIN
 SELECT modelli_attivi INTO models FROM company_commesse_generali_settings WHERE company_id='${company}';
 IF NOT coalesce('appalto'=ANY(models),false) THEN PERFORM commesse_generali_impostazioni_salva('${company}',array_append(coalesce(models,ARRAY[]::text[]),'appalto'));END IF;
 SELECT id INTO g FROM orders WHERE company_id='${company}' AND order_code='OS360-MAT-PREVIEW-G' AND workflow_kind='generale' AND deleted_at IS NULL;
 IF g IS NULL THEN g:=commessa_generale_crea('${company}','appalto','Demo · Materiali e copertura operativa',NULL,NULL,'OS360-MAT-PREVIEW-G');END IF;
 INSERT INTO orders(id,company_id,workflow_kind,commessa_generale_id,description,order_code,assigned_to)
 VALUES('${o}','${company}','commessa',g,'Demo · Posa materiali','OS360-MAT-PREVIEW-C','${session.user.id}')ON CONFLICT(id)DO NOTHING;
 INSERT INTO warehouses(id,company_id,name)VALUES('${warehouse}','${company}','Demo · Deposito copertura materiali')ON CONFLICT(id)DO NOTHING;
 INSERT INTO warehouse_stock(id,company_id,warehouse_id,name,quantity,unita_misura)VALUES('${stock}','${company}','${warehouse}','Demo · Piastrelle di prova',12,'pz')ON CONFLICT(id)DO NOTHING;
 INSERT INTO order_items(id,order_id,name,quantity,unita_misura,status,natura_riga,data_fabbisogno)
 VALUES('${item}','${o}','Demo · Piastrelle per la posa',20,'pz','da_ordinare','materiale',CURRENT_DATE+3)ON CONFLICT(id)DO NOTHING RETURNING id INTO created_item;
 IF created_item IS NOT NULL THEN PERFORM commessa_riserva_materiale(g,'${item}','${stock}',12,0,'${request}');END IF;
END $seed$;
SELECT json_build_object('generalId',g.id,'childId','${o}','itemId','${item}','required',i.quantity,'reserved',i.warehouse_reserved_quantity,'allocated',i.warehouse_supply_quantity)
 FROM orders g JOIN order_items i ON i.id='${item}' WHERE g.company_id='${company}' AND g.order_code='OS360-MAT-PREVIEW-G' AND g.workflow_kind='generale' AND g.deleted_at IS NULL;
COMMIT;`);
const result=JSON.parse(output.trim().split('\n').filter(Boolean).at(-1));
result.url=`http://127.0.0.1:8086/azienda/ordini/${result.generalId}?scheda=cantiere&vista-cantiere=materiali&ambito-cantiere=__tutta__`;
writeFileSync('work/operations-os360/native/material-preview.json',JSON.stringify(result,null,2),{mode:0o600});
console.log(JSON.stringify(result));
