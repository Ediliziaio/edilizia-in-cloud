#!/usr/bin/env python3
"""Replay every checked-in migration in an isolated, networkless PostgreSQL.
No hosted project, credentials, data copy, cron execution or paid branch is used.
Requires Docker; images can be preloaded. Errors report filenames, never SQL.
"""
from pathlib import Path
import hashlib, json, os, re, subprocess, tempfile, time, uuid
from migration_history_diagnostics import extension_diagnostics, final_contract_diagnostics, guard_diagnostics, pn_insert_catalog_query, pn_insert_catalog_diagnostics, scadenze_finite_error_diagnostics
from migration_history_images import pull_image
from authorization.migration_diagnostics import FILES as ORDER_RPC_FILES, order_rpc_catalog_query, order_rpc_catalog_diagnostics
from authorization.migration_diagnostics import READ_FILE as ORDER_READ_FILE, order_read_catalog_query, order_read_catalog_diagnostics
from authorization.migration_diagnostics import ECONOMIC_FILE as ORDER_ECONOMIC_FILE, order_economic_catalog_query, order_economic_catalog_diagnostics
from migration_history_diagnostics import synthetic_fixture_diagnostics
from rollback_fixture import run_rollback_fixtures
from authorization.ledger_migration_diagnostics import FILES as LEDGER_COMMAND_FILES, catalog_query as ledger_command_catalog_query, catalog_diagnostics as ledger_command_catalog_diagnostics
from authorization.email_migration_diagnostics import FILES as EMAIL_COMMAND_FILES, catalog_query as email_command_catalog_query, catalog_diagnostics as email_command_catalog_diagnostics
from authorization.billing_migration_diagnostics import FILE as BILLING_NATIVE_FILE, catalog_query as billing_native_catalog_query, catalog_diagnostics as billing_native_catalog_diagnostics, guard_diagnostics as billing_native_guard_diagnostics
from authorization.payments_migration_diagnostics import FILE as PAYMENTS_NATIVE_FILE, SOURCE_FILE as PAYMENTS_SOURCE_FILE, catalog_query as payments_native_catalog_query, catalog_diagnostics as payments_native_catalog_diagnostics, guard_diagnostics as payments_native_guard_diagnostics
ROOT = Path(__file__).resolve().parents[1]
PG = 'public.ecr.aws/supabase/postgres:17.11.0.018'
STORAGE = 'public.ecr.aws/supabase/storage-api:v1.84.19'
AUTH = 'public.ecr.aws/supabase/gotrue:v2.197.0'
# Cambiano insieme alla versione: sono le stesse su tutti i depositi pubblici che le offrono.
DIGESTS = {
    PG: 'sha256:7c31363a3f7434ff14945f1b8a4880e6eca8b362e197e88b87c476c77aa3cf8c',
    STORAGE: 'sha256:a0420573837ee08c0afdc9cd01f90b4b8027579da99e0b9a159fe912ef756c99',
    AUTH: 'sha256:1736a63078f5922b198c4cbe50f80ab9a2d3b54fe8b7b6cfb2e9dc5dbbc12c6b',
}
name = 'eic-history-' + uuid.uuid4().hex[:10]
storage_name = name + '-storage'
auth_name = name + '-auth'
stage = 'images'
# Optional persistent local runtime: platform services must not replay already applied foundations.
platform_checkpoints = os.getenv('EIC_LOCAL_PLATFORM_CHECKPOINTS') == '1'
def run(args, **kwargs):
    return subprocess.run(args, text=True, capture_output=True, check=True, **kwargs)
def sql(content):
    return run(['docker','exec','-i',name,'psql','-X','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-q'], input=content)
def extension_metadata():
    try:
        result = sql("""select json_build_object('name',e.extname,'schema',n.nspname)
          from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid=e.extnamespace
          where e.extname='pg_trgm';""")
        return extension_diagnostics(result.stdout)
    except subprocess.CalledProcessError:
        return {}

