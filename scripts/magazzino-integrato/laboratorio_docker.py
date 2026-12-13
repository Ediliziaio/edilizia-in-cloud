"""Ricostruzione dalla cache privata in un PostgreSQL effimero senza rete."""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path
import db
import laboratorio_ciclo as lab
import prova_concorrenza_clone as qa
from prova_scheda_pg17 import NAME, IMAGE

ARCHIVIO = db.CACHE.parent / 'magazzino-allineamento-20261118-210507/files'


def ricostruisci():
    # Una sola sessione per le migliaia di comandi DDL. Nessun input da rete.
    import build_schema
    build_schema.ROOT = ARCHIVIO
    args = [x.replace("ON_ERROR_STOP=1", "ON_ERROR_STOP=0") for x in db.ARGS]
    with subprocess.Popen(args, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT) as p:
        def ddl(statement):
            p.stdin.write("RESET ALL;\n" + statement + "\n;\n\\echo " + NAME + "\n")
            p.stdin.flush()
            lines = []
            for line in p.stdout:
                if line.strip() == NAME:
                    if any('ERROR:' in s for s in lines):
                        raise db.DbError(''.join(lines))
                    return bool(lines and lines[-1].strip() == 't')
                lines.append(line)
            raise db.DbError("Sessione terminata durante la ricostruzione")
        build_schema.sql = ddl
        finish = build_schema.finish

        def completa(metadata, report):
            # Come --finish, ricarica anche le funzioni che dipendono dalle viste.
            for f in db.load('functions-ready.json') + db.load('aux-functions.json'):
                ddl("SET check_function_bodies=off;SET search_path=public,extensions,auth;" + f['definition'])
            finish(metadata, report)

        build_schema.finish = completa
        build_schema.build()


def impronte():
    tabelle = ("purchase_orders", "purchase_order_items", "warehouse_stock", "warehouse_movements",
               "warehouse_oda_scan_receipts_v3", "ddt_ricezione", "ddt_consegne", "goods_receipts",
               "fatture_ricevute", "company_costs", "article_families", "campo_rapportini",
               "rendiconti_giornalieri", "appalto_rendiconto_righe")
    if '--demo2' in sys.argv:
        import demo2_snapshot
        tabelle = tuple(sorted(set(tabelle) | set(demo2_snapshot.COLS)))
    return qa.must(" union all ".join(
        f"select '{t}',count(*),md5(coalesce(string_agg(md5(jsonb_strip_nulls(to_jsonb(r))::text),',' order by r.id),'')) "
        f"from public.{t} r" for t in tabelle) + " order by 1")


def prova_fusione(protetta):
    # Nessun ID operativo. La fusione storica resta confinata al database effimero.
    a, b = qa.uid(), qa.uid()
    w = qa.must(f"select id from warehouses where company_id='{qa.AZ}' and is_active order by id limit 1")
    qa.must(f"""insert into warehouse_stock(id,company_id,warehouse_id,name,quantity,unit_cost,unita_misura,tracking_mode)
        values ('{a}','{qa.AZ}','{w}','QA materiale A',10,4,'m','fungible'),
               ('{b}','{qa.AZ}','{w}','QA materiale B',5,8,'m','fungible')""")
    fondi = f"public.magazzino_unisci_articoli('{a}',array['{b}'::uuid])"
    saldo = f"select count(*),sum(quantity)::int,sum(quantity*unit_cost)::int from warehouse_stock where id in ('{a}','{b}')"
    assert qa.must(saldo) == '2|15|80'
    movimenti = f"select id, quantity from warehouse_movements where stock_item_id in ('{a}','{b}') order by id"
    # La copia storica può non includere il trigger differito del primo ingresso.
    qa.must(f"""insert into warehouse_movements(stock_item_id,company_id,warehouse_id,quantity,movement_type,performed_by,notes)
        select s.id,s.company_id,s.warehouse_id,s.quantity,'carico','{qa.ADMIN}','QA fusione'
          from warehouse_stock s where s.id in ('{a}','{b}')
            and not exists(select from warehouse_movements m where m.stock_item_id=s.id)""")
    prima = qa.must(movimenti)
    assert len(prima.splitlines()) == 2
    r = qa.actor_call(fondi)
    if not protetta:
        assert not r.returncode, r.stderr
        assert qa.must(saldo) == '1|15|60'
        print("RIPRODOTTO fusione precedente, 15 metri da 80 a 60 euro")
        return
    assert r.returncode and 'PT409' in r.stderr, r.stderr
    assert qa.must(saldo) == '2|15|80'
    qa.must(f"update warehouse_stock set unit_cost=4, quantity_reserved=1 where id='{b}'")
    r = qa.actor_call(fondi)
    assert r.returncode and 'prenotazioni' in r.stderr, r.stderr
    assert qa.must(saldo) == '2|15|60'
    qa.must(f"update warehouse_stock set quantity_reserved=0, internal_code='QA-{b}' where id='{b}'")
    r = qa.actor_call(fondi)
    assert r.returncode and 'codici' in r.stderr, r.stderr
    qa.must(f"update warehouse_stock set internal_code=null where id='{b}'")
    r = qa.actor_call(fondi)
    assert not r.returncode, r.stderr
    assert qa.must(saldo) == '1|15|60'
    r = qa.actor_call(fondi)
    assert r.returncode and 'P0002' in r.stderr, r.stderr
    assert qa.must(saldo) == '1|15|60'
    assert qa.must(movimenti) == prima
    assert qa.must(f"select count(*),sum(quantity)::int from warehouse_movements where stock_item_id='{a}'") == '2|15'
    print("PASS fusione, differenze di prezzo, prenotazioni e codici protetti, due movimenti e 15 metri dopo retry")


