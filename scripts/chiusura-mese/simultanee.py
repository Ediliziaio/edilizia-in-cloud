"""Dopo carico.py, prima della distruzione del laboratorio. Nessun servizio esterno."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier
import re, subprocess, sys
db=sys.argv[1]
if not re.fullmatch('eic-history-[a-f0-9]{10}',db):
    sys.exit('Richiesto container di prova')
def docker(*args,body=None):
    return subprocess.run(['docker',*args],input=body,text=True,capture_output=True,timeout=120,check=True).stdout.strip()
def sql(s):
    try:
        return docker('exec','-i',db,'psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',body=s)
    except subprocess.CalledProcessError as e:
        raise RuntimeError(e.stderr[-400:]) from e
if docker('inspect','--format','{{.HostConfig.NetworkMode}}',db)!='none' or sql("""show cron.launch_active_jobs;
select count(*) from public.bank_transactions where external_transaction_id like 'MOV-%';
select count(*) from auth.users where email like '%@example.test';
select count(*) from private.prove_mese;""")!='off\n50000\n2\n0':
    sys.exit('Richiesto seed di carico in ambiente isolato e senza cron')
c='af310000-0000-4000-a000-000000000001'
sql(f"update public.companies set contabilita_generale_attiva=true where id='{c}'")
test=Path(__file__).with_name('test.sql').read_text()
auth=test[test.index('set local request.headers'):test.index('do $$')]+test[test.index("set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010'"):test.index('do $$declare')]
barrier=Barrier(12)
def prova(i):
    barrier.wait(timeout=30)
    return sql("begin;"+auth+f"""
    select clock_timestamp()::text;
    do $$begin
    perform public.eic_controllo_mese('{c}','2025-12-01',
    '{{"azienda":"{c}","periodo":"2025-12","versione":"{i}","fonte":"Laboratorio","conti":[],"regole":[],"paghe":[],"eventi":[],"tributi":[],"ricevute":[],"cantieri":[],"ore":[],"debiti":[],"denunce":[],"cassa":0}}',0,'Simultanea {i}');
    perform pg_sleep(1);
    perform set_config('lab.esito','salvata',true);
    exception when raise_exception then
    if sqlerrm not like 'Periodo protetto o versione cambiata%' then raise;end if;
    perform set_config('lab.esito','conflitto',true);end $$;
    select current_setting('lab.esito'),clock_timestamp();commit;""")
with ThreadPoolExecutor(12) as pool:
    out=list(pool.map(prova,range(12)))
assert sum('salvata|' in x for x in out)==1 and sum('conflitto|' in x for x in out)==11
assert sql('select count(*) from private.prove_mese')=='1'
print('Una versione, 11 conflitti. Sessioni iniziate prima del primo termine',
sum(x.splitlines()[0]<min(y.split('|')[-1] for y in out) for x in out))
