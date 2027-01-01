"""Solo PostgreSQL usa e getta su socket locale, nessuna connessione TCP."""
import os, sys, subprocess, concurrent.futures
from pathlib import Path
here=Path(__file__).resolve().parent
mig=here.parents[1]/'supabase/migrations'
socket=Path(sys.argv[1]).resolve()
if not __debug__ or not (socket/'.s.PGSQL.5432').is_socket() or not str(socket).startswith('/private/tmp/'):
    sys.exit('Servono Python senza ottimizzazione e un socket temporaneo locale in /private/tmp/')
db='tes_test_'+str(os.getpid())
args=['-h',str(socket),'-p','5432']
def run(s,ok=True):
    p=subprocess.run(['psql','-XAtq','-v','ON_ERROR_STOP=1',*args,'-d',db],input=s,text=True,capture_output=True)
    if ok and p.returncode: raise RuntimeError(p.stderr[-1500:])
    return p.returncode,p.stdout.strip(),p.stderr
def fn(version,name,end='$function$;'):
    txt=next(mig.glob(version+'_*.sql')).read_text()
    start=txt.lower().index('create or replace function '+name+'(')
    return txt[start:txt.index(end,start)+len(end)]
C,T,I,J,B,U=[f'00000000-0000-4000-8000-{i:012d}' for i in range(1,7)]
def rows(i=I,amount=732):
    return f"""'[{{"tipo":"invoice","id":"{i}","importo":{amount}}}]'"""
def old(i=I):
    return f"select public.riconcilia_movimento_su_documenti('{T}',{rows(i)},null);"
def race(sql):
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        results=list(pool.map(lambda s:run(s,False),[sql,sql]))
    assert sum(r[0]==0 for r in results)==1,results
    assert run('select count(*) from invoice_payments')[1]=='1'
subprocess.run(['createdb',*args,db],check=True)
try:
    run(f"""
create schema auth;create schema private;
create function auth.uid() returns uuid language sql as $$select '{U}'::uuid$$;
create function public.richiedi_riconciliazione_banca(uuid) returns boolean language sql as 'select true';
create function public.user_can_access_company(uuid) returns boolean language sql as $$select $1='{C}'::uuid$$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as 'select false';
create function public.puo_incassare_fatture(uuid) returns boolean language sql as 'select true';
create function public.puo_gestire_scadenze(uuid) returns boolean language sql as 'select true';
create function private.bank_operativa_access(uuid,boolean) returns void language plpgsql as $$begin if not public.user_can_access_company($1) then raise exception 'Accesso negato'; end if; end$$;
create table bank_transactions(id uuid primary key, company_id uuid,amount numeric,booking_date date,status text,transaction_type text,currency text,description text,reference text,debtor_name text,creditor_name text,debtor_iban text,creditor_iban text,metadata jsonb,account_id uuid,reconciliation_status text default 'pending',linked_invoice_id uuid,linked_installment_id uuid,linked_scadenza_id uuid,linked_cost_id uuid,chiuso_senza_documento text,proposta_rifiutata_at timestamptz);
create table scadenze(id uuid,company_id uuid,invoice_id uuid,fattura_ricevuta_id uuid);
create table invoices(id uuid primary key,company_id uuid,invoice_number text,total numeric,paid_amount numeric,status text,external_provider text,deleted_at date,payment_date date,updated_at timestamptz);
create table invoice_payments(invoice_id uuid,company_id uuid,amount numeric,payment_date date,payment_method text,reference text,notes text);
create table prima_nota_entries(bank_transaction_id uuid);
create table bank_reconciliations(id uuid default gen_random_uuid(),company_id uuid,transaction_id uuid,invoice_id uuid,documento_id uuid,fattura_ricevuta_id uuid,rata_fornitore_id uuid,scadenza_id uuid,matched_amount numeric,match_type text,matched_at timestamptz,matched_by uuid,notes text,ripartita boolean,unmatched_at timestamptz);
insert into bank_transactions(id,company_id,amount,booking_date,status,transaction_type,currency,description,account_id) values('{T}','{C}',732,current_date,'booked','credit','EUR','Accrediti effetti distinta 12345','{U}');
insert into invoices values('{I}','{C}','12/A',732,0,'issued','xml_import'),('{J}','{B}','12/B',732,0,'issued','xml_import');
"""+fn('20290419140000','public.riconcilia_movimento_su_documenti')+fn('20281121100000','public.fn_update_invoice_on_payment')+"""
create trigger pagamenti after insert or update or delete on invoice_payments for each row execute function public.fn_update_invoice_on_payment();
""")
    assert 'Fattura non trovata' in run(old(J),False)[2]
    race(old())
    print('Baseline: altra azienda respinta, 1 su 2 conferme concorrenti, incasso senza prova RIPRODOTTO')
    from controlli import verifica
    verifica(run,fn,race,rows,old,C,T,I,J,B,U,here)
finally:
    subprocess.run(['dropdb',*args,db],check=True)