def sequenza():
    # Database distinto dal clone delle prove concorrenti.
    nome = 'eic_lotto_erp'
    subprocess.run(db.ARGS[:-1]+['postgres'], check=True, text=True,
                   input=f'create database {nome} template {lab.DB};')
    qa.ARGS[-1] = nome
    qa.ARGS[qa.ARGS.index('-U') + 1] = lab.USER
    basi = list(lab.prerequisiti(storico_solo=True))
    basi.extend(lab.estratto(v) for v in (
        20290312123000, 20290313200000, 20290421100000, 20290423109000,
        20290423110000, 20290502081500, 20290801080000))
    basi.extend((lab.ciclo.SQL / file).read_text() for file in lab.ciclo.SEQUENZA)
    basi.append(lab.estratto(20290404290000, 20, 50))
    basi.extend(lab.estratto(v) for v in (
        20290504092500, 20290510110000, 20290801110000, 20290801113000,
        20290801120000, 20290801123000))
    qa.must("BEGIN; SET LOCAL client_min_messages='warning';\n" + "\n".join(basi) + "\nCOMMIT;")
    qa.must(lab.estratto(20290820220000))
    qa.must("""alter table public.appalto_rendiconto_righe add column if not exists voce_computo_id uuid,
        add column if not exists extra_contratto boolean default false, add column if not exists viaggio jsonb;""")
    qa.must(lab.estratto(20290629190000,31,43))
    if qa.must("select to_regprocedure('public.costo_orario_calcolato(uuid)') is null") == 't':
        qa.must("set check_function_bodies=off;"+lab.estratto(20290415100000,67,103))
    qa.must(lab.estratto(20290703200000))
    if '--demo2' in sys.argv:
        import demo2_snapshot
        qa.must(lab.estratto(20281028150000,82,85))
        demo2_snapshot.carica(qa)
    lotto = "\n".join(lab.estratto(20291213145000 + i * 100) for i in range(9))
    lotto += "\n" + lab.estratto(20291213150000) + lab.estratto(20291213151000) + lab.estratto(20291213152000) + lab.estratto(20291213153000) + lab.estratto(20291213154000) + lab.estratto(20291213155000)
    verifica = """select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in
        ('warehouse_salva_scheda_articolo','campo_configurazione_salva','listino_da_ricezione','saldi_materiali_cantiere')"""
    prima = impronte()
    archivio = '/tmp/pre.dump'
    pg = ['docker', 'exec', NAME, 'env', 'PGHOST=/tmp', 'PGPORT=55439']
    subprocess.run(pg + ['pg_dump', '-Fc', '-f', archivio, nome], check=True)
    assert qa.must(verifica) == "0"
    qa.must("BEGIN;\n" + lotto + "\nROLLBACK;")
    assert qa.must(verifica) == "0" and impronte() == prima
    qa.must("BEGIN;\n" + lotto + "\nCOMMIT;")
    assert qa.must(verifica) == "4"
    qa.must("BEGIN;\n" + lotto + "\nCOMMIT;")
    assert qa.must(verifica) == "4"
    print("PASS 15 migrazioni in ordine, rollback e seconda applicazione")
    if '--demo2' in sys.argv:
        # Le colonne aggiunte devono rimanere vuote sui dati storici.
        assert qa.must('''select not exists(select from warehouse_movements where rendiconto_id is not null or consumo_id is not null)
           and not exists(select from appalto_rendiconto_righe where prelievo_stock_id is not null or consumo_id is not null)
           and not exists(select from article_families where acquisto_origine is not null)''')=='t'
        dopo=impronte()
        assert dopo==prima, set(dopo.splitlines())-set(prima.splitlines())
        demo2_snapshot.salva(pg, nome, qa)
    deposito = qa.must(f"select id from warehouses where company_id='{qa.AZ}' and is_active order by id limit 1")
    assert deposito
    articolo = qa.uid()
    payload = dict(name='QA-'+articolo, quantity=2.75, unit_cost=4, vat_rate=22,
                   unita_misura='m', min_stock_level=0, warehouse_id=deposito)
    chiamata = f"""public.warehouse_salva_scheda_articolo('{qa.AZ}','{articolo}',{qa.lit(payload)},
        jsonb_build_object('paid_date',current_date,'category','Materiali'))"""
    risposta = qa.actor_call(chiamata)
    assert not risposta.returncode, risposta.stderr
    retry = qa.actor_call(chiamata)
    assert retry.returncode and 'PT409' in retry.stderr, retry.stderr
    assert qa.must(f"""select (select quantity from warehouse_stock where id='{articolo}')=2.75
        and (select count(*)=1 and sum(quantity)=2.75 from warehouse_movements where stock_item_id='{articolo}')
        and (select count(*)=1 and sum(amount)=11 from company_costs where name like 'QA-{articolo}%')""") == 't'
    print("PASS scheda sullo schema ricostruito, un carico e un costo dopo retry")
    vista = json.loads(qa.must(f"""select json_build_object('quantity',quantity,'updated_at',updated_at)
        from warehouse_stock where id='{articolo}'"""))
    payload.update(quantity=2.5)
    rettifica = f"""public.warehouse_salva_scheda_articolo('{qa.AZ}','{articolo}',{qa.lit(payload)},null,{qa.lit(vista)})"""
    risposta = qa.actor_call(rettifica)
    assert not risposta.returncode, risposta.stderr
    conflitto = qa.actor_call(rettifica)
    assert conflitto.returncode and 'PT409' in conflitto.stderr, conflitto.stderr
    assert qa.must(f"""select (select quantity from warehouse_stock where id='{articolo}')=2.5
        and (select count(*)=2 and sum(quantity) filter (where movement_type='scarico')=0.25
             from warehouse_movements where stock_item_id='{articolo}')
        and (select count(*)=1 and sum(amount)=11 from company_costs where name like 'QA-{articolo}%')""") == 't'
    print("PASS rettifica da 2,75 a 2,50, dati obsoleti respinti, costo originario invariato")
    prova_fusione(True)
    import prova_rendiconto
    prova_rendiconto.verifica()
    if '--bimestre' in sys.argv:
        import bimestre
        bimestre.verifica()
    if "--http" in sys.argv:
        import prova_http_lotto
        prova_http_lotto.verifica(NAME)
    ripristino = 'eic_ripristino'
    subprocess.run(pg + ['createdb', '-T', 'template0', ripristino], check=True)
    subprocess.run(pg + ['pg_restore', '--exit-on-error', '-d', ripristino, archivio], check=True)
    qa.ARGS[-1] = ripristino
    assert qa.must(verifica) == "0" and impronte() == prima
    print("PASS backup ripristinato su database vuoto, impronte invariate",len(prima.splitlines()))
    prova_fusione(False)
    qa.ARGS[-1] = lab.CLONE