def saldi_acl_metadata(metadata):
    """Bounded catalog only, for the one reviewed public saldi dependency."""
    signature = 'public.fatture_ricevute_saldi(uuid,integer)'
    if metadata.get('reason') != 'saldi_dependency_drift' or metadata.get('attribute') != 'acl' or metadata.get('function') != signature:
        return {}
    query = r"""\pset format unaligned
\pset tuples_only on
with target as (
 select p.proowner,p.proacl,p.pronamespace,r.rolname owner,r.rolsuper,r.rolbypassrls
 from pg_catalog.pg_proc p join pg_catalog.pg_roles r on r.oid=p.proowner
 where p.oid=to_regprocedure('public.fatture_ricevute_saldi(uuid,integer)')
), privileges as (
 select coalesce(g.rolname,'PUBLIC') grantee,coalesce(o.rolname,'PUBLIC') grantor,
  a.privilege_type privilege,a.is_grantable grantable
 from target t cross join lateral pg_catalog.aclexplode(coalesce(t.proacl,pg_catalog.acldefault('f',t.proowner)))a
 left join pg_catalog.pg_roles g on g.oid=a.grantee left join pg_catalog.pg_roles o on o.oid=a.grantor
 order by grantee,grantor,privilege limit 32
), defaults as (
 select case when d.defaclnamespace=0 then 'global' else 'public' end schema,
  coalesce(g.rolname,'PUBLIC') grantee,coalesce(o.rolname,'PUBLIC') grantor,
  a.privilege_type privilege,a.is_grantable grantable
 from target t join pg_catalog.pg_default_acl d on d.defaclrole=t.proowner
  and d.defaclnamespace in(0,t.pronamespace) and d.defaclobjtype='f'
 cross join lateral pg_catalog.aclexplode(d.defaclacl)a
 left join pg_catalog.pg_roles g on g.oid=a.grantee left join pg_catalog.pg_roles o on o.oid=a.grantor
 order by schema,grantee,grantor,privilege limit 32
)
select json_build_object('owner',t.owner,'superuser',t.rolsuper,'bypassrls',t.rolbypassrls,
 'acl',coalesce((select json_agg(p) from privileges p),'[]'),
 'defaults',coalesce((select json_agg(d) from defaults d),'[]')) from target t;
"""
    try:
        result = sql(query)
        row = json.loads(result.stdout.strip())
        role = lambda value: isinstance(value,str) and re.fullmatch(r'[a-z_][a-z0-9_]{0,62}|PUBLIC',value,flags=re.ASCII)
        if not isinstance(row,dict) or not role(row.get('owner')) or type(row.get('superuser')) is not bool or type(row.get('bypassrls')) is not bool:
            return {}
        safe = {'signature':signature,'owner':row['owner'],'superuser':row['superuser'],'bypassrls':row['bypassrls']}
        for field in ('acl','defaults'):
            entries = row.get(field)
            if not isinstance(entries,list) or len(entries)>32:
                return {}
            safe[field] = []
            for entry in entries:
                if not isinstance(entry,dict) or not role(entry.get('grantee')) or not role(entry.get('grantor')) or entry.get('privilege')!='EXECUTE' or type(entry.get('grantable')) is not bool:
                    return {}
                item = {key:entry[key] for key in ('grantee','grantor','privilege','grantable')}
                if field=='defaults':
                    if entry.get('schema') not in ('global','public'):
                        return {}
                    item['schema']=entry['schema']
                safe[field].append(item)
        return {'saldi_acl_catalog':safe}
    except (subprocess.CalledProcessError,ValueError,TypeError):
        return {}

def scadenze_projection_metadata(metadata):
    """Only the source function and source-table catalog of reviewed migration17."""
    if metadata.get('file') != '20290811170000_scadenze_incassi_canonici.sql':
        return {}
    query = r"""\pset format unaligned
\pset tuples_only on
set statement_timeout='3s';
with target as (
 select p.proowner,p.proacl,p.prosecdef,p.proconfig,md5(p.prosrc) body_md5,
 r.rolname owner,r.rolsuper,r.rolbypassrls
 from pg_catalog.pg_proc p join pg_catalog.pg_roles r on r.oid=p.proowner
 where p.oid=to_regprocedure('public.scadenzario_fonti(uuid)')
), privileges as (
 select coalesce(g.rolname,'PUBLIC') grantee,coalesce(o.rolname,'PUBLIC') grantor,
 a.privilege_type privilege,a.is_grantable grantable
 from target t cross join lateral pg_catalog.aclexplode(coalesce(t.proacl,pg_catalog.acldefault('f',t.proowner)))a
 left join pg_catalog.pg_roles g on g.oid=a.grantee left join pg_catalog.pg_roles o on o.oid=a.grantor
 order by grantee,grantor,privilege limit 32
), columns as (
 select a.attname name,pg_catalog.format_type(a.atttypid,a.atttypmod) type
 from pg_catalog.pg_attribute a where a.attrelid='public.scadenze'::regclass and a.attnum>0 and not a.attisdropped
 order by a.attnum limit 64
)
select json_build_object('owner',t.owner,'superuser',t.rolsuper,'bypassrls',t.rolbypassrls,
 'body_md5',t.body_md5,'definer',t.prosecdef,'config',t.proconfig,
 'acl',coalesce((select json_agg(p)from privileges p),'[]'),
 'columns',coalesce((select json_agg(c)from columns c),'[]'))from target t;
"""
    try:
        row = json.loads(sql(query).stdout.strip())
        role = lambda v:isinstance(v,str) and re.fullmatch(r'[a-z_][a-z0-9_]{0,62}|PUBLIC',v,flags=re.ASCII)
        if not isinstance(row,dict) or not role(row.get('owner')) or not re.fullmatch(r'[a-f0-9]{32}',str(row.get('body_md5'))):
            return {}
        if any(type(row.get(k))is not bool for k in ('superuser','bypassrls','definer')) or row.get('config') not in (None,['search_path=public, pg_temp']):
            return {}
        safe = {k:row[k]for k in ('owner','superuser','bypassrls','definer','config','body_md5')}
        safe['acl'] = []
        if not isinstance(row.get('acl'),list)or len(row['acl'])>32:
            return {}
        for a in row['acl']:
            if not isinstance(a,dict)or not role(a.get('grantee'))or not role(a.get('grantor'))or a.get('privilege')!='EXECUTE'or type(a.get('grantable'))is not bool:
                return {}
            safe['acl'].append({k:a[k]for k in ('grantee','grantor','privilege','grantable')})
        safe['columns'] = []
        if not isinstance(row.get('columns'),list)or len(row['columns'])>64:
            return {}
        for c in row['columns']:
            if not isinstance(c,dict)or not isinstance(c.get('name'),str)or not re.fullmatch(r'[a-z_][a-z0-9_]{0,62}',c['name'],flags=re.ASCII)or c.get('type')not in('uuid','text','numeric','numeric(12,2)','numeric(15,2)','date','timestamp with time zone','integer','boolean','jsonb'):
                return {}
            safe['columns'].append({k:c[k]for k in ('name','type')})
        return {'scadenze_projection_catalog':safe}
    except (subprocess.CalledProcessError,ValueError,TypeError):
        return {}


