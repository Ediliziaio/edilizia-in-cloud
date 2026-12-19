/** Increment21 native check: approval followup (expiry, reminders, escalation, outcome). Real GoTrue sessions, rollback only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { loadNativeRuntime, assertNativeIsolation, nativeSession, nativeSql } from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const contexts=[];
for(const key of ['admin','approver2','approver3']){const session=await nativeSession(v,key);const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));contexts.push(`SELECT set_config('os360.f.${key}',${quote(JSON.stringify(claims))},false);`);}
nativeSql(v,contexts.join('\n')+readFileSync('scripts/operations-os360/test-approvals-followup.sql','utf8'));
const leftovers=JSON.parse(nativeSql(v,"SELECT jsonb_build_object('flows',(SELECT count(*) FROM public.automation_flows WHERE id::text LIKE 'e21a0000-%'),'contacts',(SELECT count(*) FROM public.marketing_contacts WHERE id::text LIKE 'e21a0000-%'),'reminders',(SELECT count(*) FROM public.notifications n JOIN public.ai_action_proposals p ON p.id=n.entity_id WHERE n.type='operations_approval_turn' AND p.payload->'fence'->>'queue_id' LIKE 'e21a0000-%'));"));
if(leftovers.flows!==0||leftovers.contacts!==0||leftovers.reminders!==0)throw new Error('Fixture residue');
writeFileSync('work/operations-os360/increment21-native.json',JSON.stringify({pass:true,fixtureResidue:leftovers,syntheticOnly:true,rollback:true,providers:false,cases:['A first turn','B nothing at 30 min','C one reminder at 61 min (two passes)','D one escalation to the author at 121 min, correct text/link','K alerts switched off: nothing','F vote closes reminders, the timer restarts at step 2, one escalation per step','I approval: one outcome, no duplicates','H rejection: rifiutata outcome','G expiry without vote: reminders closed, one scaduta outcome','J permission changed: request invalid, nobody called, author informed once','X5 approver moving own alert date does not stop reminders','G expired handled once, escalation closed','G2 expiry seen by worker reported as scaduta','X2 generic proposal expiry closes reminders and escalations','Z closed functions']},null,2));
console.log('PASS increment21 native approval followup; all changes rolled back');
