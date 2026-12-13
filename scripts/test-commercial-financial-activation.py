#!/usr/bin/env python3
"""Run unmodified full history/platform foundations plus real Arcore activation contracts.
Own wrapper only: all source migrations and production helpers remain untouched.
All containers use network none; fixtures are synthetic and rolled back.
"""
from pathlib import Path
import ast,hashlib,json,os,re,subprocess,sys
from migration_history_diagnostics import received_policy_diagnostics
ROOT=Path(__file__).resolve().parents[1]
CANONICAL=ROOT/'scripts/test-migration-history.py'
FIXTURE=ROOT/'scripts/fixtures/commercial-financial-activation.sql'
if subprocess.run(['docker','info','--format','{{.ServerVersion}}'],text=True,capture_output=True).returncode:
 print(json.dumps({'ok':False,'stage':'docker_preflight','reason':'local_daemon_unavailable','production':False}),flush=True)
 raise SystemExit(2)
def arcore_diagnostics(stderr):
 # Only controlled contract codes and catalog identifiers, never SQL/context.
 policy = received_policy_diagnostics(stderr)
 if policy:return policy
 for line in stderr.splitlines():
  if not re.search(r'(?:^|\s)ERROR:\s',line):continue
  code=re.search(r'\b(EIC_(?:FINANCIAL|MARGIN|COMMISSION|INSTALLMENT|COA|CONTO|CATEGORY|SUPPLIER_COA)_[A-Z_]+)\b(?:\s+((?:public|private)\.[a-z_][a-z_0-9]*))?',line)
  if code:return {'financial_contract':code[1],**({'function':code[2]} if code[2] else {})}
  for phrase in ('Unreviewed reader body drift','Reader boundary missing','Reader replacement hash mismatch','Reviewed mutator source changed','Reviewed native guard source changed','Writer ricezione pubblico assente','Writer ricezione assente','Writer ricezione diverso dalla versione verificata','Fonte costo ODA diversa dalla versione verificata','cannot change return type','permission denied','does not exist'):
   if phrase in line:return {'financial_error_class':phrase}
 return {}
