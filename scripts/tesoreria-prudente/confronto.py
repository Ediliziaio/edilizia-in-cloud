"""Confronto facoltativo ABBA sul solo seed di carico.py, prima o dopo le conferme."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time
from scenari import c, work
from sessioni import misura

# Si campionano solo le 12 connessioni di questa prova. Nessun testo delle query.
campione = """
create temporary table wait_lab(rpc int, attesa text);
do $lab$
declare partito boolean := false; fine timestamptz:=clock_timestamp()+interval '155 seconds';
begin
 loop
   perform pg_stat_clear_snapshot();
   insert into wait_lab
     select split_part(application_name,'_',3)::int % 4,coalesce(wait_event,'esecuzione')
     from pg_stat_activity where application_name ~ '^eic_prova_[0-9]+$' and state='active';
   if found then partito:=true;end if;
   exit when clock_timestamp()>fine or (partito and not exists(
     select from pg_stat_activity where application_name ~ '^eic_prova_[0-9]+$'));
   perform pg_sleep(0.05);
 end loop;
end $lab$;
select rpc,attesa,count(*) from wait_lab group by 1,2 order by 1,3 desc;
"""


def confronta(name, docker, sql, auth, *, dopo_conferma=False):
    if not __debug__:
        raise RuntimeError('Abilitare le asserzioni di controllo')
    prior = subprocess.check_output(['git', '--no-lazy-fetch', 'show',
                                     '516821382:scripts/tesoreria-prudente/controlli.sql'])
    if hashlib.sha256(prior).hexdigest() != '773575bbeb4e42e7664a0c23bd1e129791b0e4c4869545256bd01b4cf00ce98d':
        raise ValueError('Revisione di confronto diversa')
    current = Path(__file__).with_name('controlli.sql').read_text()
    jobs = list(work)
    if dopo_conferma:
        # Dopo la gara la riga originaria è esaurita. Usare un'altra coppia del seed.
        import uuid
        from scenari import m
        tx, invoice = sql(f"""select t.id,i.id from public.bank_transactions t
          join public.invoices i on i.company_id=t.company_id and i.invoice_number='LAB-100'
          where t.company_id={c} and t.amount=100 and t.external_transaction_id='MOV-'||t.account_id||'-100'
          and t.status='booked' and t.reconciliation_status='pending'""").split('|')
        jobs = [q.replace(m, f"'{uuid.UUID(tx)}'").replace(
            'af310000-0000-4000-a000-000000000030', str(uuid.UUID(invoice))) for q in jobs]
        # La fattura saldata non deve più essere proposta.
        jobs[1] = f"select public.tes_ricerca_commessa({c},'Z89')::text;"
    atteso = '[]' if dopo_conferma else 'PAYMENTS-XML'
    for label, script in [('prima', prior.decode()), ('dopo', current),
                          ('dopo', current), ('prima', prior.decode())]:
        if docker('inspect','--format','{{.HostConfig.NetworkMode}}',name) != 'none':
            raise ValueError('Rete non isolata')
        if sql("""show cron.launch_active_jobs;
        select count(*) from public.bank_transactions where external_transaction_id like 'MOV-%';
        select count(*) from auth.users where email like '%@example.test';
        select count(*) from public.bank_reconciliations;""") != 'off\n50000\n2\n'+str(int(dopo_conferma)):
            raise ValueError('Seed di carico non riconosciuto')
        # La base precedente non possiede l'indice della nuova proposta.
        if label == 'prima':
            sql('drop index if exists public.tes_chiusi_con_documento_v1')
        sql(script)
        # Anche la prima lettura deve trovare la stessa situazione delle bozze e del quadro.
        sql(f"""begin;
        delete from private.tes_bozze where azienda={c};
        delete from private.tes_ultima_analisi where azienda={c};
        delete from private.tes_controlli where azienda={c};
        commit;""")
        print('Avvio', label, flush=True)
        docker('restart','--timeout','60',name)
        for _ in range(120):
            try:
                if sql('show cron.launch_active_jobs') == 'off':
                    break
            except (RuntimeError, subprocess.CalledProcessError):
                pass
            time.sleep(1)
        else:
            raise TimeoutError('Database di laboratorio non pronto')
        print("Carico medio host a un minuto", round(os.getloadavg()[0], 2), flush=True)
        with concurrent.futures.ThreadPoolExecutor(1) as pool:
            attese=pool.submit(sql,campione)
            # Il vecchio quadro non conosce il flag. Verificare che almeno una
            # richiesta abbia eseguito davvero l'analisi anche nella nuova versione.
            jobs[0] = "select jsonb_build_array(q->>'totale',coalesce(q->>'analisi_in_corso','false')) from (select public.tes_quadro("+c+",true) q offset 0) t;"
            try:
                values=misura(name,'postgres',auth,jobs*3)
            except RuntimeError as err:
                if label != 'prima' or 'statement timeout' not in str(err):
                    raise
                print('BASELINE NON SUPERATA: timeout SQL a 60 secondi',flush=True)
                print(attese.result(),flush=True)
                continue
            riepiloghi=[json.loads(values[k]) for k in (0,4,8)]
            assert all(x[0]=='25001' for x in riepiloghi)
            assert any(x[1]=='false' for x in riepiloghi)
            print('Richieste aggregate',sum(x[1]=='true' for x in riepiloghi),flush=True)
            values[::4]=[x[0] for x in riepiloghi]
            assert all(
                (v==atteso if i%4==1 else float(v)==(25001 if i%4==0 else 100))
                for i,v in enumerate(values))
            print(attese.result(),flush=True)
    sql(current)
