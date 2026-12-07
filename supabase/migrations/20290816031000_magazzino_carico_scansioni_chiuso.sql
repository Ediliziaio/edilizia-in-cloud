-- Magazzino: il carico da scansioni della strada vecchia (batch_carico_from_scans)
-- caricava merce col solo controllo dell'azienda (censimento del 07/12/2026).
-- La strada nuova (warehouse_register_carico_v2) chiede già can_edit_warehouse
-- e il deposito consentito; questa resta come ripiego del frontend.
--
-- Ora: permesso di scrittura sul magazzino di arrivo prima di tutto (42501),
-- e per ogni riga anche sul magazzino dell'articolo, se è un altro: la riga
-- non consentita finisce negli errori come quelle senza articolo, senza
-- scrivere niente.
--
-- Impatto misurato in produzione (365 giorni): 6 carichi, una persona, ultimo
-- il 18/06/2026; i 3 fatti senza permesso erano in un'altra azienda.
--
-- Stesso metodo di 20290816030000: implementazioni raw/rls dal risolutore,
-- impronta del corpo (produzione = ricostruzione da zero), innesti a punti
-- unici, proprietario/modo/diritti identici.
BEGIN;
SET LOCAL lock_timeout='3s';

DO $carico$
DECLARE
 impl record; body_hash text; def text; acl aclitem[]; owner oid; mode boolean; found_any boolean:=false;
 testata constant text := E'\n    RAISE EXCEPTION ''Warehouse non valido per la company'';\n  END IF;';
 guardia_testata constant text := E'\n  IF NOT coalesce(public.warehouse_can_write_v4(v_company_id, p_warehouse_id), false) THEN\n    RAISE EXCEPTION ''Non puoi caricare merce in questo magazzino.'' USING ERRCODE = ''42501'';\n  END IF;';
 riga constant text := E'\n\n      INSERT INTO public.warehouse_movements(';
 guardia_riga constant text := E'\n      IF NOT coalesce(public.warehouse_can_write_v4(v_company_id, coalesce((SELECT ws.warehouse_id FROM public.warehouse_stock ws WHERE ws.id = v_item_id), p_warehouse_id)), false) THEN\n        v_errors := v_errors || jsonb_build_object(\n          ''stock_item_id'', v_item_id, ''error'', ''warehouse_not_allowed''\n        );\n        CONTINUE;\n      END IF;';
BEGIN
 FOR impl IN SELECT funzione FROM private.fattura_rpc_implementazioni('public.batch_carico_from_scans(uuid,uuid,jsonb,uuid,text)'::regprocedure) LOOP
  found_any:=true;
  SELECT md5(prosrc), proacl, proowner, prosecdef INTO body_hash, acl, owner, mode FROM pg_proc WHERE oid=impl.funzione;
  IF body_hash <> 'dabfa3ca94b8a8b9d3b45cf0a2c2164b' THEN
   RAISE EXCEPTION 'Magazzino: corpo inatteso per % (%)', impl.funzione, body_hash USING ERRCODE='55000';
  END IF;
  def := pg_get_functiondef(impl.funzione);
  IF (length(def)-length(replace(def,testata,'')))/length(testata) <> 1
     OR (length(def)-length(replace(def,riga,'')))/length(riga) <> 1 THEN
   RAISE EXCEPTION 'Magazzino: punto di innesto non univoco in %', impl.funzione USING ERRCODE='55000';
  END IF;
  -- Testata: dopo il controllo del magazzino. Riga: dopo «articolo non trovato».
  EXECUTE replace(replace(def, testata, testata||guardia_testata), riga, guardia_riga||riga);
  IF (SELECT proacl FROM pg_proc WHERE oid=impl.funzione) IS DISTINCT FROM acl
     OR (SELECT proowner FROM pg_proc WHERE oid=impl.funzione) <> owner
     OR (SELECT prosecdef FROM pg_proc WHERE oid=impl.funzione) <> mode THEN
   RAISE EXCEPTION 'Magazzino: privilegi cambiati in %', impl.funzione USING ERRCODE='55000';
  END IF;
 END LOOP;
 IF NOT found_any THEN RAISE EXCEPTION 'Magazzino: nessuna implementazione per batch_carico_from_scans' USING ERRCODE='55000'; END IF;
END $carico$;

COMMIT;
