"""Prova la sequenza nel database locale dedicato con rollback, oppure
installa esplicitamente le proposte nel solo clone contrassegnato per i test.
I dati della prova sintetica sono sempre annullati. Nessun URL remoto accettato.
"""
from pathlib import Path
import json
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[2]
SQL = ROOT / "docs/sql-proposte"
PSQL = "/opt/homebrew/opt/postgresql@17/bin/psql"
SEQUENZA = (
    "materiali-preferenze-azienda.sql",
    "oda-arrivo-permessi-decimali.sql",
    "ricezione-oda-autonoma.sql",
    "ddt_consegna_residuo_atteso.sql",
    "collega-ricezione-autonoma-ddt.sql",
    "ricezione-ddt-contatori.sql",
    "guardia-ddt-arrivi-legacy.sql",
    "fattura-ricezione-autonoma-senza-ddt.sql",
    "fattura-ricezione-autonoma-rettifica.sql",
    "fattura-ricezione-autonoma-lettura.sql",
    "fattura-ricezione-autonoma-note-lettura.sql",
    "ddt-prezzo-stock-cronologico.sql",
    "ricezione-autonoma-fattura-costo.sql",
    "ricezione-autonoma-fattura-cronologia.sql",
    "fattura-ricezione-autonoma-senza-ddt-costo.sql",
    "fattura-ricezione-autonoma-rettifica-costo.sql",
    "fattura-ricezione-ddt-successivo.sql",
    "margine-costi-magazzino-provvisori.sql",
    "margine-ricezione-autonoma-incerta.sql",
    "margine-ddt-ordinario-storno.sql",
    "ricezione-autonoma-unita-snapshot.sql",
)

