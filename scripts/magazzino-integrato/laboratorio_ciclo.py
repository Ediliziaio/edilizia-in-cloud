"""Esegue le prove sulla sola copia temporanea del laboratorio locale storico.
PostgreSQL 17 su macOS. Nessuno schema di produzione, credenziale o URL remoto.
"""
from pathlib import Path
import getpass
import os
import runpy
import subprocess
import sys
import tempfile

import prova_sequenza_materiali as ciclo

MIG = ciclo.ROOT / "supabase/migrations"
SOURCE = Path.home() / "Library/Caches/EdiliziaInCloud/magazzino-audit-postgres/data"
PG_CTL = str(Path(ciclo.PSQL).with_name("pg_ctl"))
USER = getpass.getuser()
DB = "eic_magazzino_integrato"
CLONE = "eic_materiali_sequenza_test"


def estratto(versione, inizio=1, fine=None):
    """Le versioni storiche includono altri moduli che il laboratorio non contiene."""
    file, = MIG.glob(str(versione) + "_*.sql")
    parti = file.read_text(encoding="utf-8").splitlines()
    if fine and len(parti) < fine:
        raise ValueError(file.name)
    return "\n".join(parti[inizio-1:fine]) + "\n"


def prerequisiti(storico_solo=False):
    # Nel laboratorio le quantità sono già numeric. I wrapper commerciali non sono
    # presenti. Si prova il corpo raw, previa verifica dei permessi interni.
    yield "do $$ begin if (select count(*) from information_schema.columns where table_schema='public' and table_name in ('warehouse_stock','warehouse_movements') and column_name='quantity' and data_type='numeric')<>2 then raise exception 'Quantità storiche incompatibili'; end if; end $$;"
    # In produzione authenticated ha USAGE sullo schema, non sulle singole funzioni.
    yield "grant usage on schema private to authenticated;"
    yield estratto(20281019280000, 27, 42)
    # Mancano le squadre. Per questa prova la lettura delle consegne è solo ufficio.
    yield estratto(20290214110000, 42).replace(" or public.campo_lavoro_su_commessa(order_id)", "")
    yield estratto(20290214120000, 1, 62)
    yield estratto(20281105400000, 53, 56)
    yield estratto(20280911000006, 25)
    yield estratto(20280911100006)
    yield estratto(20281022203000, 33, 87) + estratto(20281022203000, 113, 116)
    yield estratto(20290312120000, 20, 60)
    yield estratto(20290312120000, 87, 91)
    yield estratto(20290211120000, 17, 26)
    yield estratto(20281023054000, 39, 53)
    yield estratto(20281023100000, 30, 48)
    yield estratto(20290115180000)
    yield estratto(20290116220000)
    # Prima le pubbliche: il nome delle copie private si calcola dal loro OID.
    yield estratto(20290830110000, 67, 102).replace("private.commercial_raw_rpc_@ID@","public.materiali_da_regolarizzare") + ";"
    yield estratto(20290830200000, 45, 98).replace("private.commercial_raw_rpc_@ID@","public.materiali_scarica_magazzino") + ";"
    yield estratto(20290830110000)
    yield estratto(20290830200000)
    yield estratto(20281028110000, 75).split("\n);")[0] + "\n);"
    yield estratto(20281028130000, 49).split("\n);")[0] + "\n);"
    yield estratto(20281028130000, 69, 105)
    yield estratto(20281028150000, 79, 80)
    yield estratto(20290318120100, 79, 139)
    yield estratto(20290115160000, 8).split("\n);")[0] + "\n);"
    yield estratto(20290318120000, 25, 35)
    yield estratto(20290422100000, 3, 4)
    yield estratto(20290624100200, 36, 37)
    for n in range(10, 19):
        yield estratto(f"20290629{n}0000")
    yield estratto(20281028130000, 201, 204)
    yield estratto(20280926061500, 172, 186)
    yield estratto(20280920120000, 259, 264)
    yield estratto(20280921153700, 134, 136)
    yield estratto(20290312124000, 1, 24)
    yield estratto(20281029180000, 197, 200)
    yield estratto(20290801090000)
    yield estratto(20290816100000)
    yield estratto(20290822110000, 1, 297)
    yield estratto(20290214110000, 95, 98)
    yield estratto(20281030180000, 28, 40)
    yield estratto(20281027160200, 95, 113)
    yield estratto(20281129100000, 216, 349)
    yield estratto(20281022223000, 169, 244)
    if storico_solo:
        return
    yield estratto(20291213145800) * 2
    for versione in (20291213145000, 20291213145100, 20291213145200, 20291213145300, 20291213145600):
        yield estratto(versione)


def verifica_movimento_rapido(qa):
    qa.check_target()
    x = qa.fixture('movimento-rapido')
    stock = qa.lit(x['stock'])
    def chiama(tipo, quantita, attesa=0):
        return qa.actor_call(f"public.warehouse_movimento_rapido({stock},'{tipo}',{quantita},'QA',null)", attesa)
    assert not chiama('carico', 10).returncode
    for q in ('null', -1, 0):
        errore = chiama('scarico', q)
        assert errore.returncode and 'maggiore di zero' in errore.stderr, errore.stderr
    a, b = qa.parallel(lambda: chiama('scarico', 6, 1), lambda: chiama('scarico', 6))
    assert sum(r.returncode == 0 for r in (a, b)) == 1, (a.stderr, b.stderr)
    assert 'Giacenza insufficiente' in (a.stderr + b.stderr)
    assert qa.must(f"select quantity=4 from warehouse_stock where id={stock}") == 't'
    assert qa.must(f"select count(*)=2 and sum(case when movement_type='carico' then quantity else -quantity end)=4 from warehouse_movements where stock_item_id={stock}") == 't'
    print('PASS movimento rapido: null, zero e negativo respinti, un solo scarico concorrente da 6 su 10 e saldo 4')


