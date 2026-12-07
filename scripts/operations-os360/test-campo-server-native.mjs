import {spawnSync,spawn}from'node:child_process';
import assert from'node:assert/strict';
import{randomUUID}from'node:crypto';
const container=process.argv[2];if(!/^eic-history-[a-f0-9]{10}$/.test(container??''))throw new Error('Passa esplicitamente il container canonico locale eic-history-<hash>');
const C='d2000000-0000-4000-a000-000000000002',B='d2000000-0000-4000-a000-000000000003',U='d2000000-0000-4000-a000-000000000012',W='d2000000-0000-4000-a000-000000000013',R='d2000000-0000-4000-a000-000000000014',O='d2000000-0000-4000-a000-000000000020',OB='d2000000-0000-4000-a000-000000000021';
const args=['--context','colima','exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-U','supabase_admin','-d','postgres'];
function raw(sql){return spawnSync('docker',args,{input:sql,encoding:'utf8',maxBuffer:2e6});}
function admin(sql){const r=raw(sql);if(r.status!==0)throw new Error(r.stderr||'PostgreSQL process failed');return r.stdout.trim();}
const sessions=new Map([U,W,R].map(u=>[u,admin(`select id from auth.sessions where user_id='${u}' and(not_after is null or not_after>now())order by created_at desc limit 1;`)]));
for(const[u,s]of sessions)assert.match(s,/^[a-f0-9-]{36}$/,'Serve una sessione GoTrue reale per '+u);
const day=admin("select(now()at time zone'Europe/Rome')::date;");
const claims=(u=U,session=sessions.get(u))=>JSON.stringify({sub:u,role:'authenticated',session_id:session});
const auth=(sql,u=U)=>`begin;set local role authenticated;set local "request.jwt.claims"='${claims(u)}';${sql};rollback;`;
let passed=0;async function test(label,fn){await fn();passed++;console.log('PASS '+label);}
function query(sql,u=U){const r=raw(auth(sql,u));assert.equal(r.status,0,r.stderr);return r.stdout.trim();}
function deny(sql,state='42501',u=U){const r=raw(auth(sql,u));assert.notEqual(r.status,0,'Denial expected');assert.ok(r.stderr.includes(state),r.stderr);}
const save=(request,revision=0,state='nessuna_necessita_dichiarata',company=C,order=O)=>`public.campo_fine_giornata_materiali_salva('${company}','${order}','${day}','${state}',${revision},'${request}')`;
await test('public wrappers are INVOKER and not executable by anon',()=>{for(const name of['campo_fine_giornata_stato','campo_fine_giornata_materiali_salva','campo_voce_ricevuta','campo_voce_avvia','campo_voce_provider_avvia','campo_voce_concludi'])assert.equal(admin(`select bool_and(not prosecdef and not has_function_privilege('anon',oid,'execute'))from pg_proc where pronamespace='public'::regnamespace and proname='${name}';`),'t');});
await test('responsible Campo role reads scoped DTO without raw table grant',()=>{const v=JSON.parse(query(`select public.campo_fine_giornata_stato('${C}','${day}')`));assert.equal(v.company_id,C);assert.equal(v.user_id,U);assert.ok(v.cantieri.some(c=>c.order_id===O));assert.ok(v.cantieri.every(c=>c.order_id!==OB));});
await test('direct receipt tables stay closed',()=>deny('select * from private.campo_materiali_fine_giornata'));
await test('foreign company and foreign order are denied',()=>{deny(`select public.campo_fine_giornata_stato('${B}','${day}')`);deny(`select ${save(randomUUID(),0,'non_risposto',C,OB)}`);});
await test('ordinary worker cannot impersonate responsible via metadata',()=>deny(`select ${save(randomUUID())}`,'42501',W));
await test('declaration returns revision and replay receipt without another write',()=>{const request=randomUUID();const r=raw(auth(`select ${save(request)};select ${save(request)}`));assert.equal(r.status,0,r.stderr);const rows=r.stdout.trim().split('\n').map(JSON.parse);assert.equal(rows[0].revision,1);assert.deepEqual(rows[1],rows[0]);});
await test('stale device cannot overwrite a later declaration',()=>{const r=raw(auth(`select ${save(randomUUID())};select ${save(randomUUID())}`));assert.notEqual(r.status,0);assert.ok(r.stderr.includes('40001'),r.stderr);});
await test('same request cannot be reused for a different payload',()=>{const id=randomUUID();const r=raw(auth(`select ${save(id)};select ${save(id,0,'non_risposto')}`));assert.notEqual(r.status,0);assert.ok(r.stderr.includes('22023'),r.stderr);});
await test('canonical read-only actor may not mutate',()=>{assert.equal(query(`select public.utente_sola_lettura('${C}')`,R),'t');deny(`select ${save(randomUUID())}`,'42501',R);});
await test('blocked after login prevents mutation',()=>{const r=raw(`begin;update public.profiles set is_blocked=true where id='${U}';set local role authenticated;set local "request.jwt.claims"='${claims()}';select ${save(randomUUID())};rollback;`);assert.notEqual(r.status,0);assert.ok(r.stderr.includes('42501'),r.stderr);});
await test('revoked GoTrue session denies cached JWT claims',()=>{const r=raw(`begin;delete from auth.sessions where id='${sessions.get(U)}';set local role authenticated;set local "request.jwt.claims"='${claims()}';select public.campo_fine_giornata_stato('${C}','${day}');rollback;`);assert.notEqual(r.status,0);assert.ok(r.stderr.includes('42501'),r.stderr);});
const op=randomUUID(),manifest={audio_path:`${U}/${day}/${op}.webm`,audio_sha256:'a'.repeat(64),duration_sec:10};
const claimSql=`public.campo_voce_avvia('${C}','${op}','${O}','${day}','${JSON.stringify(manifest)}')`;
await test('voice claim/activation/final draft are atomic and replay without duplicate draft',()=>{const r=raw(auth(`do $$declare a jsonb;b jsonb;c jsonb;begin a:=${claimSql};if a->>'stato'<>'claimed'then raise exception 'not claimed';end if;b:=${claimSql};if b->>'stato'<>'prepared'then raise exception 'duplicate claim';end if;if not public.campo_voce_provider_avvia('${C}','${op}',(a->>'claim_token')::uuid)then raise exception 'activation missing';end if;if public.campo_voce_provider_avvia('${C}','${op}',(a->>'claim_token')::uuid)then raise exception 'duplicate activation';end if;b:=public.campo_voce_concludi('${C}','${op}',(a->>'claim_token')::uuid,'{"trascrizione":"Posa locale","dati_estratti":{"lavorazione":"Posa"}}');c:=public.campo_voce_concludi('${C}','${op}',(a->>'claim_token')::uuid,'{"trascrizione":"Posa locale","dati_estratti":{"lavorazione":"Posa"}}');if b<>c then raise exception 'different receipt';end if;if not exists(select 1 from public.rapportini_vocali where id=(b->>'rapportino_id')::uuid and operaio_id='${U}'and company_id='${C}'and stato='bozza')then raise exception 'canonical draft not found';end if;end$$`));assert.equal(r.status,0,r.stderr);});
await test('client cannot attest a registered safety alert',()=>deny(`select public.campo_voce_avviso_stato('${C}','${U}','${op}','${randomUUID()}','registered')`));
await test('foreign voice order cannot be claimed',()=>deny(`select public.campo_voce_avvia('${C}','${randomUUID()}','${OB}','${day}','{}')`));
await test('processing outcome is never blindly re-claimed',()=>{const r=raw(`begin;set local "request.jwt.claims"='${claims()}';set local role authenticated;do $$declare a jsonb;b jsonb;begin a:=${claimSql};perform public.campo_voce_provider_avvia('${C}','${op}',(a->>'claim_token')::uuid);b:=${claimSql};if b->>'stato'<>'processing' or b?'claim_token'then raise exception 'processing reclaimed';end if;end$$;rollback;`);assert.equal(r.status,0,r.stderr);});
// Two real PostgreSQL sessions exercise lock/commit races. Only new synthetic rows are committed;
// exact company/user/day/request keys are removed in finally, never an existing declaration.
const future=admin("select(now()at time zone'Europe/Rome')::date+1;");
function parallel(sql){return new Promise(resolve=>{const p=spawn('docker',args,{stdio:['pipe','pipe','pipe']});let stdout='',stderr='';p.stdout.on('data',s=>stdout+=s);p.stderr.on('data',s=>stderr+=s);p.on('close',status=>resolve({status,stdout,stderr}));p.stdin.end(sql);});}
for(const same of[true,false])await test(same?'concurrent same request returns one persisted receipt':'concurrent different requests cannot both overwrite revision zero',async()=>{
 const a=randomUUID(),b=same?a:randomUUID();
 assert.equal(admin(`select count(*)from private.campo_materiali_fine_giornata where company_id='${C}'and order_id='${O}'and giorno='${future}'and scope_key='user:${U}';`),'0','Concurrency probe needs a new synthetic day declaration');
 const stmt=id=>`begin;set local role authenticated;set local "request.jwt.claims"='${claims()}';select public.campo_fine_giornata_materiali_salva('${C}','${O}','${future}','nessuna_necessita_dichiarata',0,'${id}');select pg_sleep(0.2);commit;`;
 try{const results=await Promise.all([parallel(stmt(a)),parallel(stmt(b))]);
  if(same){assert.ok(results.every(r=>r.status===0),JSON.stringify(results));const values=results.map(r=>JSON.parse(r.stdout.trim().split('\n')[0]));assert.deepEqual(values[0],values[1]);}
  else{assert.equal(results.filter(r=>r.status===0).length,1,JSON.stringify(results));assert.ok(results.find(r=>r.status!==0).stderr.includes('40001'));}
  assert.equal(admin(`select revision from private.campo_materiali_fine_giornata where company_id='${C}'and order_id='${O}'and giorno='${future}'and scope_key='user:${U}';`),'1');
 }finally{admin(`begin;delete from private.campo_materiali_ricevute where company_id='${C}'and user_id='${U}'and request_id in('${a}','${b}');delete from private.campo_materiali_fine_giornata where company_id='${C}'and order_id='${O}'and giorno='${future}'and scope_key='user:${U}';commit;`);}
});
console.log(JSON.stringify({passed,nativePostgres:true,canonicalHelpers:true,realGoTrueSessionRows:true,all_mutations_rolled_back_except_scoped_synthetic_concurrency_cleanup:true,providerCalls:0}));
