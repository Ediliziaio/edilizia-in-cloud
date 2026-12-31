"""Confronto a dati identici, su PostgreSQL del replay, con annullamento finale."""
from pathlib import Path
import json
import os
import re
import subprocess
import sys

from scenari import auth, c, work
from sessioni import misura

here = Path(__file__).resolve().parent
repo = here.parents[1]
db = sys.argv[1]
if not __debug__ or not re.fullmatch('eic-history-[a-f0-9]{10}', db):
    sys.exit('Richiesto replay locale con asserzioni attive')
if subprocess.check_output(['docker','inspect','--format','{{.HostConfig.NetworkMode}}',db],text=True).strip() != 'none':
    sys.exit('Rete non isolata')
cmd = ['docker','exec','-i',db,'psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1']
check = """show cron.launch_active_jobs;
select (select count(*) from auth.users)+(select count(*) from public.bank_transactions);
select count(*) from supabase_migrations.schema_migrations where version='20300207180000';"""
def vuoto():
    return subprocess.check_output(cmd,input=check,text=True).strip() == 'off\n0\n1'
path = 'supabase/migrations/20300207180000_tesoreria_chiusura_mese.sql'
def funzione(src):
    start = src.index('CREATE OR REPLACE FUNCTION private.tes_classifica(')
    return src[start:src.index('$function$;',start)+len('$function$;')]+'\n'
prima = funzione(subprocess.check_output(['git','--no-lazy-fetch','show','0707246c7e:'+path],text=True))
dopo = funzione((repo/path).read_text())
assert prima != dopo
if sys.argv[2:] == ['--concorrente']:
    stato = """show cron.launch_active_jobs;
    select count(*) from auth.users where email like '%@example.test';
    select count(*) from public.bank_transactions where external_transaction_id like 'MOV-%';
    select count(*),sum(matched_amount)=100 from public.bank_reconciliations;
    select count(*) from private.tes_verifiche;"""
    def sql_locale(body):
        return subprocess.check_output(cmd,input=body,text=True,timeout=120).strip()
    if sql_locale(stato) != 'off\n2\n50000\n1|t\n1':
        sys.exit('Serve il campione sintetico dopo carico.py')
    jobs = [f"select public.tesoreria_classifica_movimenti({c},5,false);"] + [work[0],work[3]]*5+[work[3]]
    riferimento = None
    try:
        for label, src in [('prima',prima),('dopo',dopo),('dopo',dopo),('prima',prima)]:
            sql_locale(src)
            print('Concorrenza',label,'carico host',round(os.getloadavg()[0],2),flush=True)
            values = misura(db,'postgres',auth,jobs,annulla=True)
            esito = json.loads(values[0])
            assert esito['analizzati']==5
            assert all(float(v)==(25001 if k%2 else 0) for k,v in enumerate(values[1:11],1)) and float(values[-1])==0
            if riferimento is None:
                riferimento = esito
            assert riferimento == esito, 'Risultato diverso sul medesimo campione'
    finally:
        sql_locale(dopo)
    assert sql_locale(stato) == 'off\n2\n50000\n1|t\n1'
    print('OK 4 classificazioni concorrenti, stesso JSON')
    sys.exit(0)
if sys.argv[2:] or not vuoto():
    sys.exit('Serve il replay migrato vuoto con cron spento')
seed, marker, _ = (here/'integrale.sql').read_text().partition('savepoint con_nome;')
assert marker and 'set local session_replication_role=origin;' in seed
sql = "set eic.banca_fixture='isolata';\n"+seed+"""
-- Confronto di tutte le chiavi JSON restituite su documenti e causali diverse.
create temp table casi as
select id,reference from public.bank_transactions
 where company_id='af310000-0000-4000-a000-000000000001'
 and (external_transaction_id='LAB-44' or reference in
 ('LAB-1','LAB-100','LAB-200','LAB-300','LAB-400','LAB-500','LAB-1100','LAB-1400'));
update public.bank_transactions set reference=null where id in (select id from casi where reference='LAB-200');
update public.bank_transactions set reference='FT-000400' where id in (select id from casi where reference='LAB-400');
update public.bank_transactions set description='Saldo fattura LAB-500' where id in (select id from casi where reference='LAB-500');
update public.bank_transactions set reference='2025/1100' where id in (select id from casi where reference='LAB-1100');
update public.invoices set total=125,paid_amount=25 where invoice_number='LAB-1400';
create temp table oracolo(id uuid primary key, esito jsonb);
"""
for i,(label,src) in enumerate([('prima',prima),('dopo',dopo),('dopo',dopo),('prima',prima)]):
    sql += src
    if i == 0:
        sql += f"insert into oracolo select id,private.tes_classifica({c},id) from casi;\n"
    if i == 1:
        sql += f"""do $$begin
          if (select count(*) from oracolo)<>9 or exists(
            select from oracolo where esito is distinct from private.tes_classifica({c},id)
          ) then raise exception 'Risultati diversi o serie incompleta';end if;
        end $$;
        select 'OK 9 risultati JSON invariati';
        """
    sql += f"""
    savepoint ondata;
    {auth}
    select 'Gruppo {label}';
    explain (analyze,buffers,timing off,summary on)
      select public.tesoreria_classifica_movimenti({c},5,false);
    rollback to ondata;
    """
sql += "rollback;"
subprocess.run(cmd,input=sql,text=True,check=True,timeout=900)
if not vuoto():
    sys.exit('Rollback incompleto')