def arcore_catalog_diagnostics(sql):
 # Only hashes, controlled signatures and role flags from the disposable replay.
 migration=ROOT/'supabase/migrations/20290807110000_commercial_financial_invoker_compatibility.sql'
 expected=re.findall(r"\('public\.([^']+)','([0-9a-f]{32})','([0-9a-f]{32})'\)",migration.read_text())
 if len(expected)!=35:return {'catalog_diagnostics':'unexpected_target_count'}
 values=','.join("('%s','%s','%s')"%(sig,clone,raw) for sig,clone,raw in expected)
 query="""WITH expected(signature,clone_hash,raw_hash) AS (VALUES %s)
 SELECT coalesce(json_agg(json_build_object('signature',e.signature,'clone_md5',md5(c.prosrc),'raw_md5',md5(r.prosrc),'invoker',NOT c.prosecdef,'authenticated',has_function_privilege('authenticated',c.oid,'EXECUTE'),'anon',has_function_privilege('anon',c.oid,'EXECUTE'))),'[]')
 FROM expected e JOIN pg_proc p ON p.oid=to_regprocedure('public.'||e.signature)
 LEFT JOIN pg_proc c ON c.pronamespace='private'::regnamespace AND c.proname='commercial_rls_rpc_'||p.oid AND c.proargtypes=p.proargtypes
 LEFT JOIN pg_proc r ON r.pronamespace='private'::regnamespace AND r.proname='commercial_raw_rpc_'||p.oid AND r.proargtypes=p.proargtypes
 WHERE md5(c.prosrc) IS DISTINCT FROM e.clone_hash OR md5(r.prosrc) IS DISTINCT FROM e.raw_hash OR c.prosecdef OR NOT has_function_privilege('authenticated',c.oid,'EXECUTE') OR has_function_privilege('anon',c.oid,'EXECUTE');"""%values
 try:
  result=sql('\\pset format unaligned\n\\pset tuples_only on\n'+query)
  drift=json.loads(result.stdout)
  margin_query="""SELECT coalesce(json_agg(json_build_object(
   'signature',p.oid::regprocedure::text,'public_owner',pg_get_userbyid(p.proowner),
   'raw_owner',pg_get_userbyid(r.proowner),'raw_md5',md5(r.prosrc),
   'raw_language',l.lanname,'raw_definer',r.prosecdef,
   'raw_result',pg_get_function_result(r.oid),
   'raw_auth',has_function_privilege('authenticated',r.oid,'EXECUTE'),
   'raw_anon',has_function_privilege('anon',r.oid,'EXECUTE'),
   'raw_service',has_function_privilege('service_role',r.oid,'EXECUTE'),
   'raw_grantees',(SELECT json_agg(a.grantee::regrole::text) FROM aclexplode(coalesce(r.proacl,acldefault('f',r.proowner))) a WHERE a.privilege_type='EXECUTE'),
   'base_owner',(SELECT pg_get_userbyid(relowner) FROM pg_class WHERE oid='private.office_order_economics_base'::regclass),
   'eval_owner',pg_get_userbyid(e.proowner),
   'eval_can_execute',has_function_privilege(e.proowner,r.oid,'EXECUTE'),
   'projection_can_execute',has_function_privilege(v.proowner,r.oid,'EXECUTE'),
   'raw_privileged_owner',(SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE oid=r.proowner)
  )),'[]')
  FROM pg_proc p JOIN pg_proc r ON r.pronamespace='private'::regnamespace
   AND r.proname='commercial_raw_rpc_'||p.oid AND r.proargtypes=p.proargtypes
  JOIN pg_language l ON l.oid=r.prolang
  JOIN pg_proc e ON e.oid='public.ordine_margine_valuta(uuid,text)'::regprocedure
  JOIN pg_proc v ON v.oid='private.office_order_economics_projection()'::regprocedure
  WHERE p.oid IN('public.marginalita_costo_oda(uuid)'::regprocedure,'public.oda_copertura_righe(uuid)'::regprocedure);"""
  margin=sql('\\pset format unaligned\n\\pset tuples_only on\n'+margin_query)
  commission_query="""SELECT coalesce(json_agg(json_build_object(
   'signature',p.oid::regprocedure::text,'owner',pg_get_userbyid(p.proowner),
   'body_md5',md5(p.prosrc),'result',pg_get_function_result(p.oid),
   'auth',has_function_privilege('authenticated',p.oid,'EXECUTE'),
   'anon',has_function_privilege('anon',p.oid,'EXECUTE'),
   'service',has_function_privilege('service_role',p.oid,'EXECUTE'),
   'grantees',(SELECT json_agg(a.grantee::regrole::text) FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE a.privilege_type='EXECUTE')
  )),'[]') FROM pg_proc p WHERE p.oid IN(
   'public.set_order_salesperson_commission_amount()'::regprocedure,
   'public.refresh_order_salespeople_commissions_from_order()'::regprocedure,
   'public.refresh_order_salespeople_commissions_from_installment()'::regprocedure,
   'public.log_order_salesperson_commission_changes()'::regprocedure,
   'public.ordine_margine_valuta(uuid,text)'::regprocedure,
   'public.tg_ordine_margine()'::regprocedure,
   'public.rata_data_da_evento()'::regprocedure,
   'public.allinea_fattura_da_rata()'::regprocedure,
   'private.office_write_allowed(text,text,jsonb,boolean)'::regprocedure);"""
  commission=sql('\\pset format unaligned\n\\pset tuples_only on\n'+commission_query)
  return {'replay_catalog_drift':drift,'margin_reader_metadata':json.loads(margin.stdout),'commission_trigger_metadata':json.loads(commission.stdout)}
 except (ValueError,subprocess.CalledProcessError):return {'catalog_diagnostics':'unavailable'}
