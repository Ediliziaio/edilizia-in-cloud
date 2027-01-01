"""Upgrade, ritorno e riapplicazione in una transazione su replay isolato."""
import re
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
repo = here.parents[2]
db = sys.argv[1]
if not re.fullmatch(r'eic-history-[a-f0-9]{10}', db):
    sys.exit('Richiesto replay locale')
if subprocess.check_output(['docker','inspect','--format','{{.HostConfig.NetworkMode}}',db],text=True).strip() != 'none':
    sys.exit('Rete non isolata')
migration = repo/'supabase/migrations/20300207180000_tesoreria_chiusura_mese.sql'
up = migration.read_text()
down = (here/'ripristino.sql').read_text()
if not down.startswith("begin;\n") or not down.endswith("commit;\n"):
    sys.exit('Transazione di ripristino non riconosciuta')
down = down[len("begin;\n"):-len("commit;\n")]
for script in [up,down]:
    if re.search(r'(?im)^\s*(commit|rollback|end transaction)\s*;', script):
        sys.exit('Confine di transazione inatteso')
fixture = (repo/'scripts/tesoreria-prudente/integrale.sql').read_text()
seed = fixture[fixture.index('set local session_replication_role=replica;'):fixture.index('set local session_replication_role=origin;')]
before = sorted(p.name.split('_')[0] for p in migration.parent.glob('*.sql') if p != migration)
cmd = ['docker','exec','-i',db,'psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1']
versions = subprocess.check_output(cmd,input="""show cron.launch_active_jobs;
select (select count(*) from auth.users)+(select count(*) from public.bank_transactions);
select version from supabase_migrations.schema_migrations order by version;""",text=True).splitlines()
installed = versions == ['off','0',*sorted([*before,migration.name.split('_')[0]])]
if not installed and versions != ['off','0',*before]:
    sys.exit('Occorre la base vuota precedente alla migrazione, senza cron')
if installed:
    # Una revisione successiva non deve essere sovrascritta dal ripristino.
    drift = """begin;
    create or replace function public.tes_quadro(p_company uuid,p_aggiorna boolean default false)
    returns jsonb language sql as $$select '{}'::jsonb$$;
    """ + down + "\nrollback;"
    attempt = subprocess.run(cmd,input=drift,text=True,capture_output=True)
    if not attempt.returncode or 'Definizione inattesa per public.tes_quadro' not in attempt.stderr:
        sys.exit('Protezione contro revisioni successive non verificata')
    print('OK ripristino interrotto su revisione diversa',flush=True)
if installed:
    verifica = (here/'verifica-variante.sql').read_text()
    variante = ("begin;\n" + down + (here/'variante.sql').read_text() + verifica
                + up + down + verifica + "rollback;")
    subprocess.run(cmd,input=variante,text=True,check=True)
    print('OK aggiornamento e ritorno della variante senza commenti',flush=True)
sql = """begin;
set local search_path=public,extensions;
set local statement_timeout='180s';
""" + (down if installed else "") + seed + (here/'storico.sql').read_text()
sql = sql.replace('-- MIGRAZIONE',up + (here/'trigger.sql').read_text(),1).replace('-- MIGRAZIONE',up).replace('-- RIPRISTINO',down)
subprocess.run(cmd,input=sql,text=True,check=True)
if subprocess.check_output(cmd,input='select count(*) from auth.users;',text=True).strip() != '0':
    sys.exit('Dati di prova residui')
