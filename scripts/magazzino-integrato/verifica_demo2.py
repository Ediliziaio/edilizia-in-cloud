"""Ripristina solo i due archivi locali in un nuovo laboratorio privo di rete."""
import subprocess
import time
from demo2_snapshot import cartella, AZ, COLS, ADMIN
from load_history import VIEWER, DENIED
from prova_scheda_pg17 import NAME, IMAGE

PG=['docker','exec','-i',NAME,'env','PGHOST=/tmp','PGPORT=55439']
def sql(db,q):
    return subprocess.run(PG+['psql','-XqAt','-v','ON_ERROR_STOP=1',db],input=q,
                          text=True,stdout=subprocess.PIPE,check=True).stdout.strip()

def verifica():
    path=cartella()
    for _ in range(60):
        if not subprocess.run(PG+['pg_isready','-q']).returncode: break
        time.sleep(.25)
    else: raise RuntimeError('PostgreSQL non disponibile')
    sql('postgres','create role anon; create role authenticated; create role service_role;')
    for db in ['prima','dopo']:
        sql('postgres',f'create database {db} template template0')
        with (path/(db+'.dump')).open('rb') as f:
            subprocess.run(PG+['pg_restore','--exit-on-error','-d',db],stdin=f,check=True)
    # Usa tutti e soli i campi precedenti, anche quelli nulli e i JSON annidati.
    queries=[]
    for t in COLS:
        fields=sql('prima',f"""select string_agg(quote_ident(attname),',' order by attnum)
            from pg_attribute where attrelid='public.{t}'::regclass and attnum>0 and not attisdropped""")
        queries.append(f"""select '{t}',count(*),md5(string_agg(md5(to_jsonb(r)::text),',' order by id))
            from (select {fields} from public.{t}) r""")
    q=' union all '.join(queries)+' order by 1'
    before=sql('prima',q)
    assert before==sql('dopo',q)
    print('PASS ripristino archivi, impronte complete su',len(queries),'tabelle')
    # Riferimenti delle colonne estratte, esclusi i riferimenti interni ai JSON.
    targets=dict(order_id='orders',stock_item_id='warehouse_stock',supplier_id='suppliers',fornitore_id='suppliers',
        purchase_order_id='purchase_orders',purchase_order_item_id='purchase_order_items',
        warehouse_id='warehouses',delivery_warehouse_id='warehouses',destination_warehouse_id='warehouses',
        order_item_id='order_items',ddt_id='ddt_ricezione',ddt_ricezione_id='ddt_ricezione',
        operazione_id='ddt_operazioni_consegna',riga_id='ddt_righe',movimento_id='warehouse_movements',
        consegna_origine_id='ddt_consegne',fattura_ricevuta_id='fatture_ricevute',rapportino_id='campo_rapportini',
        da_rapportino_id='campo_rapportini',rendiconto_giornaliero_id='rendiconti_giornalieri')
    checks=[f"select '{t}.{k}' where exists(select from {t} r where r.{k} is not null and not exists(select from {targets[k]} x where x.id=r.{k}))"
        for t,cols in COLS.items() for k in cols.split() if k.endswith('_id') and k!='company_id']
    broken=sql('dopo',' union all '.join(checks))
    assert not broken,broken
    print('PASS riferimenti operativi',len(checks))
    ordine=sql('dopo',f"select id from orders where company_id='{AZ}' and deleted_at is null order by id limit 1")
    for actor in [ADMIN,VIEWER,DENIED]:
        query=f"""begin; set local role authenticated; set local request.jwt.claim.sub='{actor}';
            set local request.jwt.claims='{{"sub":"{actor}","role":"authenticated"}}';
            set local request.headers='{{"x-azienda-scheda":"{AZ}"}}'; """
        if actor==ADMIN:
            expected=sql('dopo',f"select count(*) from private.saldi_materiali_cantiere('{AZ}','{ordine}')")
            assert sql('dopo',query+f"select count(*) from public.saldi_materiali_cantiere('{ordine}');rollback;")==expected
        else:
            sql('dopo',query+f"""do $$begin perform * from public.saldi_materiali_cantiere('{ordine}');
                raise exception 'Accesso inatteso'; exception when insufficient_privilege then
                if sqlerrm <> 'Accesso ai saldi non consentito' then raise; end if;
                end$$;rollback;""")
    print('PASS saldi su commessa storica, amministratore ammesso, lettore e altra azienda respinti')
    print(sql('dopo',f"""
        create temp table saldi as select o.id commessa,s.*,public.ddt_unita(public.unita_confrontabile(i.unita_misura)) um
        from public.orders o cross join lateral private.saldi_materiali_cantiere(o.company_id,o.id) s
        join order_items i on i.id=s.riga
        where o.company_id='{AZ}' and o.deleted_at is null;
        select case when disponibili is null then 'sospeso' when disponibili<0 then 'negativo' else 'ok' end,
            um,count(*),count(*) filter(where consegnati=0),count(distinct commessa)
            from saldi group by 1,2 order by 1,3 desc;
        select 'negativo',um,consegnati,usati,rientrati,disponibili from saldi where disponibili<0 order by riga;
        select 'commesse',count(*),count(*) filter(where deleted_at is null) from orders;
        select 'anomalie stock',count(*) from warehouse_stock where quantity<0 or quantity_reserved>quantity
            or quantity_available is distinct from quantity-quantity_reserved;
    """))

if __name__=='__main__':
    if not __debug__: raise SystemExit('Eseguire senza -O')
    subprocess.run(['docker','run','-d','--rm','--pull=never','--network','none','--user','postgres',
                    '--name',NAME,'--tmpfs','/tmp:rw,mode=1777','--entrypoint','sh',IMAGE,
                    '-c','initdb -D /tmp/pg -A trust --no-locale -E UTF8 && exec postgres -D /tmp/pg -k /tmp -h 127.0.0.1 -p 55439'],
                   check=True,capture_output=True)
    try: verifica()
    finally: subprocess.run(['docker','stop','-t','5',NAME],check=True,capture_output=True)