def prove(data, concorrenza, documenti, browser):
    def sql(testo, database=DB):
        cmd = [ciclo.PSQL, "-X", "-qAt", "-h", "127.0.0.1", "-p", "55439", "-U", USER,
               "-v", "ON_ERROR_STOP=1", "-d", database]
        # La guardia e le eventuali modifiche usano la stessa connessione.
        verifica = f"DO $$ BEGIN IF current_setting('data_directory') <> '{data}' THEN RAISE EXCEPTION 'Clone errato'; END IF; END $$;"
        subprocess.run(cmd, input=verifica + "\n" + testo, text=True, check=True)

    sql("BEGIN; SET LOCAL client_min_messages='warning';\n" + "\n".join(prerequisiti()) + "\nCOMMIT;")
    sys.argv = [__file__, "--ricostruisci-prerequisiti", "--ciclo-rapportino"]
    if ciclo.main(USER):
        raise SystemExit(1)
    if concorrenza or documenti:
        import prova_concorrenza_clone as qa
        sql(f"CREATE DATABASE {CLONE} TEMPLATE {DB};", "postgres")
        sql("create schema eic_test_sequenza; create table eic_test_sequenza.marker(id text primary key);"
            "insert into eic_test_sequenza.marker values ('ciclo-materiali-isolato-20261201');", CLONE)
        sys.argv = [__file__, "--ricostruisci-prerequisiti", "--installa-clone"]
        if ciclo.main(USER):
            raise SystemExit(1)
        qa.ARGS[qa.ARGS.index("-U")+1] = USER
        sql("BEGIN;\n" + estratto(20291213145400) * 2 + "\nCOMMIT;", CLONE)
        qa.check_target()
        if concorrenza:
            qa.main()
            verifica_movimento_rapido(qa)
            runpy.run_path(str(Path(__file__).with_name("prova_ddt_concorrenti.py")))
        if documenti:
            import db
            import unittest
            import test_riferimento_fattura_ddt
            db.ARGS[-1] = CLONE
            sql("BEGIN; SET LOCAL client_min_messages='warning';\n" + estratto(20290404290000, 20, 50) + "\n".join(
                estratto(v) for v in (20290504092500, 20290510110000, 20290801110000,
                                     20290801113000, 20290801120000, 20290801123000)
            ) + "\nCOMMIT;", CLONE)
            sql("BEGIN;\n" + (estratto(20291213145500) + estratto(20291213145700)) * 2 + "\nCOMMIT;", CLONE)
            suite = unittest.defaultTestLoader.loadTestsFromNames(
                ["test_autonomous_invoice", "test_autonomous_invoice_concurrency"])
            if not unittest.TextTestRunner(verbosity=2).run(suite).wasSuccessful():
                raise SystemExit(1)
            test_riferimento_fattura_ddt.verifica()
            import prova_cantiere_fattura
            prova_cantiere_fattura.verifica(browser)
            prova_cantiere_fattura.verifica(anticipato=True)
            prova_cantiere_fattura.verifica(anticipato=True, rettifica=True)
            sql(f"CREATE DATABASE eic_materiali_ui_test TEMPLATE {CLONE};", "postgres")
            runpy.run_path(str(Path(__file__).with_name("test_xml_multi_ddt.py")))


if __name__ == "__main__":
    if set(sys.argv[1:]) - {"--concorrenza", "--documenti", "--browser"} or not __debug__:
        raise SystemExit("Uso senza -O: laboratorio_ciclo.py [--concorrenza] [--documenti] [--browser]")
    if (SOURCE / "postmaster.pid").exists() or (SOURCE / "PG_VERSION").read_text().strip() != "17":
        raise SystemExit("Richiesta la copia storica PostgreSQL 17 ferma")
    if any(p.is_symlink() for p in SOURCE.rglob("*")):
        raise SystemExit("Il laboratorio deve essere autosufficiente")
    for key in list(os.environ):
        if key.startswith("PG"):
            del os.environ[key]
    with tempfile.TemporaryDirectory(prefix="eic-ciclo-", dir="/tmp") as tmp:
        data = Path(tmp) / "data"
        subprocess.run(["cp", "-Rc", str(SOURCE), str(data)], check=True)
        cmd = [PG_CTL, "-D", str(data)]
        avvio = subprocess.run(cmd + ["-l", tmp+"/pg.log", "-o",
            f"-p 55439 -h 127.0.0.1 -k {tmp} -c shared_preload_libraries='' -c session_preload_libraries=''",
            "-w", "start"], check=False)
        if avvio.returncode:
            log = Path(tmp) / "pg.log"
            if log.is_file():
                for line in log.read_text(errors="replace").splitlines():
                    if "FATAL:" in line:
                        print(line, file=sys.stderr)
            raise SystemExit(avvio.returncode)
        try:
            prove(data, "--concorrenza" in sys.argv, "--documenti" in sys.argv or "--browser" in sys.argv, "--browser" in sys.argv)
        finally:
            subprocess.run(cmd + ["-m", "fast", "-w", "stop"], check=True)
