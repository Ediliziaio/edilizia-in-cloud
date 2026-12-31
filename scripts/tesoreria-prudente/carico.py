"""Eseguire dopo collaudo.py solo su fixture usa e getta. Il seed viene confermato per sessioni concorrenti."""
import concurrent.futures as cf
import subprocess, time, sys, re, statistics
from pathlib import Path

name = sys.argv[1]
if not re.fullmatch('eic-history-[a-f0-9]{10}',name):
    sys.exit('Richiesto container del replay')
def docker(*args,body=None):
    return subprocess.run(['docker',*args],input=body,text=True,capture_output=True,timeout=240,check=True).stdout.strip()

def sql(body):
    try:
        return docker('exec','-i',name,'psql','-XAtq','-U','supabase_admin','-d','postgres','-v','ON_ERROR_STOP=1',body=body)
    except subprocess.CalledProcessError as e:
        raise RuntimeError(e.stderr[-500:]) from e

if docker('inspect','--format','{{.HostConfig.NetworkMode}}',name)!='none' or sql("show cron.launch_active_jobs;select (select count(*) from auth.users)+(select count(*) from public.bank_transactions)")!='off\n0':
    sys.exit('Serve un laboratorio vuoto senza rete né cron')
source=Path(__file__).with_name('integrale.sql').read_text()
seed=source.split('savepoint con_nome;')[0]
if 'set local session_replication_role=origin;' not in seed or 'savepoint con_nome;' not in source:
    sys.exit('Controllare fixture')
sql("set eic.banca_fixture='isolata';\n"+seed+"commit;")
c="'af310000-0000-4000-a000-000000000001'"
m="'af310000-0000-4000-a000-000000000044'"
args=c+','+m
rows="""'[{"tipo":"invoice","id":"af310000-0000-4000-a000-000000000030","importo":100}]'"""
auth="""
set local request.headers='{"x-azienda-scheda":"af310000-0000-4000-a000-000000000001"}';
set local request.jwt.claim.role='authenticated';
set local request.jwt.claim.sub='af310000-0000-4000-a000-000000000010';
set local request.jwt.claims='{"sub":"af310000-0000-4000-a000-000000000010","role":"authenticated"}';
set local role authenticated;
"""
rev=f"(public.bank_movimento_dettaglio({args})#>>'{{links,revision}}')::int"
work=[f"select public.tes_quadro({c},true)->>'totale';",
      f"select public.tes_ricerca_commessa({c},'Z89')#>>'{{0,titolo}}';",
      f"select public.tes_bozza({args},'salva',{rev},{rows})->0->>'importo';",
      f"select public.bank_movimento_dettaglio({args})#>>'{{links,remaining}}';"]
race=f"""do $$begin
 perform public.tes_conferma_verificata({args},{rows},null,'distinta','23456','Riga 3 fattura PAYMENTS-XML',100);
 perform set_config('lab.esito','salvato',true);
 exception when raise_exception then
 if sqlerrm not like 'Residuo cambiato%' then raise;end if;
 perform set_config('lab.esito','superato',true);
end$$;
select current_setting('lab.esito');"""
def wave(jobs):
    start=time.time()+3
    def run(query):
        result=sql(f"""begin; set local statement_timeout='60s';{auth}
        select pg_sleep(greatest(0,{start}-extract(epoch from clock_timestamp())));
        select extract(epoch from clock_timestamp());
        {query}
        select extract(epoch from clock_timestamp());commit;""").splitlines()
        a,value,b=result
        return float(a),value,float(b)
    with cf.ThreadPoolExecutor(len(jobs)) as pool:
        out=list(pool.map(run,jobs))
    durations=[round(1000*(b-a),2) for a,_,b in out]
    overlap=max(sum(a<=t<=b for a,_,b in out) for t,_,_ in out)
    print('sessioni',len(out),'simultanee',overlap,'ms mediana/max',statistics.median(durations),max(durations),flush=True)
    assert overlap>=2
    return [v for _,v,_ in out]
for i in range(3):
    values=wave(work*3)
    for k,v in enumerate(values):
        assert (v=='PAYMENTS-XML' if k%4==1 else float(v)==(25001 if k%4==0 else 100)),values
results=wave([race]*12)
assert results.count('salvato')==1 and results.count('superato')==11,results
assert sql("select count(*),sum(matched_amount)=100 from public.bank_reconciliations;select count(*) from private.tes_verifiche;select paid_amount=100 from public.invoices where invoice_number='PAYMENTS-XML';")=='1|t\n1\nt'
print('Una registrazione, 11 blocchi per residuo cambiato, totale 100')
# Il classificatore scrive esiti. Si sovrappone alle letture e ai controlli del titolare.
classifier=f"select public.tesoreria_classifica_movimenti({c},5,false)->>'analizzati';"
values=wave([classifier]+[work[0],work[3]]*5+[work[3]])
assert int(values[0])==5 and all(float(v)==(25001 if k%2 else 0) for k,v in enumerate(values[1:11],1)) and float(values[-1])==0,values
print('Classificazione con 11 letture concorrenti, residuo invariato')
