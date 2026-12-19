/** Repeatable labelled preview, genuine synthetic session; all triggers and RLS remain active. */
import {readFileSync} from 'node:fs';
import {loadNativeRuntime,nativeSql,assertNativeIsolation,nativeSession} from '../../dev/operations-os360-local/native-runtime.mjs';
const runtime=loadNativeRuntime();assertNativeIsolation(runtime);
const session=await nativeSession(runtime,'admin');
const claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));
if(claims.sub!==session.user.id||!claims.session_id)throw new Error('Actual native session required');
const quote=value=>"'"+value.replaceAll("'","''")+"'";
const context=`DO $ctx$ BEGIN PERFORM set_config('request.jwt.claims',${quote(JSON.stringify(claims))},true);PERFORM set_config('request.headers',${quote(JSON.stringify({'x-azienda-scheda':runtime.companyId}))},true);END $ctx$;SET LOCAL ROLE authenticated;SELECT public.os360_request_guard();`;
try{nativeSql(runtime,readFileSync('dev/operations-os360-local/seed-regia-preview.sql','utf8').replace('BEGIN;','BEGIN;\n'+context));console.log('Regia: labelled synthetic preview ready under actual GoTrue session and native RLS');}catch{console.error('Seed refused by native constraints or authorization; no bypass applied');process.exitCode=1;}