def coa_catalog_diagnostics(sql):
 # Only catalog signatures, hashes, attributes and ACLs; never SQL bodies or customer rows.
 query="""WITH root AS (SELECT * FROM pg_proc WHERE oid=to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')), targets AS (
 SELECT p.* FROM pg_proc p,root r WHERE p.oid=r.oid OR(p.pronamespace='private'::regnamespace AND p.proname IN('commercial_raw_rpc_'||(regexp_match(r.prosrc,'public.commercial_guard_rpc_([0-9]+)'))[1],'commercial_rls_rpc_'||(regexp_match(r.prosrc,'public.commercial_guard_rpc_([0-9]+)'))[1])))
 SELECT coalesce(json_agg(json_build_object('signature',oid::regprocedure::text,'source_md5',md5(prosrc),'normalized_md5',md5(regexp_replace(prosrc,'(commercial_(guard|rls)_rpc_)[0-9]+',E'\\\\1OID','g')),'owner',pg_get_userbyid(proowner),'definer',prosecdef,'volatile',provolatile,'config',proconfig,'acl',proacl::text,'strict',proisstrict,'parallel',proparallel)),'[]')FROM targets;"""
 try:return {'coa_catalog':json.loads(sql('\\pset format unaligned\n\\pset tuples_only on\n'+query).stdout)}
 except (ValueError,subprocess.CalledProcessError):return {'coa_catalog':'unavailable'}

def assert_isolated_psql_runner(canonical_source):
 """The reviewed adapter starts a fresh psql process for every SQL call."""
 expected="""def run(args, **kwargs):
    return subprocess.run(args, text=True, capture_output=True, check=True, **kwargs)
def sql(content):
    return run(['docker','exec','-i',name,'psql','-X','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-q'], input=content)
"""
 reviewed={node.name:ast.dump(node,include_attributes=False)for node in ast.parse(expected).body}
 actual={node.name:ast.dump(node,include_attributes=False)for node in ast.parse(canonical_source).body if isinstance(node,ast.FunctionDef)and node.name in reviewed}
 if actual!=reviewed:raise RuntimeError('Fixture isolation: canonical psql adapter changed')

def assert_rollback_fixture(body):
 """Validate top-level transaction boundaries without interpreting PL/pgSQL."""
 visible=[];i=0
 while i<len(body):
  if body.startswith('--',i):
   end=body.find('\n',i+2);i=len(body)if end<0 else end+1;visible.append(' ');continue
  if body.startswith('/*',i):
   depth=1;i+=2
   while i<len(body)and depth:
    if body.startswith('/*',i):depth+=1;i+=2
    elif body.startswith('*/',i):depth-=1;i+=2
    else:i+=1
   if depth:raise ValueError('Unclosed fixture comment')
   visible.append(' ');continue
  if body[i]in("'",'"'):
   quote=body[i];i+=1;closed=False
   while i<len(body):
    if body[i]=='\\'and quote=="'":i+=2;continue
    if body[i]==quote:
     if i+1<len(body)and body[i+1]==quote:i+=2;continue
     i+=1;closed=True;break
    i+=1
   if not closed:raise ValueError('Unclosed fixture literal')
   visible.append(' VALUE ');continue
  dollar=re.match(r'\$(?:[a-zA-Z_][a-zA-Z_0-9]*)?\$',body[i:])if body[i]=='$'else None
  if dollar:
   end=body.find(dollar[0],i+len(dollar[0]))
   if end<0:raise ValueError('Unclosed fixture block')
   i=end+len(dollar[0]);visible.append(' BLOCK ');continue
  if body[i]=='\\':raise ValueError('Fixture psql command is not isolated')
  visible.append(body[i]);i+=1
 statements=[' '.join(part.upper().split())for part in ''.join(visible).split(';')if part.strip()]
 if len(statements)<2 or statements[0]!='BEGIN'or statements[-1]!='ROLLBACK':raise ValueError('Fixture needs explicit BEGIN/ROLLBACK')
 for statement in statements[1:-1]:
  if re.match(r'^(?:COMMIT|END|ABORT|BEGIN)\b|^(?:START|PREPARE) TRANSACTION\b',statement):raise ValueError('Fixture transaction escape')
  if statement.startswith('ROLLBACK')and not re.match(r'^ROLLBACK TO\b',statement):raise ValueError('Fixture early rollback')

