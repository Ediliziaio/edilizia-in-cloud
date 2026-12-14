"""Verifica su due sessioni PostgreSQL 17 senza rete, volumi esterni o credenziali."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import subprocess
import time
import uuid

HERE = Path(__file__).resolve().parent
MIG = HERE.parents[1] / "supabase/migrations"
IMAGE = "public.ecr.aws/supabase/postgres:17.11.0.018"
NAME = "eic-scheda-" + uuid.uuid4().hex
BASE = "10000000-0000-4000-8000-00000000000"
AUTH = "set role authenticated;"
CALL = f"""select warehouse_salva_scheda_articolo('{BASE}1','{BASE}3',
 '{{"name":"Cavo","quantity":2.75,"unit_cost":4,"vat_rate":22,"unita_misura":"m","min_stock_level":0,"warehouse_id":"{BASE}2"}}',
 '{{"paid_date":"2026-12-13","category":"Materiali"}}');"""
CHECK = """select (select count(*) from warehouse_stock),(select sum(quantity) from warehouse_stock),
 (select count(*) from warehouse_movements),(select sum(amount) from company_costs);"""


def sql(script, error=None):
    run = subprocess.run(["docker","exec","-i",NAME,"psql","-XqAt","-v","ON_ERROR_STOP=1",
                          "-v","VERBOSITY=verbose","-h","/tmp","-d","postgres"],
                         text=True,input=script,capture_output=True,timeout=25)
    if error:
        assert run.returncode and error in run.stderr, run.stderr
    elif run.returncode:
        raise RuntimeError(run.stderr)
    return run.stdout.strip()


def prove():
    for _ in range(60):
        if subprocess.run(["docker","exec",NAME,"pg_isready","-qh","/tmp"],capture_output=True).returncode == 0:
            break
        time.sleep(.25)
    else:
        raise RuntimeError("Avvio PostgreSQL fallito")
    assert sql("show server_version_num").startswith("17")
    schema = (HERE / "fixture_scheda.sql").read_text()
    storico = next(MIG.glob("20280904040000_*")).read_text()
    start = storico.index("CREATE OR REPLACE FUNCTION public.warehouse_stock_ensure_initial_movement()")
    schema += storico[start:storico.index("$function$;", start)+11]
    schema += """create constraint trigger trg_wh_stock_initial_movement after insert on warehouse_stock
      deferrable initially deferred for each row execute function warehouse_stock_ensure_initial_movement();"""
    migration = next(MIG.glob("20291213151000_*")).read_text()
    sql(schema)
    sql("begin;"+migration+"rollback;")
    assert sql("select count(*) from pg_proc where proname='warehouse_salva_scheda_articolo'") == "0"
    sql("begin;"+migration+migration+"commit;")
    sql(AUTH+CALL.replace("Materiali","rifiutato"),"23514")
    assert sql(CHECK) == "0||0|"
    print("OK rollback DDL, seconda applicazione e costo rifiutato")
    with ThreadPoolExecutor(max_workers=2) as pool:
        primo = pool.submit(sql, AUTH+"begin;"+CALL+"select pg_sleep(2); commit;")
        for _ in range(20):
            if sql("select count(*) from pg_stat_activity where wait_event='PgSleep'") == "1":
                break
        else:
            raise RuntimeError("Prima sessione non sincronizzata")
        sql(AUTH+CALL,"PT409")
        assert BASE+"3" in primo.result()
    assert sql(AUTH+CHECK) == "1|2.75|1|11.00"
    print("OK due sessioni, un articolo, un carico di 2,75 e un costo di 11")
    altra = AUTH+f"set test.azienda='{BASE}5';"
    assert sql(altra+CHECK) == "0||0|"
    sql(altra+CALL,"42501")
    print("OK altra azienda senza visibilità e scrittura respinta")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("Eseguire senza -O")
    subprocess.run(["docker","run","-d","--rm","--pull=never","--network","none","--user","postgres",
                    "--name",NAME,"--tmpfs","/tmp:rw,mode=1777","--entrypoint","sh",IMAGE,
                    "-c","initdb -D /tmp/pg -A trust --no-locale -E UTF8 && exec postgres -D /tmp/pg -k /tmp -h ''"],
                   check=True,capture_output=True)
    try:
        prove()
    finally:
        subprocess.run(["docker","stop","-t","5",NAME],check=True,capture_output=True)
