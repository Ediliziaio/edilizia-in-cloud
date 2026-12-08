/** Native GoTrue/PostgREST and transactional receipt verification; synthetic local data only. */
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {loadNativeRuntime,assertNativeIsolation,nativeSession,nativeRequest,nativeSql} from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const fixture=JSON.parse(readFileSync('work/operations-os360/native/selective-approvals-preview.json'));assert.equal(v.companyId,fixture.companyId);const C=fixture.companyId,F=fixture.flowId;
const admin=await nativeSession(v,'admin'),claims=JSON.parse(Buffer.from(admin.access_token.split('.')[1],'base64url').toString());
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
async function rpc(name,args,session=admin){const r=await nativeRequest(v,v.ports.rest,'/rpc/'+name,'POST',args,{'Content-Type':'application/json',Authorization:'Bearer '+session.access_token,'x-azienda-scheda':C});return {status:r.status,data:JSON.parse(r.body.toString())};}
const list=await rpc('operations_approvals_list',{p_company:C,p_flow:F});assert.equal(list.status,200);assert.equal(list.data.length,2);assert(list.data.every(p=>p.preview_verified===true&&p.state==='pending'));assert.deepEqual(new Set(list.data.map(p=>p.effective_action.title)),new Set(fixture.cases.map(p=>p.title)));
const directory=await rpc('operations_approval_approvers',{p_company:C,p_flow:F});assert.equal(directory.status,200);assert.equal(directory.data.schema_version,1);assert(directory.data.approvers.some(a=>a.id===admin.user.id));assert(directory.data.approvers.every(a=>Object.keys(a).every(k=>['id','name'].includes(k))));
const other=v.actors.find(a=>a.id.endsWith('000000000016'));const foreign=await nativeSession(v,other.key);const denied=await rpc('operations_approval_approvers',{p_company:C,p_flow:F},foreign);assert([401,403].includes(denied.status));
const queues=fixture.cases.map(p=>p.queue),token='d2000000-0000-4000-b000-000000018999';
const sql=`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';
SELECT set_config('request.jwt.claims',${quote(JSON.stringify(claims))},true),set_config('request.jwt.claim.sub',${quote(admin.user.id)},true),set_config('request.jwt.claim.role','authenticated',true),set_config('request.headers',${quote(JSON.stringify({'x-azienda-scheda':C}))},true);
SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();
DO $test$ DECLARE a jsonb;b jsonb;r jsonb;BEGIN
 SELECT value INTO a FROM jsonb_array_elements(public.operations_approvals_list('${C}','${F}')) WHERE value->'effective_action'->>'title'=${quote(fixture.cases[0].title)};
 SELECT value INTO b FROM jsonb_array_elements(public.operations_approvals_list('${C}','${F}')) WHERE value->'effective_action'->>'title'=${quote(fixture.cases[1].title)};
 IF a IS NULL OR b IS NULL THEN RAISE EXCEPTION 'Independent proposals missing';END IF;
 r:=public.operations_approval_decide('${C}',(a->>'proposal_id')::uuid,a->>'hash','approved');IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Selective approval failed';END IF;
 r:=public.operations_approval_decide('${C}',(b->>'proposal_id')::uuid,b->>'hash','rejected');IF r->>'changed'<>'true' THEN RAISE EXCEPTION 'Selective rejection failed';END IF;
 IF public.operations_approval_decide('${C}',(a->>'proposal_id')::uuid,a->>'hash','approved')->>'changed'<>'false' THEN RAISE EXCEPTION 'Duplicate decision accepted';END IF;
END $test$;
RESET ROLE;SELECT set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $test$ BEGIN
 IF public.operations_approval_claim('${C}','${queues[0]}','${token}')->>'claimed'<>'true' THEN RAISE EXCEPTION 'Approved claim denied';END IF;
 IF public.operations_approval_claim('${C}','${queues[0]}','d2000000-0000-4000-b000-000000018998')->>'claimed'<>'false' THEN RAISE EXCEPTION 'Duplicate claim accepted';END IF;
 IF public.operations_approval_claim('${C}','${queues[1]}','${token}')->>'claimed'<>'false' THEN RAISE EXCEPTION 'Rejected proposal claimed';END IF;
 IF NOT public.operations_approval_verify('${C}','${queues[0]}','${token}') THEN RAISE EXCEPTION 'Current approved receipt denied';END IF;
END $test$;
RESET ROLE;DELETE FROM auth.sessions WHERE id=${quote(claims.session_id)};
SELECT set_config('request.jwt.claim.role','service_role',true);SET LOCAL ROLE service_role;
DO $test$ BEGIN IF public.operations_approval_verify('${C}','${queues[0]}','${token}') THEN RAISE EXCEPTION 'Revoked approver session accepted';END IF;END $test$;
ROLLBACK;`;
nativeSql(v,sql);
const after=await rpc('operations_approvals_list',{p_company:C,p_flow:F});assert.equal(after.status,200);assert(after.data.every(p=>p.state==='pending'));
const report={syntheticOnly:true,checksPassed:11,checks:['current-source canonical previews','minimal eligible approver directory','cross-tenant directory denied','selective approve A','selective reject B','duplicate decision denied','approved claim succeeds once','duplicate claim denied','rejected claim denied','current receipt verified and revoked session denied','transaction rollback preserves both pending proposals'],providerCalls:false};writeFileSync('work/operations-os360/increment18-native-selective.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