def financial_fixture_name(fixture):
 allowed={'commercial-financial-activation.sql','imported-invoice-financial-projection.sql','imported-invoice-deadline-projection.sql','received-invoice-financial-readers.sql','master-oda-contracts.sql','master-imported-payments-contracts.sql','master-bank-imported-budget-contracts.sql','master-scadenza-imported-contracts.sql','master-scadenze-saldi-operativi-contracts.sql','master-imported-pn-provenance-contracts.sql','master-conto-generale-contracts.sql','master-audit-conti-rettifica.sql','master-conti-fornitore-contracts.sql'}
 return fixture.name if fixture.name in allowed else 'custom_activation_contract'

def fixture_schema_diagnostics(stderr):
 # Required-column failures expose catalog identifiers only, never failing rows.
 match=re.search(r'null value in column "([a-z_][a-z_0-9]{0,62})" of relation "([a-z_][a-z_0-9]{0,62})"',stderr)
 return {'fixture_schema':{'table':match[2],'column':match[1]}} if match else {}

def run_financial_contracts(sql,fixtures):
 # Read and validate every fixture BEFORE executing any of them. A malformed
 # future fixture cannot commit shared state and contaminate another contract.
 prepared=[]
 for fixture in fixtures:
  body=fixture.read_text()
  if fixture.name=='master-audit-conti-rettifica.sql':
   marker='/* EIC_AUDIT_REPAIR_COMMAND */'
   if body.count(marker)!=1:raise RuntimeError('Synthetic maintenance fixture marker changed')
   command=(ROOT/'scripts/sql/audit-conti-rettifica-verificata.sql').read_text()
   assert_rollback_fixture('BEGIN;'+command+'ROLLBACK;')
   body=body.replace(marker,command)
  try:assert_rollback_fixture(body)
  except ValueError:
   print(json.dumps({'ok':False,'stage':'post_replay_arcore_real_activation','fixture':financial_fixture_name(fixture),'contract':'fixture_isolation_not_proven','context_withheld':True}),flush=True)
   raise RuntimeError('Financial fixture isolation not proven')from None
  prepared.append((fixture,body))
 if not prepared:raise RuntimeError('Financial fixture list is empty')
 failures=0
 for fixture,body in prepared:
  try:sql('\\set VERBOSITY verbose\n'+body)
  except subprocess.CalledProcessError as exc:
   failures+=1
   # Only bounded identifiers/hashes and SQLSTATE survive. Never emit arbitrary
   # primary errors, SQL bodies, DETAIL, CONTEXT, parameters or paths.
   primary=next((line for line in(exc.stderr or '').splitlines()if re.match(r'^(?:psql:[^\r\n]*:\s*)?ERROR:\s',line)), '')
   code=re.search(r'\b(EIC_(?:ARCORE|MASTER|SCADENZA|SCADENZE)_[A-Z0-9_]{1,100})\b',primary)
   state=re.search(r'ERROR:\s+([A-Z0-9]{5}):\s',primary)
   routines=list(dict.fromkeys(re.findall(r'(?m)^(?:CONTEXT:\s*)?(?:PL/pgSQL|SQL) function (?:(?:public|private|auth)\.)?"?([a-z_][a-z_0-9]{0,62})"?(?:\(|\s+(?:statement|line))',exc.stderr or '')))[:16]
   rpc_sources=[]
   for routine in routines:
    match=re.fullmatch(r'commercial_(?:rls|raw|guard)_rpc_([0-9]{1,10})',routine)
    if match:
     try:
      result=sql('\\pset format unaligned\n\\pset tuples_only on\nSELECT oid::regprocedure::text FROM pg_proc WHERE oid='+match[1]+';')
      entry=result.stdout.strip()
      if re.fullmatch(r'(?:public\.|private\.)?[a-z_][a-z_0-9]{0,62}\([a-z_0-9,. ()\[\]]{0,300}\)',entry):rpc_sources.append({'routine':routine,'entrypoint':entry})
     except subprocess.CalledProcessError:pass
   print(json.dumps({'ok':False,'stage':'post_replay_arcore_real_activation','fixture':financial_fixture_name(fixture),'contract':code[1]if code else 'fixture_sql_failure','context_withheld':True,'sqlstate':state[1]if state else None,'synthetic_routines':routines,'synthetic_rpc_sources':rpc_sources,**fixture_schema_diagnostics(exc.stderr or ''),**arcore_diagnostics(exc.stderr or '')}),flush=True)
 if failures:
  raise RuntimeError('Financial contracts failed: '+str(failures)+' of '+str(len(prepared))+' fixtures; SQL context withheld')from None

