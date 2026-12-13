/** Increment20 native check: next-approver bell reminders. Real GoTrue sessions, rollback only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { loadNativeRuntime, assertNativeIsolation, nativeSession, nativeSql } from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const contexts=[];
for(const key of ['admin','approver2','approver3']){const session=await nativeSession(v,key);const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));contexts.push(`SELECT set_config('os360.n.${key}',${quote(JSON.stringify(claims))},false);`);}
nativeSql(v,contexts.join('\n')+readFileSync('scripts/operations-os360/test-approvals-next-notify.sql','utf8'));
const leftovers=JSON.parse(nativeSql(v,"SELECT jsonb_build_object('flows',(SELECT count(*) FROM public.automation_flows WHERE id::text LIKE 'e20a0000-%'),'contacts',(SELECT count(*) FROM public.marketing_contacts WHERE id::text LIKE 'e20a0000-%'),'reminders',(SELECT count(*) FROM public.notifications n JOIN public.ai_action_proposals p ON p.id=n.entity_id WHERE n.type='operations_approval_turn' AND p.payload->'fence'->>'queue_id' LIKE 'e20a0000-%'));"));
if(leftovers.flows!==0||leftovers.contacts!==0||leftovers.reminders!==0)throw new Error('Fixture residue');
writeFileSync('work/operations-os360/increment20-native.json',JSON.stringify({pass:true,fixtureResidue:leftovers,syntheticOnly:true,rollback:true,providers:false,cases:['prepare notifies only level 1 with correct link/text/company','repeated prepare and re-fired trigger do not duplicate','switched-off flow sends nothing','vote closes own reminder and notifies only the next person','RLS: approver sees only own reminder','repeated vote denied and not duplicated','final approval: three reminders all read','rejection closes and notifies nobody else','revoked next approver not notified','expired request closes reminder without a new one','proposal expired by generic job closes reminder','trigger function not exposed; dedup index present']},null,2));
console.log('PASS increment20 native next-approver reminders; all changes rolled back');