def prove(tmp):
    wrapper = tmp / 'psql'
    wrapper.write_text('#!/bin/sh\nexec docker exec -i ' + NAME + ' psql "$@"\n')
    wrapper.chmod(0o700)
    db.REPORT = tmp
    db.ARGS[0] = qa.ARGS[0] = lab.ciclo.PSQL = str(wrapper)
    db.ARGS[db.ARGS.index('-U') + 1] = lab.USER = 'postgres'
    for _ in range(60):
        if not subprocess.run(['docker','exec',NAME,'pg_isready','-qh','127.0.0.1','-p','55439'],
                              capture_output=True).returncode:
            break
        time.sleep(.25)
    else:
        raise RuntimeError("Avvio PostgreSQL fallito")
    subprocess.run(db.ARGS[:-1]+['postgres'], check=True, text=True,
                   input='create role anon; create role authenticated; create role service_role; create database eic_magazzino_integrato;')
    ricostruisci()
    import load_history
    import install_proposals
    load_history.load_history(solo_attori='--demo2' in sys.argv)
    install_proposals.install()
    sequenza()
    if len(sys.argv)==1:
        lab.prove('/tmp/pg', True, True, False)


if __name__ == '__main__':
    if sys.argv[1:] not in (['--demo2'], ['--demo2','--bimestre','--http'], [], ['--solo-lotto'], ['--bimestre'], ['--http'], ['--bimestre','--http']):
        raise SystemExit('Uso: laboratorio_docker.py [--demo2 [--bimestre --http] | --solo-lotto | --bimestre | --http | --bimestre --http]')
    if not __debug__:
        raise SystemExit("Eseguire senza -O")
    subprocess.run(['docker','run','-d','--rm','--pull=never','--network','none','--user','postgres',
                    '--name',NAME,'--tmpfs','/tmp:rw,mode=1777','--entrypoint','sh',IMAGE,
                    '-c','initdb -D /tmp/pg -A trust --no-locale -E UTF8 && exec postgres -D /tmp/pg -k /tmp -h 127.0.0.1 -p 55439'],
                   check=True,capture_output=True)
    try:
        with tempfile.TemporaryDirectory() as tmp:
            prove(Path(tmp))
    finally:
        subprocess.run(['docker','stop','-t','5',NAME],check=True,capture_output=True)
