#!/usr/bin/env python3
"""Replay every checked-in migration in an isolated, networkless PostgreSQL.
No hosted project, credentials, data copy, cron execution or paid branch is used.
Requires Docker; images can be preloaded. Errors report filenames, never SQL.
"""
from pathlib import Path
import hashlib, json, os, re, subprocess, tempfile, time, uuid
from migration_history_diagnostics import extension_diagnostics, final_contract_diagnostics, guard_diagnostics
from migration_history_images import pull_image
ROOT = Path(__file__).resolve().parents[1]
PG = 'public.ecr.aws/supabase/postgres:17.11.0.018'
STORAGE = 'public.ecr.aws/supabase/storage-api:v1.84.19'
AUTH = 'public.ecr.aws/supabase/gotrue:v2.197.0'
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
try:
    for image in [PG, STORAGE, AUTH]:
        if subprocess.run(['docker','image','inspect',image], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode:
            pull_image(image, run)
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
        versions=[p.name.split('_')[0] for p in migrations]
        if len(set(versions)) != len(versions): raise RuntimeError('Duplicate migration versions')
        # One psql session avoids thousands of Docker execs. Each file is atomic.
        run(['docker','cp',str(ROOT/'supabase/migrations'),name+':/tmp/app-migrations'])
        plan=tmp/'replay.sql'
        with plan.open('w') as out:
            out.write("create schema if not exists supabase_migrations;create table if not exists supabase_migrations.schema_migrations(version text primary key,statements text[],name text);\n")
            for p in migrations:
                version, label=p.stem.split('_',1)
                out.write(f"\\echo MIGRATION {p.name}\nbegin;set local search_path=public,extensions;\n\\ir /tmp/app-migrations/{p.name}\n;\ninsert into supabase_migrations.schema_migrations(version,name) values('{version}','{label}');\ncommit;\n")
            out.write("select count(*) as applied_migrations from supabase_migrations.schema_migrations;select count(*) as deferred_patches from private.recovered_dependency_patches;\n")
        run(['docker','cp',str(plan),name+':/tmp/replay.sql'])
        result=subprocess.run(['docker','exec',name,'psql','-X','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-q','-f','/tmp/replay.sql'],text=True,capture_output=True)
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
            metadata.update(guard_diagnostics(result.stderr))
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
        sql((ROOT/'scripts/fixtures/office-area-tasks.sql').read_text())
        # Controllo di gestione: numeri fissi di CE e Stato patrimoniale (TFR, patrimonio, crediti, debiti).
        # Le prove usano solo dati inventati: il messaggio d'errore si può stampare (le migrazioni no).
        for prova in ('controllo-gestione-tfr-patrimonio.sql', 'controllo-gestione-crediti-debiti.sql', 'commesse-rate-puntuali.sql', 'commesse-costi-isolati.sql', 'commesse-caricamento-rapportini.sql', 'commesse-storage-piani-statici.sql', 'commesse-figlie-catena-verificata.sql'):
            esito=subprocess.run(['docker','exec','-i',name,'psql','-X','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1','-q'],
                                 input=(ROOT/'scripts/fixtures'/prova).read_text(),text=True,capture_output=True)
            if esito.returncode:
                errore=next((r.strip() for r in esito.stderr.splitlines() if 'ERROR:' in r), 'errore senza messaggio')
                print(json.dumps({'ok':False,'prova':prova,'errore':errore[:600]}),flush=True)
                raise RuntimeError('Prova del controllo di gestione fallita: '+prova)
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