def scadenze_finite_metadata(metadata):
    """DDL22-only catalog diagnostics and the already-applied readonly19 guard."""
    if metadata.get('file') != '20290811220000_scadenze_saldi_operativi_finiti.sql':
        return {}
    result={}
    query=r"""\pset format unaligned
\pset tuples_only on
set statement_timeout='3s';
set search_path=pg_catalog,public;
with targets as(
 select c.relname::text target,c.relowner owner,c.relacl acl,c.reloptions config,
 md5(pg_catalog.pg_get_viewdef(c.oid,true))body_md5,c.reloptions @> array['security_invoker=true'] invoker,'r'::"char" kind
 from pg_catalog.pg_class c where c.oid in('public.scadenze_incassi_canonici'::regclass,'public.documenti_fiscali_elenco_con_importate'::regclass)
 union all select 'scadenzario_fonti',p.proowner,p.proacl,p.proconfig,md5(p.prosrc),not p.prosecdef,'f'::"char"from pg_catalog.pg_proc p where p.oid='public.scadenzario_fonti(uuid)'::regprocedure
),objects as(
 select t.target,r.rolname owner,r.rolsuper superuser,r.rolbypassrls bypassrls,t.body_md5,t.invoker,t.config,
 (select count(*)from pg_catalog.aclexplode(coalesce(t.acl,pg_catalog.acldefault(t.kind,t.owner))))acl_count,
 coalesce((select json_agg(a)from(select coalesce(g.rolname,'PUBLIC')grantee,coalesce(o.rolname,'PUBLIC')grantor,x.privilege_type privilege,x.is_grantable grantable
 from pg_catalog.aclexplode(coalesce(t.acl,pg_catalog.acldefault(t.kind,t.owner)))x left join pg_catalog.pg_roles g on g.oid=x.grantee left join pg_catalog.pg_roles o on o.oid=x.grantor order by grantee,grantor,privilege limit 32)a),'[]'::json)acl
 from targets t join pg_catalog.pg_roles r on r.oid=t.owner
),expected(relation,policy,policy_id,expected_md5)as(values ('invoices','blocco_utente_bloccato',1,'7d70c62fc7cfbc6edbecbc28f79479e5'),('invoices','commercial_ancestor_select',2,'de46e3ea701e8e56983829dc4533f344'),('invoices','invoices_accountant_select',3,'6f1030f2f41ffcf97048a8ffa2f97f6d'),('invoices','invoices_lettura_authenticated',4,'1394dc5bc3bc9938e46b86cb0f3d9495'),('scadenze','blocco_utente_bloccato',5,'7d70c62fc7cfbc6edbecbc28f79479e5'),('scadenze','commercial_ancestor_select',6,'357a2484b64d29aee1881b73e01e3543'),('scadenze','scadenze_lettura',7,'b133a6d1cf56e47acd7dcbe3e2176b43'),('scadenze','scadenze_super_admin',8,'eea973a3f6a141691d43de872ee136dc')),policies as(
 select e.relation,e.policy_id,e.expected_md5,md5(pg_catalog.pg_get_expr(p.polqual,p.polrelid))actual_md5,
 p.polcmd::text command,p.polpermissive permissive,
 coalesce((select json_agg(case when x=0 then 'PUBLIC'else pg_catalog.pg_get_userbyid(x)end)from unnest(p.polroles)x),'[]'::json)roles
 from expected e left join pg_catalog.pg_class c on c.oid=to_regclass('public.'||e.relation)
 left join pg_catalog.pg_policy p on p.polrelid=c.oid and p.polname=e.policy
)
select json_build_object('objects',(select json_agg(o)from objects o),'policies',(select json_agg(p)from policies p),
 'policy_count',(select count(*)from pg_catalog.pg_policy where polrelid in('public.scadenze'::regclass,'public.invoices'::regclass)and polcmd in('r','*')),
 'obsolete_policy',(select json_build_object('relation','invoices','policy','company_invoices','qual_md5',md5(pg_get_expr(p.polqual,p.polrelid)),'check_md5',md5(pg_get_expr(p.polwithcheck,p.polrelid)),'command',p.polcmd::text,'permissive',p.polpermissive,'roles',(select json_agg(case when x=0 then 'PUBLIC'else pg_get_userbyid(x)end)from unnest(p.polroles)x))from pg_policy p where polrelid='public.invoices'::regclass and polname='company_invoices'));
"""
    try:
        row=json.loads(sql(query).stdout.strip())
        role=lambda x:isinstance(x,str)and re.fullmatch(r'[a-z_][a-z0-9_]{0,62}|PUBLIC',x,flags=re.ASCII)
        md5=lambda x:isinstance(x,str)and re.fullmatch(r'[a-f0-9]{32}',x,flags=re.ASCII)
        names={'scadenze_incassi_canonici','documenti_fiscali_elenco_con_importate','scadenzario_fonti'}
        if not isinstance(row,dict)or not isinstance(row.get('objects'),list)or len(row['objects'])>3 or not isinstance(row.get('policies'),list)or len(row['policies'])!=8 or type(row.get('policy_count'))is not int or not 0<=row['policy_count']<=128:
            raise ValueError('catalog shape')
        safe={'objects':[],'policies':[],'policy_count':row['policy_count']}
        for obj in row['objects']:
            if not isinstance(obj,dict)or obj.get('target')not in names or not role(obj.get('owner'))or not md5(obj.get('body_md5'))or any(type(obj.get(k))is not bool for k in ('superuser','bypassrls','invoker'))or type(obj.get('acl_count'))is not int or not 0<=obj['acl_count']<=512 or not isinstance(obj.get('acl'),list)or len(obj['acl'])>32:
                raise ValueError('catalog object')
            value={k:obj[k]for k in ('target','owner','superuser','bypassrls','invoker','body_md5','acl_count')}
            config=obj.get('config');known={'security_invoker=true','security_barrier=true','search_path=public, pg_temp','search_path=public','search_path=""','search_path=pg_catalog, public'}
            value['config_known']=isinstance(config,list)and len(config)<=4 and all(c in known for c in config)
            if value['config_known']:value['config']=config
            value['acl']=[]
            for acl in obj['acl']:
                if not isinstance(acl,dict)or not role(acl.get('grantee'))or not role(acl.get('grantor'))or acl.get('privilege')not in {'SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN','EXECUTE'}or type(acl.get('grantable'))is not bool:raise ValueError('catalog acl')
                value['acl'].append({k:acl[k]for k in ('grantee','grantor','privilege','grantable')})
            safe['objects'].append(value)
        for pol in row['policies']:
            if not isinstance(pol,dict)or pol.get('relation')not in {'invoices','scadenze'}or type(pol.get('policy_id'))is not int or pol['policy_id']not in range(1,9)or not md5(pol.get('expected_md5'))or pol.get('actual_md5')is not None and not md5(pol['actual_md5'])or pol.get('command')not in {None,'r','a','w','d','*'}or pol.get('permissive')is not None and type(pol['permissive'])is not bool or not isinstance(pol.get('roles'),list)or len(pol['roles'])>16 or not all(role(x)for x in pol['roles']):raise ValueError('catalog policy')
            safe['policies'].append({k:pol[k]for k in ('relation','policy_id','expected_md5','actual_md5','command','permissive','roles')})
        obsolete=row.get('obsolete_policy')
        if obsolete is not None:
            if not isinstance(obsolete,dict)or obsolete.get('relation')!='invoices'or obsolete.get('policy')!='company_invoices'or any(not md5(obsolete.get(k))for k in ('qual_md5','check_md5'))or obsolete.get('command')not in {'r','a','w','d','*'}or type(obsolete.get('permissive'))is not bool or not isinstance(obsolete.get('roles'),list)or len(obsolete['roles'])>16 or not all(role(x)for x in obsolete['roles']):raise ValueError('catalog obsolete policy')
            safe['obsolete_policy']={k:obsolete[k]for k in ('relation','policy','qual_md5','check_md5','command','permissive','roles')}
        result['scadenze_finite_catalog']=safe
    except (subprocess.CalledProcessError,ValueError,TypeError,KeyError):
        result['scadenze_finite_catalog_unavailable']=True
    # Guard19 is read-only and already committed before22; inspect it without
    # skipping any release gate or printing its SQL/error context.
    try:
        sql("set statement_timeout='3s';select private.ricevute_reader_policy_contract();")
        result['received_policy_guard_before22']='passed'
    except subprocess.CalledProcessError as exc:
        parsed=guard_diagnostics(exc.stderr or '')
        result['received_policy_guard_before22']=parsed if parsed.get('reason')=='received_reader_policy_drift'else 'unavailable'
    return result




