"""Esegue esclusivamente sul nuovo container creato dal replay offline del repository."""
import re
import subprocess
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
repo = here.parents[1]
name = sys.argv[1]
if not re.fullmatch('eic-history-[a-f0-9]{10}', name):
    sys.exit('Richiesto il nome della fixture di test-migration-history.py')
def docker(*args, content=None):
    return subprocess.run(['docker', *args], input=content, capture_output=True,
                          text=True, timeout=600, check=True).stdout.strip()

def sql(body):
    return docker('exec','-i',name,'psql','-XAtq','-U','supabase_admin','-d','postgres',
                  '-v','ON_ERROR_STOP=1',content=body)

if docker('inspect','--format','{{.HostConfig.NetworkMode}}',name) != 'none':
    sys.exit('Rete non isolata')
files = sorted(p.stem.split('_',1)[0] for p in (repo/'supabase/migrations').glob('*.sql'))
actual = sql("select version from supabase_migrations.schema_migrations order by version").splitlines()
if actual != files:
    sys.exit(f'Migrazioni non allineate ({len(actual)}/{len(files)})')
if sql('select exists(select from public.bank_transactions) or exists(select from auth.users)') != 'f':
    sys.exit('Il database non è vuoto')
print('Replay verificato',len(files),flush=True)
try:
    if sql('show cron.launch_active_jobs') != 'off':
        sys.exit('Disattivare cron nel laboratorio')
    sql("begin;\n"+(here/'pianificazione.sql').read_text()+"\nrollback;")
    print('Pianificazione verificata e annullata',flush=True)
    # Esercitare esattamente lo schema migrato, senza sovrascrivere le funzioni.
    sql((repo/'scripts/fixtures/master-bank-imported-budget-contracts.sql').read_text())
    print('Budget XML e gestionale esterno, eccedenza, storno e prova superati',flush=True)
    print(sql("set eic.banca_fixture='isolata';\n"+(here/'integrale.sql').read_text()))
    if sql('select exists(select from public.bank_transactions) or exists(select from auth.users)') != 'f':
        sys.exit('Rollback incompleto')
    print('Rollback verificato')
except subprocess.CalledProcessError as exc:
    print(exc.stdout[-550:])
    print(exc.stderr[-1500:],file=sys.stderr)
    sys.exit(1)
