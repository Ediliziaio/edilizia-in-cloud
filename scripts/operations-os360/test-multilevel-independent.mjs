/** Independent native review: actual GoTrue sessions, isolated replay DB, rollback only. */
import { readFileSync, writeFileSync } from 'node:fs';
import { loadNativeRuntime, assertNativeIsolation, nativeSession, nativeSql } from '../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);
const quote=s=>"'"+String(s).replaceAll("'","''")+"'";
const contexts=[];for(const key of ['approver2','approver3']){const session=await nativeSession(v,key);const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));contexts.push(`SELECT set_config('os360.review.${key}',${quote(JSON.stringify(claims))},false);`);}
nativeSql(v,contexts.join('\n')+readFileSync('scripts/operations-os360/test-multilevel-independent.sql','utf8'));
const levels=[{label:'Responsabile',approver_id:'d2000000-0000-4000-a000-000000001910'},{label:'Direzione',approver_id:'d2000000-0000-4000-a000-000000001911'}];
const policy={mode:'approval',approval_levels:levels};
const invalid=[
 {...policy,approval_levels:null},{...policy,approval_levels:[]},{...policy,approval_levels:[levels[0]]},
 {...policy,mode:'automatic'},{...policy,approver_ids:[levels[0].approver_id]},
 {...policy,approval_levels:[levels[0],{...levels[1],approver_id:levels[0].approver_id.toUpperCase()}]},
 {...policy,approval_levels:[{...levels[0],label:'😀'.repeat(61)},levels[1]]},
 {...policy,approval_levels:[{...levels[0],label:'   '},levels[1]]},
 {...policy,approval_levels:[{...levels[0],unexpected:true},levels[1]]},
];
nativeSql(v,`BEGIN;DO $shape$ DECLARE config jsonb;denied boolean;BEGIN
 IF jsonb_array_length(private.operations_approval_levels(${quote(JSON.stringify({...policy,approval_levels:[{...levels[0],label:'😀'.repeat(40)},levels[1]]}))}::jsonb))<>2 THEN RAISE EXCEPTION 'Unicode label denied';END IF;
 FOR config IN SELECT value FROM jsonb_array_elements(${quote(JSON.stringify(invalid))}::jsonb) LOOP
 denied:=false;BEGIN PERFORM private.operations_approval_levels(config);EXCEPTION WHEN OTHERS THEN denied:=true;END;
 IF NOT denied THEN RAISE EXCEPTION 'Malformed level policy accepted';END IF;
 END LOOP;END $shape$;ROLLBACK;`);
const leftovers=JSON.parse(nativeSql(v,"SELECT jsonb_build_object('flows',(SELECT count(*) FROM public.automation_flows WHERE id='e19b0000-0000-4000-a000-000000000006'),'contacts',(SELECT count(*) FROM public.marketing_contacts WHERE id='e19b0000-0000-4000-a000-000000000008'));"));if(leftovers.flows!==0||leftovers.contacts!==0)throw new Error('Review fixture residue');
writeFileSync('work/operations-os360/increment19-independent-native.json',JSON.stringify({pass:true,fixtureResidue:leftovers,shapeNegatives:invalid.length,unicodeCodepointParity:true,syntheticOnly:true,rollback:true,providers:false,cases:['out-of-order denied','first vote remains pending','revoked first session blocks second vote','complete chain claim succeeds once','duplicate claim denied','revoked first role blocks claimed verification','archived source blocks claimed verification','revoked first session blocks claimed verification','early rejection terminates and DTO matches','private single-stage backups inaccessible']},null,2));
console.log('PASS independent native multilayer review; all changes rolled back');
