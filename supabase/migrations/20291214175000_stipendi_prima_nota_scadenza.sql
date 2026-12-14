-- Aggiorna la scadenza dentro la transazione esistente del movimento diviso.
-- Il trigger stipendio_cedolino_segue_scadenza aggiorna il cedolino solo a saldo.
DO $patch$
DECLARE
 sorgente text:=pg_get_functiondef('private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)'::regprocedure);
 vecchio text:=$old$IF v_ced IS NOT NULL THEN
        UPDATE public.hr_cedolini SET data_pagamento = v_data, stato = 'pagato', updated_at = now() WHERE id = v_ced;
      END IF;$old$;
 nuovo text:=$new$IF v_ced IS NOT NULL THEN
        UPDATE public.scadenze s
        SET paid_amount=coalesce(s.paid_amount,0)+v_imp,
            status=CASE WHEN coalesce(s.paid_amount,0)+v_imp=s.amount THEN 'pagata' ELSE 'parziale' END,
            paid_date=CASE WHEN coalesce(s.paid_amount,0)+v_imp=s.amount THEN v_data END,
            payment_method=v_metodo, updated_at=now()
        FROM public.hr_cedolini h
        WHERE h.id=v_ced AND h.company_id=p_company AND h.stato='emesso' AND h.employee_id=v_id
          AND s.id=h.scadenza_id AND s.company_id=p_company AND s.auto_source='stipendio_cedolino'
          AND s.amount=h.netto AND s.status IN ('da_pagare','parziale')
          AND v_imp>0 AND coalesce(s.paid_amount,0)+v_imp<=s.amount;
        IF NOT FOUND THEN RAISE EXCEPTION 'Stipendio già saldato, importo eccedente o scadenza non disponibile'; END IF;
      END IF;$new$;
BEGIN
 IF strpos(sorgente,nuovo)>0 THEN RETURN; END IF;
 IF cardinality(string_to_array(sorgente,vecchio))<>2 OR
    cardinality(string_to_array(sorgente,'gruppo_id, employee_id, cedolino_id)'))<>2 OR
    cardinality(string_to_array(sorgente,'v_gruppo, v_id, v_ced)'))<>2 THEN
    RAISE EXCEPTION 'Ramo stipendi della prima nota non riconosciuto';
 END IF;
 sorgente:=replace(sorgente,vecchio,nuovo);
 sorgente:=replace(sorgente,'gruppo_id, employee_id, cedolino_id)','gruppo_id, employee_id, cedolino_id, scadenza_id)');
 sorgente:=replace(sorgente,'v_gruppo, v_id, v_ced)','v_gruppo, v_id, v_ced, (SELECT h.scadenza_id FROM public.hr_cedolini h WHERE h.id=v_ced AND h.company_id=p_company))');
 EXECUTE sorgente;
END $patch$;

CREATE OR REPLACE FUNCTION private.stipendio_quota_rimossa() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
BEGIN
 UPDATE public.scadenze s SET
   paid_amount=s.paid_amount-old.amount,
   status=CASE WHEN s.paid_amount=old.amount THEN 'da_pagare' ELSE 'parziale' END,
   paid_date=null,updated_at=now()
 FROM public.hr_cedolini h
 WHERE s.id=old.scadenza_id AND s.company_id=old.company_id AND s.auto_source='stipendio_cedolino'
   AND h.id=old.cedolino_id AND h.company_id=s.company_id AND h.scadenza_id=s.id AND h.employee_id=old.employee_id
   AND s.status IN ('pagata','parziale') AND s.paid_amount>=old.amount AND old.amount>0;
 IF NOT FOUND THEN RAISE EXCEPTION 'Quota stipendio da riconciliare prima dello storno'; END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.stipendio_quota_rimossa() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS stipendio_quota_rimossa ON public.prima_nota_entries;
CREATE TRIGGER stipendio_quota_rimossa AFTER DELETE ON public.prima_nota_entries FOR EACH ROW
WHEN (OLD.cedolino_id IS NOT NULL AND OLD.scadenza_id IS NOT NULL AND OLD.gruppo_id IS NOT NULL
 AND OLD.direction='uscita' AND OLD.category='stipendi' AND OLD.reversal_of IS NULL)
EXECUTE FUNCTION private.stipendio_quota_rimossa();