source=CANONICAL.read_text()
assert_isolated_psql_runner(source)
diagnostic_anchor='\n            metadata.update(extension_metadata())'
if source.count(diagnostic_anchor)!=1:raise SystemExit('Canonical diagnostic hook changed')
source=source.replace(diagnostic_anchor,diagnostic_anchor+'\n            metadata.update(arcore_diagnostics(result.stderr))\n            if metadata["file"]=="20290813000000_fattura_conto_generale_piano.sql": metadata.update(coa_catalog_diagnostics(sql))\n            if applied and applied[-1]=="20290807110000_commercial_financial_invoker_compatibility.sql": metadata.update(arcore_catalog_diagnostics(sql))')
anchor="        stage = 'post_replay_guards'"
if source.count(anchor)!=1:
 raise SystemExit('Canonical replay hook changed; review wrapper before running')
hook=r"""        stage = 'post_replay_arcore_real_activation'
        run_financial_contracts(sql,[Path(ARCORE_ACTIVATION_FIXTURE), ROOT/'scripts/fixtures/imported-invoice-financial-projection.sql', ROOT/'scripts/fixtures/imported-invoice-deadline-projection.sql', ROOT/'scripts/fixtures/received-invoice-financial-readers.sql', ROOT/'scripts/fixtures/master-oda-contracts.sql', ROOT/'scripts/fixtures/master-imported-payments-contracts.sql', ROOT/'scripts/fixtures/master-bank-imported-budget-contracts.sql', ROOT/'scripts/fixtures/master-scadenza-imported-contracts.sql', ROOT/'scripts/fixtures/master-scadenze-saldi-operativi-contracts.sql', ROOT/'scripts/fixtures/master-imported-pn-provenance-contracts.sql', ROOT/'scripts/fixtures/master-conto-generale-contracts.sql', ROOT/'scripts/fixtures/master-audit-conti-rettifica.sql', ROOT/'scripts/fixtures/master-conti-fornitore-contracts.sql'])
        print(json.dumps({'ok':True,'stage':stage,'synthetic':True,'rolled_back':True}),flush=True)
"""
# Original __file__ preserves canonical ROOT and official platform extraction.
sys.path.insert(0,str(ROOT/'scripts'));os.chdir(ROOT)
print(json.dumps({'runner':'canonical full-history + Arcore contract','canonical_sha256':hashlib.sha256(source.encode()).hexdigest(),'fixture_sha256':hashlib.sha256(FIXTURE.read_bytes()).hexdigest(),'production':False}),flush=True)
exec(compile(source.replace(anchor,hook+anchor),str(CANONICAL),'exec'),{'__file__':str(CANONICAL),'__name__':'__main__','ARCORE_ACTIVATION_FIXTURE':str(FIXTURE),'arcore_diagnostics':arcore_diagnostics,'coa_catalog_diagnostics':coa_catalog_diagnostics,'arcore_catalog_diagnostics':arcore_catalog_diagnostics,'run_financial_contracts':run_financial_contracts})