def main(utente="eic_test"):
    if any(arg not in ("--ricostruisci-prerequisiti", "--installa-clone", "--ciclo-rapportino") for arg in sys.argv[1:]):
        raise SystemExit("Uso: prova_sequenza_materiali.py [--ricostruisci-prerequisiti] [--installa-clone] [--ciclo-rapportino]")
    ciclo = "--ciclo-rapportino" in sys.argv
    if ciclo and "--installa-clone" in sys.argv:
        raise SystemExit("Il ciclo rapportino richiede rollback integrale")
    q = 100 if ciclo else 4
    clone = "--installa-clone" in sys.argv[1:]
    database = "eic_materiali_sequenza_test" if clone else "eic_magazzino_integrato"
    guardia = "DO $$ BEGIN IF current_database() <> '" + database + "' OR inet_server_addr() NOT IN ('127.0.0.1'::inet, '::1'::inet) OR inet_server_port() <> 55439 THEN RAISE EXCEPTION 'Database locale dedicato richiesto'; END IF; END $$;"
    if clone:
        guardia += "DO $$ BEGIN IF to_regclass('eic_test_sequenza.marker') IS NULL OR NOT EXISTS(SELECT 1 FROM eic_test_sequenza.marker WHERE id='ciclo-materiali-isolato-20261201') THEN RAISE EXCEPTION 'Contrassegno clone assente'; END IF; END $$;"
    chunks = ["\\set ON_ERROR_STOP on", "BEGIN;", "SET LOCAL client_min_messages='warning';", "SET LOCAL lock_timeout='3s';", "SET LOCAL statement_timeout='30s';", guardia]
    if "--ricostruisci-prerequisiti" in sys.argv[1:]:
        for name in ("20290312123000_ddt_confronto_ordini_arrivi.sql", "20290313200000_ddt_carico_e_costi_provvisori.sql", "20290421100000_documenti_prezzi_materiali_preparati.sql", "20290423109000_fatture_ddt_commesse_multiple.sql", "20290423110000_fatture_ddt_permessi_documenti.sql", "20290502081500_prezzi_certi_fatture_ddt_commessa.sql"):
            testo = (ROOT / "supabase/migrations" / name).read_text(encoding="utf-8")
            if re.search(r"(?im)^\s*(begin|commit|rollback)\s*;\s*$", testo):
                raise RuntimeError(f"Controllo transazione esplicita: {name}")
            chunks += [f"\\echo PREREQUISITO {name}", testo]
    versione = ROOT / "supabase/migrations/20290801080000_fattura_parziale_non_valorizza_residuo.sql"
    base = versione.read_text(encoding="utf-8")
    if re.search(r"(?im)^\s*(begin|commit|rollback)\s*;\s*$", base):
        raise RuntimeError(f"Controllo transazione esplicita: {versione.name}")
    chunks += [f"\\echo MIGRAZIONE VERSIONATA {versione.name}", base, """DO $$ DECLARE f text; BEGIN
      IF to_regprocedure('private.ddt_valorizza_applica(uuid,uuid,jsonb,boolean)') IS NULL THEN RAISE EXCEPTION 'Funzione prezzi privata mancante'; END IF;
      SELECT pg_get_functiondef('private.ddt_valorizza_applica(uuid,uuid,jsonb,boolean)'::regprocedure) INTO f;
      IF position('if totale_q>=r.quantita then' IN f)=0 THEN RAISE EXCEPTION 'Protezione fattura parziale non installata'; END IF;
    END $$;"""]
    for passaggio in (1, 2):
        for name in SEQUENZA:
            text = (SQL / name).read_text(encoding="utf-8")
            if re.search(r"(?im)^\s*(begin|commit|rollback)\s*;\s*$", text):
                raise RuntimeError(f"Controllo transazione esplicita: {name}")
            chunks += [f"\\echo PASSAGGIO {passaggio} FASE {name}", text]
        if passaggio == 1:
            chunks += ["\\echo MEMORIZZA DEFINIZIONI", """CREATE TEMP TABLE qa_definizioni AS
              SELECT firma,pg_get_functiondef(to_regprocedure(firma)) definizione FROM unnest(ARRAY[
               'public.ddt_conferma_consegna(uuid,uuid,jsonb)',
               'public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)',
               'public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)',
               'public.insert_goods_receipt_atomic(uuid,uuid,numeric,text,uuid,text,text,uuid,text,text)',
               'public.warehouse_register_carico_v2(uuid,uuid,jsonb,uuid,uuid,text)',
               'public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)',
               'public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid)',
               'public.ricezione_autonoma_candidati_ddt(uuid,uuid,uuid)',
               'public.ricezione_autonoma_escludi_ddt(uuid,uuid,uuid,text,uuid)',
               'public.ricezione_autonoma_revoca_esclusione(uuid,uuid,text,uuid)',
               'public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)',
               'public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)',
               'public.fattura_ricezioni_autonome_candidati(uuid,text,uuid)',
               'public.fattura_ricezione_note_candidati(uuid,uuid,integer)',
               'public.ddt_prezzo_stock(uuid,uuid)',
               'private.ricezione_autonoma_costo_certo(uuid,uuid)',
               'private.ricezione_autonoma_costo_diretto(uuid,uuid)',
               'public.warehouse_receipt_totals_v4(uuid)',
               'public.warehouse_receipt_reconciliation_preview_v4(uuid)',
               'private.fattura_ricezione_autonoma_guardia()'
              ]) firma;"""]
    chunks += ["\\echo CONTROLLO DEFINIZIONI", """DO $$ DECLARE firma text; definizione text; BEGIN
      FOREACH firma IN ARRAY ARRAY[
        'public.ricezione_autonoma_collega_ddt(uuid,uuid,uuid,numeric,numeric,numeric,uuid)',
        'public.fattura_collega_ricezione_autonoma(uuid,text,uuid,numeric,uuid,boolean)',
        'public.fattura_rettifica_ricezione_autonoma(uuid,numeric,text,uuid,text,uuid,boolean)',
        'public.fattura_ricezione_note_candidati(uuid,uuid,integer)'
      ] LOOP
        IF to_regprocedure(firma) IS NULL THEN RAISE EXCEPTION 'RPC mancante: %',firma; END IF;
        SELECT pg_get_functiondef(to_regprocedure(firma)) INTO definizione;
        IF position('UNITA_RICEZIONE_SNAPSHOT_V1' IN definizione)=0 THEN RAISE EXCEPTION 'Snapshot unità assente: %',firma; END IF;
      END LOOP;
      IF to_regprocedure('public.ricezione_ddt_legacy_guard(uuid,uuid)') IS NULL OR to_regprocedure('public.ricezione_autonoma_verifica_ddt(uuid)') IS NULL THEN RAISE EXCEPTION 'Guardie DDT mancanti'; END IF;
      FOR firma,definizione IN SELECT * FROM (VALUES
       ('public.ddt_conferma_consegna(uuid,uuid,jsonb)','RICEZIONE_AUTONOMA_QUOTE_V1'),
       ('public.warehouse_receive_oda_autonoma(uuid,uuid,jsonb,date,uuid,text)','RICEZIONE_AUTONOMA_DDT_LOCK_V1'),
       ('public.receive_from_oda_via_scans(uuid,uuid,jsonb,text,uuid)','RICEZIONE_DDT_LEGACY_LOCK_V1'),
       ('public.insert_goods_receipt_atomic(uuid,uuid,numeric,text,uuid,text,text,uuid,text,text)','RICEZIONE_DDT_LEGACY_LOCK_V1'),
       ('public.warehouse_register_carico_v2(uuid,uuid,jsonb,uuid,uuid,text)','RICEZIONE_DDT_LEGACY_LOCK_V1'),
       ('public.oda_registra_arrivo(uuid,jsonb,text,date,uuid,text,text,uuid)','RICEZIONE_DDT_LEGACY_LOCK_V1'),
       ('public.ddt_prezzo_stock(uuid,uuid)','RICEZIONE_AUTONOMA_COSTO_V1'),
       ('private.ricezione_autonoma_costo_certo(uuid,uuid)','RICEZIONE_DIRETTA_COSTO_V1'),
       ('private.ricezione_autonoma_costo_diretto(uuid,uuid)','FATTURA_DDT_SUCCESSIVO_V1')
      ) AS check_markers(firma,marcatore) LOOP
        IF to_regprocedure(firma) IS NULL OR position(definizione IN pg_get_functiondef(to_regprocedure(firma)))=0 THEN RAISE EXCEPTION 'Protezione % assente in %',definizione,firma; END IF;
      END LOOP;
      IF EXISTS(SELECT 1 FROM qa_definizioni q WHERE to_regprocedure(q.firma) IS NULL OR q.definizione IS DISTINCT FROM pg_get_functiondef(to_regprocedure(q.firma))) THEN
        RAISE EXCEPTION 'Una definizione cambia alla seconda applicazione';
      END IF;
    END $$;""", "SAVEPOINT qa_dati;", "\\echo PROVA SINTETICA RICEZIONE FATTURA DDT", """
    CREATE TEMP TABLE qa_ids AS SELECT gen_random_uuid() supplier_id,gen_random_uuid() order_id,gen_random_uuid() stock_id,
      gen_random_uuid() order_item_id,gen_random_uuid() po_id,gen_random_uuid() poi_id,gen_random_uuid() invoice_id,
      gen_random_uuid() ddt_id,gen_random_uuid() ddt_riga_id,gen_random_uuid() receive_key,gen_random_uuid() invoice_key,
      gen_random_uuid() ddt_key,w.id warehouse_id FROM public.warehouses w
      WHERE w.company_id='d2000000-0000-4000-a000-000000000002' ORDER BY w.is_default DESC,w.id LIMIT 1;
    DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM qa_ids) THEN RAISE EXCEPTION 'Magazzino sintetico assente'; END IF; END $$;
    INSERT INTO public.suppliers(id,company_id,name) SELECT supplier_id,'d2000000-0000-4000-a000-000000000002','Fornitore QA' FROM qa_ids;
    INSERT INTO public.orders(id,company_id,description,order_code) SELECT order_id,'d2000000-0000-4000-a000-000000000002','Collaudo QA','QA-'||order_id FROM qa_ids;
    INSERT INTO public.warehouse_stock(id,company_id,warehouse_id,name,quantity,unit_cost,unita_misura,tracking_mode) SELECT stock_id,'d2000000-0000-4000-a000-000000000002',warehouse_id,'Articolo QA',0,10,'m','fungible' FROM qa_ids;
    INSERT INTO public.order_items(id,order_id,name,quantity,stock_item_id,unita_misura,purchase_price) SELECT order_item_id,order_id,'Posizione QA',@Q@,stock_id,'m',10 FROM qa_ids;
    INSERT INTO public.purchase_orders(id,company_id,supplier_id,oda_number,status,order_id,delivery_warehouse_id) SELECT po_id,'d2000000-0000-4000-a000-000000000002',supplier_id,'QA-'||po_id,'confermato',order_id,warehouse_id FROM qa_ids;
    INSERT INTO public.purchase_order_items(id,company_id,purchase_order_id,order_item_id,stock_item_id,description,quantity,unit_of_measure,unit_price) SELECT poi_id,'d2000000-0000-4000-a000-000000000002',po_id,order_item_id,stock_id,'Posizione QA',@Q@,'m',10 FROM qa_ids;
    INSERT INTO public.fatture_ricevute(id,company_id,cedente_ragione_sociale,numero_fattura,data_fattura,fornitore_id,righe) SELECT invoice_id,'d2000000-0000-4000-a000-000000000002','Fornitore QA','QA-'||invoice_id,CURRENT_DATE,supplier_id,'[{"numero_linea":1,"quantita":@Q@,"unita_misura":"m","imponibile":@IMP@}]'::jsonb FROM qa_ids;
    INSERT INTO public.ddt_ricezione(id,company_id,purchase_order_id,warehouse_id,numero_ddt,supplier_id) SELECT ddt_id,'d2000000-0000-4000-a000-000000000002',po_id,warehouse_id,'DDT-QA',supplier_id FROM qa_ids;
    INSERT INTO public.ddt_righe(id,company_id,ddt_ricezione_id,descrizione,unita_misura,quantita,purchase_order_item_id) SELECT ddt_riga_id,'d2000000-0000-4000-a000-000000000002',ddt_id,'Posizione QA','m',@Q@,poi_id FROM qa_ids;
    GRANT SELECT ON qa_ids TO authenticated;
    SET LOCAL ROLE authenticated;
    SET LOCAL request.jwt.claim.sub='80000000-0000-4000-a000-000000000001';
    SET LOCAL request.jwt.claims='{"sub":"80000000-0000-4000-a000-000000000001","role":"authenticated"}';
    SET LOCAL request.headers='{"x-azienda-scheda":"d2000000-0000-4000-a000-000000000002"}';
    DO $$ DECLARE x record; payload jsonb; BEGIN SELECT * INTO x FROM qa_ids;
      payload:=jsonb_build_array(jsonb_build_object('stock_item_id',x.stock_id,'oda_item_id',x.poi_id,'quantity',@Q@,'expected_received',0,'serial_numbers','[]'::jsonb));
      PERFORM public.warehouse_receive_oda_autonoma(x.po_id,x.warehouse_id,payload,CURRENT_DATE,x.receive_key,NULL);
      PERFORM public.warehouse_receive_oda_autonoma(x.po_id,x.warehouse_id,payload,CURRENT_DATE,x.receive_key,NULL);
    END $$;
    RESET ROLE;
    CREATE TEMP TABLE qa_rec AS SELECT r.id FROM public.warehouse_oda_scan_receipts_v3 r JOIN qa_ids x ON r.request_id=x.receive_key;
    GRANT SELECT ON qa_rec TO authenticated;
    SET LOCAL ROLE authenticated;
    DO $$ DECLARE x record; rid uuid; BEGIN SELECT * INTO x FROM qa_ids; SELECT id INTO rid FROM qa_rec;
      IF rid IS NULL THEN RAISE EXCEPTION 'Ricezione non trovata'; END IF;
      PERFORM public.fattura_collega_ricezione_autonoma(x.invoice_id,'1',rid,@Q@,x.invoice_key,true);
      PERFORM public.fattura_collega_ricezione_autonoma(x.invoice_id,'1',rid,@Q@,x.invoice_key,true);
      PERFORM public.ricezione_autonoma_collega_ddt(x.ddt_id,x.ddt_riga_id,rid,@Q@,@Q@,@Q@,x.ddt_key);
      PERFORM public.ricezione_autonoma_collega_ddt(x.ddt_id,x.ddt_riga_id,rid,@Q@,@Q@,@Q@,x.ddt_key);
    END $$;
    RESET ROLE;
    DO $$ DECLARE x record; BEGIN SELECT * INTO x FROM qa_ids;
      IF (SELECT quantity FROM public.warehouse_stock WHERE id=x.stock_id) IS DISTINCT FROM @Q@::numeric
        OR (SELECT unit_cost FROM public.warehouse_stock WHERE id=x.stock_id) IS DISTINCT FROM 20::numeric
        OR (SELECT count(*) FROM public.warehouse_movements WHERE stock_item_id=x.stock_id)<>1
        OR (SELECT count(*) FROM public.fattura_ricezione_autonoma_quote WHERE fattura_id=x.invoice_id)<>1
        OR (SELECT count(*) FROM public.ricezione_autonoma_ddt_quote WHERE ddt_riga_id=x.ddt_riga_id)<>1
      THEN RAISE EXCEPTION 'Il flusso sintetico non conserva quantità, costo e unicità'; END IF;
    END $$;
    """.replace("@Q@",str(q)).replace("@IMP@",str(20*q)), "\\echo PROVA SINTETICA SUPERATA", "ROLLBACK TO SAVEPOINT qa_dati;", "COMMIT;" if clone else "ROLLBACK;", "\\echo INSTALLAZIONE CLONE COMPLETATA" if clone else "\\echo ROLLBACK COMPLETATO"]
    if ciclo:
        estensione = Path(__file__).with_name("ciclo_rapportino.sql").read_text(encoding="utf-8")
        chunks.insert(chunks.index("ROLLBACK TO SAVEPOINT qa_dati;"), estensione)
    args = [PSQL, "-X", "-q", "-v", "ON_ERROR_STOP=1", "-h", "127.0.0.1", "-p", "55439", "-U", utente, "-d", database]
    tabelle = ("purchase_orders", "purchase_order_items", "warehouse_stock", "warehouse_movements", "warehouse_oda_scan_receipts_v3", "ddt_ricezione", "ddt_consegne", "goods_receipts", "fatture_ricevute", "company_costs")
    if ciclo:
        tabelle += ("article_families", "campo_rapportini", "rendiconti_giornalieri", "appalto_rendiconto_righe")
    hashes = [f"(SELECT md5(coalesce(string_agg(md5(to_jsonb(t)::text),',' ORDER BY t.id::text),'')) FROM public.{nome} t)" for nome in tabelle]
    controllo = "SELECT jsonb_build_array(" + ",".join(hashes) + ",to_regprocedure('public.ricezione_ddt_legacy_guard(uuid,uuid)') IS NOT NULL,EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='warehouse_oda_scan_receipts_v3' AND column_name='unita_snapshot'))"
    def impronta():
        check = subprocess.run(args + ["-tA", "-c", controllo], text=True, capture_output=True, check=True)
        return check.stdout.strip()
    prima = impronta()
    result = subprocess.run(args, input="\n".join(chunks), text=True, capture_output=True, check=False)
    dopo = impronta()
    print(result.stdout, end="")
    if result.stderr:
        print(result.stderr, file=sys.stderr, end="")
    if result.returncode:
        print("Sequenza interrotta: la disconnessione annulla la transazione.", file=sys.stderr)
    if (json.loads(prima)[:10] if clone else json.loads(prima)) != (json.loads(dopo)[:10] if clone else json.loads(dopo)):
        print("ERRORE: impronte delle tabelle o indicatori schema differiscono dopo la prova.", file=sys.stderr)
        return 1
    if ciclo:
        print("Rollback verificato su 14 tabelle e indicatori schema.")
    else:
        print("Controllo: impronte delle dieci tabelle invariate." if clone else "Controllo dopo rollback: impronte delle dieci tabelle e indicatori schema invariati.")
    return result.returncode

if __name__ == "__main__":
    raise SystemExit(main())
