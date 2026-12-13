-- L4b (07/12/2026): la ripartizione della fattura dice, voce per voce, se la merce entra in magazzino.
--
-- 1. `fattura_voci_merce(fattura)`: per ogni voce della fattura, di quale bolla è e che fine ha
--    fatto la merce — in_magazzino, in_cantiere, diviso, da_confermare (bolla non confermata),
--    senza_bolla, bolla_non_attribuita (più bolle e nessun legame riga per riga), non_merce.
--    La voce si lega alla bolla con `ddt_valorizzazioni.numero_linea_fattura` (riga per riga);
--    se la fattura ha una sola bolla collegata, le voci di merce sono sue. Conta solo la
--    consegna (`ddt_consegne`, tipo ingresso): FR4, per la merce comanda chi l'ha vista.
--    Legge chi legge la fattura (stessa regola di `fattura_ddt_riepilogo`).
-- 2. `fattura_crea_bolle(uuid)` scrive il numero di linea della fattura nelle valorizzazioni
--    delle bolle che crea, così le sue voci si ritrovano riga per riga. Le 3 già scritte
--    (Demo 2) si completano dalla nota della riga («Dalla fattura …, riga N»).
-- 3. `fattura_ddt_piano`: tutte le destinazioni «magazzino» di una bolla sono una sola. Una bolla
--    creata dalla fattura (destinazione «magazzino», senza magazzino scelto) e poi confermata nel
--    Magazzino Principale risultava «più destinazioni» e fermava la ripartizione automatica.
--    Per il costo il magazzino è uno (`quota_magazzino`): l'id del magazzino non serve.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION public.fattura_voci_merce(p_fattura uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  f public.fatture_ricevute%rowtype;
  bolle uuid[]; unica uuid; ris jsonb := '[]'; x record; dest record;
  n integer; tipo text; merce boolean; v_ddt uuid; v_riga uuid; v_numero text; stato text;
BEGIN
  SELECT * INTO f FROM public.fatture_ricevute WHERE id = p_fattura;
  IF NOT FOUND OR auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
     OR NOT coalesce((f.company_id = public.get_my_company_id() AND public.puo_vedere_documenti_fornitore())
       OR public.user_can_read_accountant_company(f.company_id) OR public.e_super_admin_dentro(f.company_id), false) THEN
    RAISE EXCEPTION 'Non puoi consultare questa fattura.' USING ERRCODE = '42501';
  END IF;

  SELECT array_agg(DISTINCT l.ddt_ricezione_id) INTO bolle FROM public.fattura_ddt l
   WHERE l.fattura_ricevuta_id = f.id AND l.company_id = f.company_id AND l.ddt_ricezione_id IS NOT NULL;
  IF coalesce(cardinality(bolle), 0) = 1 THEN unica := bolle[1]; END IF;

  FOR x IN SELECT t.e, t.o FROM jsonb_array_elements(CASE WHEN jsonb_typeof(f.righe) = 'array' THEN f.righe ELSE '[]'::jsonb END) WITH ORDINALITY t(e, o) LOOP
    n := coalesce(CASE WHEN (x.e->>'numero_linea') ~ '^\d{1,8}$' THEN (x.e->>'numero_linea')::integer END, x.o::integer);
    tipo := nullif(x.e->>'tipo_riga', '');
    -- senza tipo (righe salvate prima della classificazione) non si dice «non è merce»
    merce := tipo IS NULL OR tipo IN ('merce', 'merce_probabile');
    v_ddt := NULL; v_riga := NULL; v_numero := NULL;
    SELECT v.ddt_id, v.riga_id INTO v_ddt, v_riga FROM public.ddt_valorizzazioni v
     WHERE v.fattura_id = f.id AND v.company_id = f.company_id AND v.numero_linea_fattura = n
     ORDER BY v.created_at DESC LIMIT 1;
    IF v_ddt IS NULL AND unica IS NOT NULL AND merce THEN v_ddt := unica; END IF;

    IF v_ddt IS NULL THEN
      stato := CASE WHEN NOT merce THEN 'non_merce' WHEN bolle IS NULL THEN 'senza_bolla' ELSE 'bolla_non_attribuita' END;
    ELSE
      SELECT d.numero_ddt INTO v_numero FROM public.ddt_ricezione d WHERE d.id = v_ddt;
      SELECT count(*) FILTER (WHERE c.destinazione = 'magazzino') AS mag,
             count(*) FILTER (WHERE c.destinazione IS DISTINCT FROM 'magazzino') AS cant,
             count(*) AS tot
        INTO dest FROM public.ddt_consegne c
       WHERE c.company_id = f.company_id AND c.ddt_id = v_ddt AND c.tipo = 'ingresso'
         AND (v_riga IS NULL OR c.riga_id = v_riga);
      stato := CASE WHEN dest.tot = 0 THEN 'da_confermare' WHEN dest.cant = 0 THEN 'in_magazzino'
                    WHEN dest.mag = 0 THEN 'in_cantiere' ELSE 'diviso' END;
    END IF;
    ris := ris || jsonb_build_object('n', n, 'tipo', tipo, 'stato', stato, 'bolla_id', v_ddt, 'bolla_numero', v_numero,
                                     'riga_bolla', v_riga IS NOT NULL);
  END LOOP;
  RETURN jsonb_build_object('voci', ris, 'bolle', coalesce(cardinality(bolle), 0));
