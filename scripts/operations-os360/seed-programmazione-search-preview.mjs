/** Synthetic catalogue fixtures only; existing IDs/data are never overwritten. */
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const C='d2000000-0000-4000-a000-000000000002';assert.equal(v.companyId,C);
const session=await nativeSession(v,'admin'),claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url').toString());
const quote=s=>"'"+String(s).replaceAll("'","''")+"'",id=n=>`d2000000-0000-4000-b000-${String(n).padStart(12,'0')}`;
const customer=id(17900);
const records=Array.from({length:18},(_,n)=>({id:id(17001+n),code:`OS17CAT-${String(n+1).padStart(2,'0')}`,status:n>=16?'completato':null,old:n===14||n===15}));
const values=records.map((r,n)=>`(${quote(r.id)},${quote(C)},${quote(customer)},${quote(`Demo · Ricerca paginata ${String(n+1).padStart(2,'0')}`)},${quote(r.code)},${r.status?quote(r.status):'NULL'},${r.old?"CURRENT_DATE-60":"CURRENT_DATE-1"},${quote(session.user.id)},'commessa')`).join(',');
nativeSql(v,`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='15s';
DO $ctx$ BEGIN PERFORM set_config('request.jwt.claims',${quote(JSON.stringify(claims))},true);PERFORM set_config('request.headers',${quote(JSON.stringify({'x-azienda-scheda':C}))},true);END $ctx$;
SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();
INSERT INTO public.profiles(id,company_id,first_name,last_name,email,is_business,business_name,portal_disabled,is_blocked)
VALUES(${quote(customer)},${quote(C)},'Demo','ClienteSoloRicerca17','os17-catalogue@example.invalid',true,'Demo · ClienteSoloRicerca17',true,true) ON CONFLICT(id) DO NOTHING;
INSERT INTO public.orders(id,company_id,customer_id,description,order_code,status,created_at,assigned_to,workflow_kind) VALUES ${values} ON CONFLICT(id) DO NOTHING;
COMMIT;`);
const report={syntheticOnly:true,companyId:C,customerId:customer,search:'OS17CAT',customerOnlySearch:'ClienteSoloRicerca17',records,createdRecentOpen:14,createdOldOpen:2,createdRecentCompleted:2,publication:false,providerSends:false};
writeFileSync('work/operations-os360/native/search-preview.json',JSON.stringify(report,null,2));console.log(JSON.stringify({syntheticOnly:true,fixtureOrders:records.length,open:16,completed:2,oldOpen:2,search:report.search}));
