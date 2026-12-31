"""Verifica dell'allineamento sui due schemi preesistenti, solo tabelle temporanee."""
import re
import subprocess
import sys
from pathlib import Path

db = sys.argv[1]
if not re.fullmatch('eic-history-[a-f0-9]{10}',db):
    sys.exit('Richiesto container di replay')
if subprocess.check_output(['docker','inspect','--format','{{.HostConfig.NetworkMode}}',db],text=True).strip() != 'none':
    sys.exit('Rete non isolata')
repo = Path(__file__).resolve().parents[3]
ddl = (repo/'supabase/migrations/20300210173000_companies_colonne_compatibili.sql').read_text()
ddl = ddl.replace('public.companies','pg_temp.companies')
cmd = ['docker','exec','-i',db,'psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1']
if subprocess.check_output(cmd,input='show cron.launch_active_jobs;',text=True).strip() != 'off':
    sys.exit('Cron attivo')
for base,row in [
    ('inbound_email_address text',"'ufficio@example.test'"),
    ('nps_sent_30d boolean not null default false,nps_sent_90d boolean not null default false,nps_sent_at timestamptz',
     "true,false,'2025-01-01 10:00+00'")]:
    sql = f"""begin;
    create temp table companies({base});
    insert into pg_temp.companies values({row});
    create temp table originale as select to_jsonb(c) v from pg_temp.companies c;
    {ddl}
    {ddl}
    do $$begin
      if (select count(*) from pg_temp.companies)<>1 or
         not exists(select from pg_temp.companies c,originale o where to_jsonb(c) @> o.v)
      then raise exception 'Valori precedenti modificati';end if;
    end$$;
    rollback;"""
    subprocess.run(cmd,input=sql,text=True,check=True)
bad = subprocess.run(cmd,input='begin;create temp table companies(inbound_email_address integer);'+ddl+'rollback;',
                     text=True,capture_output=True)
if not bad.returncode or 'Definizione companies.inbound_email_address inattesa' not in bad.stderr:
    sys.exit('Il tipo inatteso non è stato respinto correttamente')
print('OK due basi, valori esistenti, idempotenza e rifiuto del tipo errato')