END $$;
REVOKE ALL ON FUNCTION public.fattura_voci_merce(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fattura_voci_merce(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.fattura_voci_merce(uuid) IS
  'Voce per voce: di quale bolla è e se la merce è entrata in magazzino, in cantiere o aspetta la conferma. La usa la ripartizione della fattura.';

-- 2. Il numero di linea nelle valorizzazioni delle bolle create dalla fattura.
--    Il vincolo lo voleva solo sulle automatiche; una conferma a mano che sa la linea la scrive
--    (il piano dei prezzi la usa solo per dire «questa linea è già di un'altra riga»).
ALTER TABLE public.ddt_valorizzazioni DROP CONSTRAINT IF EXISTS ddt_valorizzazioni_origine_check;
ALTER TABLE public.ddt_valorizzazioni ADD CONSTRAINT ddt_valorizzazioni_origine_check CHECK (
  (origine = 'manuale' AND created_by IS NOT NULL AND (numero_linea_fattura IS NULL OR numero_linea_fattura > 0))
  OR (origine = 'automatico' AND created_by IS NULL AND numero_linea_fattura IS NOT NULL AND numero_linea_fattura > 0));

DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('public.fattura_crea_bolle(uuid)'::regprocedure);
  IF position('numero_linea_fattura' IN d) = 0 THEN
    d := replace(d, $a$jsonb_build_object('riga_id', ins.id, 'quantita', ins.quantita,$a$,
                    $a$jsonb_build_object('riga_id', ins.id, 'n', (righe_rif->(ins.posizione::integer - 1)->>'n')::integer, 'quantita', ins.quantita,$a$);
    d := replace(d, $a$fattura_id, quantita, prezzo_unitario, created_by, origine)$a$,
                    $a$fattura_id, quantita, prezzo_unitario, created_by, origine, numero_linea_fattura)$a$);
    d := replace(d, $a$auth.uid(), 'manuale'
        from jsonb_array_elements(da_valorizzare) e;$a$,
                    $a$auth.uid(), 'manuale', (e->>'n')::integer
        from jsonb_array_elements(da_valorizzare) e;$a$);
    IF position('(e->>''n'')::integer' IN d) = 0 OR position('''n'', (righe_rif' IN d) = 0 THEN
      RAISE EXCEPTION 'fattura_crea_bolle: testo da sostituire non trovato';
    END IF;
    EXECUTE d;
  END IF;
END $$;

UPDATE public.ddt_valorizzazioni v SET numero_linea_fattura = (substring(r.note FROM ', riga (\d{1,8})$'))::integer
  FROM public.ddt_righe r JOIN public.ddt_ricezione d ON d.id = r.ddt_ricezione_id
 WHERE v.riga_id = r.id AND v.numero_linea_fattura IS NULL AND d.source = 'fattura'
   AND r.note ~ ', riga \d{1,8}$';

-- 3. Le destinazioni «magazzino» di una bolla sono una sola.
DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('private.fattura_ddt_piano(uuid)'::regprocedure);
  IF position('magazzino unico' IN d) = 0 THEN
    d := replace(d, $a$union select l.documento_id,'magazzino',coalesce(l.warehouse_id::text,'magazzino') from legami l$a$,
                    $a$union select l.documento_id,'magazzino','magazzino' /* magazzino unico */ from legami l$a$);
    d := replace(d, $a$union select l.documento_id,'magazzino',p.delivery_warehouse_id::text from ordini_bolle l$a$,
                    $a$union select l.documento_id,'magazzino','magazzino' from ordini_bolle l$a$);
    d := replace(d, $a$union select l.documento_id,'magazzino',coalesce(q.warehouse_id::text,'magazzino') from legami l join public.ddt_consegne q$a$,
                    $a$union select l.documento_id,'magazzino','magazzino' from legami l join public.ddt_consegne q$a$);
    d := replace(d, $a$union select l.documento_id,'magazzino',q.warehouse_id::text from legami l join public.goods_receipts q$a$,
                    $a$union select l.documento_id,'magazzino','magazzino' from legami l join public.goods_receipts q$a$);
    IF position('warehouse_id::text' IN d) > 0 OR position('delivery_warehouse_id::text' IN d) > 0 THEN
      RAISE EXCEPTION 'fattura_ddt_piano: destinazioni magazzino non tutte sostituite';
    END IF;
    EXECUTE d;
  END IF;
END $$;
