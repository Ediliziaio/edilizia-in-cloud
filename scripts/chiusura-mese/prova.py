"""Eseguire dopo il replay e il collaudo bancario, prima del carico."""
from pathlib import Path
import re, subprocess, sys
here=Path(__file__).parent
db=sys.argv[1]
if not re.fullmatch('eic-history-[a-f0-9]{10}',db):
    sys.exit('Nome non ammesso')
def docker(*args,body=None):
    return subprocess.run(['docker',*args],input=body,text=True,stdout=subprocess.PIPE,timeout=180,check=True).stdout.strip()
def sql(s):
    return docker('exec','-i',db,'psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',body=s)
if docker('inspect','--format','{{.HostConfig.NetworkMode}}',db)!='none' or sql("show cron.launch_active_jobs;select (select count(*) from auth.users)+(select count(*) from public.bank_transactions)")!='off\n0':
    sys.exit('Database non isolato')
if sql("select count(*) from supabase_migrations.schema_migrations where version='20300207180000'") != '1':
    sys.exit('Migrazione tesoreria e chiusura assente')
s=(here.parent/'tesoreria-prudente/integrale.sql').read_text()
seed=s[s.index('set local session_replication_role=replica;'):s.index('insert into public.bank_transactions(')]
print(sql("begin;\n"+seed+"\n"+(here/'test.sql').read_text()+"\nrollback;"))
assert sql("select count(*) from auth.users")=='0'