def pn_insert_failure_metadata(metadata):
    if metadata.get('reason')!='pn_insert_guard_drift':
        return {}
    try:
        return pn_insert_catalog_diagnostics(sql(pn_insert_catalog_query()).stdout)
    except subprocess.CalledProcessError:
        return {}

try:
    for image, digest in DIGESTS.items():
        pull_image(image, digest, run)
    stage = 'postgres_start'
    run(['docker','run','-d','--name',name,'--network','none','-e','POSTGRES_PASSWORD=offline-fixture-only',PG])
    for attempt in range(120):
        if 'init process complete' in run(['docker','logs',name]).stdout and subprocess.run(['docker','exec',name,'pg_isready','-U','supabase_admin'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode == 0: break
        time.sleep(1)
    else: raise RuntimeError('PostgreSQL fixture did not start')
    stage = 'postgres_foundation'
    sql("alter system set cron.launch_active_jobs='off';select pg_reload_conf();")
    sql("""create or replace function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    drop schema if exists storage cascade;create schema storage authorization supabase_storage_admin;
    grant usage on schema storage to anon,authenticated,service_role;
    grant create on schema public to supabase_storage_admin;
    alter default privileges for role supabase_storage_admin in schema storage grant all on tables to postgres,service_role;
    alter default privileges for role supabase_storage_admin in schema storage grant all on sequences to postgres,service_role;
    """)
    with tempfile.TemporaryDirectory(prefix='eic-history-') as temp:
        tmp=Path(temp)
        stage = 'auth_foundation'
        run(['docker','create','--name',auth_name,'--network','none',AUTH])
        run(['docker','cp',auth_name+':/usr/local/etc/auth/migrations',str(tmp/'auth')])
        for p in sorted((tmp/'auth').glob('*.up.sql')):
            body=re.sub(r'\{\{\s*index \.Options "Namespace"\s*\}\}', 'auth',p.read_text())
            version=p.name.split('_',1)[0]
            if not re.fullmatch(r'\d+',version): raise RuntimeError('Invalid official Auth migration version')
            checkpoint=("\ninsert into auth.schema_migrations(version) values('"+version+"') on conflict(version) do nothing;") if platform_checkpoints else ''
            sql('begin;set local search_path=auth,public,extensions;\n'+body+'\n;'+checkpoint+'\ncommit;')
        # The storage container is never started; extract official platform SQL.
        stage = 'storage_foundation'
        run(['docker','create','--name',storage_name,'--network','none',STORAGE])
        run(['docker','cp',storage_name+':/app/migrations',str(tmp/'platform')])
        platform=sorted((tmp/'platform'/'tenant').glob('*.sql'), key=lambda p:int(p.name.split('-')[0]))
        if len(platform) != 74: raise RuntimeError('Unexpected Storage foundation version')
        if platform_checkpoints:
            # The runtime library owns migration0. Read its exact source from the pinned image;
            # never invent its fingerprint or mark an application migration applied here.
            zero=tmp/'0_create-migrations-table.sql'
            run(['docker','cp',storage_name+':/app/node_modules/postgres-migrations/dist/migrations/0_create-migrations-table.sql',str(zero)])
            zero_body=zero.read_text()
            zero_hash=hashlib.sha1((zero.name+zero_body).encode()).hexdigest()
            sql("begin;set local search_path=storage,public;set local role supabase_storage_admin;\n"+zero_body+"\n;insert into storage.migrations(id,name,hash)values(0,'create-migrations-table','"+zero_hash+"')on conflict(id)do nothing;commit;")
        for p in platform:
            body=p.read_text()
            ignored='postgres-migrations ignore' in body
            if ignored and not platform_checkpoints: continue
            transaction='disable-transaction' not in body
            checkpoint=''
            if platform_checkpoints:
                match=re.fullmatch(r'(\d+)[-_](.+)\.sql',p.name)
                if not match: raise RuntimeError('Invalid official Storage migration name')
                file_hash=hashlib.sha1((p.name+body).encode()).hexdigest()
                checkpoint="\n;insert into storage.migrations(id,name,hash)values("+str(int(match[1]))+",'"+match[2].replace("'","''")+"','"+file_hash+"')on conflict(id)do nothing;"
            # Vendor Storage skips ignored bodies but still records their IDs/checksums.
            runnable='' if ignored else body
            sql(('begin;' if transaction else '')+"set storage.install_roles='false';set storage.multitenant='false';set search_path=storage,public;set role supabase_storage_admin;\n"+runnable+checkpoint+('\n;commit;' if transaction else ''))
        if platform_checkpoints:
            sql((ROOT/'scripts/operations-os360/native-platform-ownership.sql').read_text())
        stage = 'application_replay'
        migrations=sorted((ROOT/'supabase/migrations').glob('*.sql'))
        # Optional second replay. Keep the clean chronological run as the default.
        upgrade_base=os.getenv('EIC_LOCAL_UPGRADE_FROM')
        if upgrade_base:
            from migration_history_order import upgrade_order
            migrations, base_count=upgrade_order(ROOT,migrations,upgrade_base)
            print(json.dumps({'upgrade_from':upgrade_base,'base_migrations':base_count,
                              'added_migrations':len(migrations)-base_count}),flush=True)
        versions=[p.name.split('_')[0] for p in migrations]
        if len(set(versions)) != len(versions): raise RuntimeError('Duplicate migration versions')
        # One psql session avoids thousands of Docker execs. Each file is atomic.
        run(['docker','cp',str(ROOT/'supabase/migrations'),name+':/tmp/app-migrations'])
        plan=tmp/'replay.sql'
        with plan.open('w') as out:
            out.write("create schema if not exists supabase_migrations;create table if not exists supabase_migrations.schema_migrations(version text primary key,statements text[],name text);\n")
            for p in migrations:
                if p.name == '20291215090000_native_free.sql':
                    # Reproduce the live catalog and tenant guard missing from a clean seed.
                    out.write("begin; set local eic.fixture_catalogo='offline';\n")
                    out.write((ROOT/'scripts/fixtures/piani-prima-free.sql').read_text() + '\ncommit;\n')
                version, label=p.stem.split('_',1)
                out.write(f"\\echo MIGRATION {p.name}\nbegin;set local search_path=public,extensions;\n\\ir /tmp/app-migrations/{p.name}\n;\ninsert into supabase_migrations.schema_migrations(version,name) values('{version}','{label}');\ncommit;\n")
            out.write("select count(*) as applied_migrations from supabase_migrations.schema_migrations;select count(*) as deferred_patches from private.recovered_dependency_patches;\n")
        run(['docker','cp',str(plan),name+':/tmp/replay.sql'])
        result=subprocess.run(['docker','exec',name,'psql','-X','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-q','-f','/tmp/replay.sql'],text=True,capture_output=True)
        # SQL may contain legacy credentials; never print stderr/context or bodies.
        applied=[x.removeprefix('MIGRATION ') for x in result.stdout.splitlines() if x.startswith('MIGRATION ')]
        if result.returncode:
            # Report only known metadata/error classes, never SQL bodies or credentials.
            reason = 'migration_error'
            if 'lock timeout' in result.stderr: reason = 'lock_timeout'
            elif 'statement timeout' in result.stderr: reason = 'statement_timeout'
            elif 'cambiata dopo il censimento' in result.stderr: reason = 'policy_fingerprint_changed'
            elif 'non trovata: lotto fermo' in result.stderr: reason = 'policy_missing'
            metadata = {'ok':False,'file':applied[-1] if applied else 'foundation','completed':max(0,len(applied)-1),'reason':reason}
            # The failed psql session has closed and its migration rolled back.
            # Read only extension namespace metadata; never print SQL/error context.
            metadata.update(scadenze_finite_error_diagnostics(result.stderr))
            metadata.update(guard_diagnostics(result.stderr))
            if metadata['file'] == BILLING_NATIVE_FILE:
                metadata.update(billing_native_guard_diagnostics(result.stderr))
                try:metadata.update(billing_native_catalog_diagnostics(sql(billing_native_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            if metadata['file'] == PAYMENTS_SOURCE_FILE:
                metadata.update(payments_native_guard_diagnostics(result.stderr))
            if metadata['file'] == PAYMENTS_NATIVE_FILE:
                metadata.update(payments_native_guard_diagnostics(result.stderr))
                try:metadata.update(payments_native_catalog_diagnostics(sql(payments_native_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            if metadata['file'] in LEDGER_COMMAND_FILES:
                metadata.update(scadenze_finite_error_diagnostics(result.stderr))
                try:metadata.update(ledger_command_catalog_diagnostics(sql(ledger_command_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            if metadata['file'] in EMAIL_COMMAND_FILES:
                metadata.update(scadenze_finite_error_diagnostics(result.stderr))
                try:metadata.update(email_command_catalog_diagnostics(sql(email_command_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            if metadata['file'] in ORDER_RPC_FILES:
                try:metadata.update(order_rpc_catalog_diagnostics(sql(order_rpc_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            if metadata['file']==ORDER_READ_FILE:
                metadata.update(scadenze_finite_error_diagnostics(result.stderr))
                try:metadata.update(order_read_catalog_diagnostics(sql(order_read_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            if metadata['file']==ORDER_ECONOMIC_FILE:
                metadata.update(scadenze_finite_error_diagnostics(result.stderr))
                try:metadata.update(order_economic_catalog_diagnostics(sql(order_economic_catalog_query()).stdout))
                except subprocess.CalledProcessError:pass
            metadata.update(pn_insert_failure_metadata(metadata))
            metadata.update(saldi_acl_metadata(metadata))
            metadata.update(scadenze_projection_metadata(metadata))
            if metadata['file']=='20290811220000_scadenze_saldi_operativi_finiti.sql':
                metadata.update(scadenze_finite_error_diagnostics(result.stderr))
                metadata.update(scadenze_finite_metadata(metadata))
            metadata.update(extension_metadata())
            # Identify the failed guard without exposing SQL bodies or legacy credentials.
            policy = re.search(r'Policy "([^"\r\n]{1,160})" su ([a-zA-Z_][a-zA-Z0-9_]*) cambiata dopo il censimento', result.stderr)
            if reason == 'policy_fingerprint_changed' and policy:
                metadata['policy'] = {'table':policy[2], 'name':policy[1]}
            print(json.dumps(metadata),flush=True)
            if os.getenv('EIC_LOCAL_PRIVATE_ERROR'):
                Path(os.environ['EIC_LOCAL_PRIVATE_ERROR']).write_text(result.stderr)
            raise RuntimeError('Migration replay failed; SQL context withheld')
        # Intermediate warnings may be historical; broken FINAL state must fail CI.
        for contract in ('migration-final-contracts.sql', 'migration-final-routine-analysis.sql'):
            stage = 'post_replay_' + contract.removesuffix('.sql')
            try:
                sql((ROOT/'scripts/fixtures'/contract).read_text())
            except subprocess.CalledProcessError as exc:
                metadata = {'ok':False,'stage':stage,'reason':'final_schema_contract'}
                metadata.update(guard_diagnostics(exc.stderr or ''))
                metadata.update(final_contract_diagnostics(exc.stderr or ''))
                metadata.update(extension_metadata())
                print(json.dumps(metadata),flush=True)
                if os.getenv('EIC_LOCAL_PRIVATE_ERROR'):
                    Path(os.environ['EIC_LOCAL_PRIVATE_ERROR']).write_text(exc.stderr or '')
                raise RuntimeError('Final database contracts failed; SQL context withheld') from None
        stage = 'post_replay_guards'
        pending=sql('select count(*) from private.recovered_dependency_patches;').stdout.strip()
        if not pending.endswith('(1 row)') or not __import__('re').search(r'\n\s*0\s*\n', '\n'+pending): raise RuntimeError('Deferred patches remain')
        # Solo metadati ammessi: nessun header o corpo dei job nei log/test.
        cron_query="""select coalesce(jsonb_agg(jsonb_build_object('id',jobid,'nome',jobname,'active',active,
          'endpoint',substring(command from '/functions/v1/([a-zA-Z0-9_-]+)'))),'[]'::jsonb)
          from cron.job where active and command like '%/functions/v1/%';"""
        cron_rows=run(['docker','exec',name,'psql','-X','-U','supabase_admin','-d','postgres','-At','-c',cron_query]).stdout
        check=subprocess.run(['node','scripts/check-cron-functions.mjs'],cwd=ROOT,input=cron_rows,text=True,capture_output=True)
        print(check.stdout.strip(),flush=True)
        if check.returncode:
            print(check.stderr.strip(),flush=True)
            raise RuntimeError('Active cron endpoint has no checked-in function')
        sql((ROOT/'scripts/fixtures/permessi-retribuzioni-backend.sql').read_text())
        sql((ROOT/'scripts/fixtures/employee-block-check-once.sql').read_text())
        sql((ROOT/'scripts/fixtures/bollette-riconoscimento-server.sql').read_text())
        sql((ROOT/'scripts/fixtures/consumi-aziende-superadmin.sql').read_text())
        sql((ROOT/'scripts/fixtures/backup-servizio-aziende-configurate.sql').read_text())
        sql((ROOT/'scripts/fixtures/rapporto-mattino-servizio.sql').read_text())
        sql((ROOT/'scripts/fixtures/office-area-tasks.sql').read_text())
        # Controllo di gestione: numeri fissi di CE e Stato patrimoniale (TFR, patrimonio, crediti, debiti).
        # Le prove usano solo dati inventati: il messaggio d'errore si può stampare (le migrazioni no).
        def execute_application_fixture(prova, fixture_body):
            if prova.startswith('action-permissions-'):
                fixture_body=re.sub(r'(?m)^DO \$([a-z][a-z_0-9]{0,62})\$',lambda match:'\\echo EIC_FIXTURE_STAGE_'+match[1]+'\n'+match[0],fixture_body)
            esito=subprocess.run(['docker','exec','-i',name,'psql','-X','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose','-q'],
                                 input=fixture_body,text=True,capture_output=True)
            if esito.returncode:
                errore=next((r.strip() for r in esito.stderr.splitlines() if 'ERROR:' in r), 'errore senza messaggio')
                print(json.dumps({'ok':False,'prova':prova,'errore':errore[:600],**synthetic_fixture_diagnostics(esito.stderr,esito.stdout)}),flush=True)
            return esito.returncode
        run_rollback_fixtures([(prova,(ROOT/'scripts/fixtures'/prova).read_text()) for prova in ('mcp-logistica.sql', 'mcp-cantiere.sql', 'mcp-personale.sql', 'controllo-gestione-tfr-patrimonio.sql', 'controllo-gestione-crediti-debiti.sql', 'commesse-rate-puntuali.sql', 'commesse-costi-isolati.sql', 'commesse-costi-insieme.sql', 'commesse-caricamento-rapportini.sql', 'commesse-storage-piani-statici.sql', 'commesse-figlie-catena-verificata.sql', 'automation-read-context.sql', 'contact-membership-once.sql', 'action-permissions-controllo-gestione-chain.sql', 'action-permissions-costs-margins-chain.sql', 'action-permissions-registry-contract.sql', 'action-permissions-field-chain.sql', 'action-permissions-quantity-chain.sql', 'action-permissions-hr-sites-chain.sql', 'action-permissions-qr-settings-chain.sql', 'action-permissions-orders-chain.sql', 'action-permissions-order-related-chain.sql', 'action-permissions-order-money-chain.sql', 'action-permissions-ledger-chain.sql', 'action-permissions-ledger-sources-chain.sql', 'action-permissions-ledger-groups-chain.sql', 'action-permissions-ledger-final-chain.sql', 'action-permissions-ledger-policy-chain.sql', 'action-permissions-ledger-grants-chain.sql', 'action-permissions-email-chain.sql', 'action-permissions-email-grants-chain.sql', 'action-permissions-email-document-sources-chain.sql', 'action-permissions-email-receipts-chain.sql', 'action-permissions-email-confirmations-chain.sql', 'action-permissions-email-rules-chain.sql', 'action-permissions-email-cleanup-chain.sql', 'action-permissions-marketing-email-chain.sql', 'action-permissions-billing-chain.sql', 'action-permissions-billing-history-chain.sql', 'action-permissions-payments-chain.sql', 'action-permissions-crm-contacts-chain.sql', 'action-permissions-work-reports-chain.sql', 'action-permissions-sms-chain.sql', 'action-permissions-whatsapp-chain.sql', 'action-permissions-bom-chain.sql', 'action-permissions-nessuna-regola.sql', 'action-permissions-interruttori-chain.sql', 'public-qr-compatibility.sql')], execute_application_fixture)
        print(json.dumps({'ok':True,'application_migrations':len(applied),'storage_foundations':len(platform),'deferred_patches':0,'network':'none','cron_execution':False}),flush=True)
except subprocess.CalledProcessError as exc:
    if os.getenv('EIC_LOCAL_PRIVATE_ERROR'): Path(os.environ['EIC_LOCAL_PRIVATE_ERROR']).write_text(exc.stderr or '')
    # Le migrazioni storiche possono contenere segreti. Riporta soltanto stadio,
    # exit code e famiglia del comando, mai stderr, argomenti o input SQL.
    family = 'docker' if exc.cmd and exc.cmd[0]=='docker' else 'setup'
    print(json.dumps({'ok':False,'stage':stage,'command':family,'exit_code':exc.returncode}),flush=True)
    raise SystemExit('Offline database setup failed (SQL output withheld)')
finally:
    if os.getenv('EIC_LOCAL_KEEP_FIXTURE'):
        print(json.dumps({'local_fixture':name}),flush=True)
    for container in ([storage_name,auth_name] if os.getenv('EIC_LOCAL_KEEP_FIXTURE') else [name,storage_name,auth_name]):
        subprocess.run(['docker','rm','-f',container],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
