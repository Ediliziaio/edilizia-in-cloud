/** Native absence-after-publication scenario, one real transaction, ALWAYS ROLLBACK. */
import assert from'node:assert/strict';
import{readFileSync,writeFileSync}from'node:fs';
import{loadNativeRuntime,assertNativeIsolation,nativeSession,nativeSql}from'../../dev/operations-os360-local/native-runtime.mjs';
const v=loadNativeRuntime();assertNativeIsolation(v);const preview=JSON.parse(readFileSync('work/operations-os360/native/readiness-preview.json'));
const session=await nativeSession(v,'admin'),claims=JSON.parse(Buffer.from(session.access_token.split('.')[1],'base64url'));
const quote=s=>"'"+s.replaceAll("'","''")+"'";
const company=preview.companyId,day=preview.giorno,event='d2000000-0000-4000-b000-000000011001',person='d2000000-0000-4000-a000-000000000212';
assert.match(company,/^[0-9a-f-]{36}$/i);assert.match(day,/^\d{4}-\d{2}-\d{2}$/);
const context=`DO $ctx$ BEGIN PERFORM set_config('request.jwt.claims',${quote(JSON.stringify(claims))},true);PERFORM set_config('request.headers',${quote(JSON.stringify({'x-azienda-scheda':company}))},true);END $ctx$; SET LOCAL ROLE authenticated;`;
const sql=`BEGIN;SET LOCAL lock_timeout='3s';SET LOCAL statement_timeout='30s';${context}
DO $scenario$ DECLARE before jsonb;after jsonb;proof jsonb;BEGIN
 before:=public.programmazione_leggi('${company}','${day}');
 IF before->>'stato'<>'bozza' THEN RAISE EXCEPTION 'Expected dedicated synthetic draft; no changes made';END IF;
 PERFORM public.programmazione_pubblica('${company}','${day}',(before->>'versione')::integer);
 after:=public.programmazione_leggi('${company}','${day}');IF after->>'stato'<>'pubblicata' THEN RAISE EXCEPTION 'Native publication not confirmed';END IF;
 INSERT INTO public.hr_assenze_eventi(id,company_id,hr_profilo_id,tipo,data_inizio,data_fine)VALUES('${event}','${company}','${person}','malattia','${day}','${day}');
 proof:=public.programmazione_verifica_giorni('${company}',jsonb_build_array(jsonb_build_object('giorno','${day}','interventi',after->'interventi')));
 IF NOT EXISTS(SELECT 1 FROM jsonb_array_elements(proof->'problemi')p WHERE p->>'tipo'='assenza'AND p->>'personaId'='${person}'AND(p->>'bloccante')::boolean)THEN RAISE EXCEPTION 'Native preflight missed newly registered unavailability';END IF;
 IF proof::text LIKE '%malattia%' THEN RAISE EXCEPTION 'Native preflight revealed medical category';END IF;
END $scenario$;
ROLLBACK;`;
nativeSql(v,sql);
// Post-rollback verification runs with the same genuine actor context too.
const checked=nativeSql(v,`BEGIN;${context}SELECT(public.programmazione_leggi('${company}','${day}')->>'stato')='bozza',NOT EXISTS(SELECT 1 FROM public.hr_assenze_eventi WHERE id='${event}');ROLLBACK;`);
assert.ok(checked.includes('t|t'));
const report={nativeGoTrue:true,nativeRLS:true,nativePublicationInsideRollback:true,absenceAddedAfterPublicationDetected:true,medicalCauseNotReturned:true,rolledBack:true,checks:5};writeFileSync('work/operations-os360/readiness-absence-native-report.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));
