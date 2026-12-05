BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';
-- Nessun dato storico viene aggiornato. Il controllo finale non dipende dalle
-- righe visibili al clone invoker: vede il ledger completo soltanto nel trigger.
CREATE FUNCTION private.bank_imported_payment_budget_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $budget$
DECLARE f public.invoices; br public.bank_reconciliations; locale numeric; credito numeric;
 certificato numeric; precedente numeric:=0;
 pre_company uuid;pre_provider text;pre_deleted timestamptz;
BEGIN
 IF TG_OP='UPDATE' AND OLD.reference ~ '^recon:[a-f0-9-]{36}$'
   AND (NEW.reference IS DISTINCT FROM OLD.reference OR NEW.invoice_id IS DISTINCT FROM OLD.invoice_id
    OR NEW.company_id IS DISTINCT FROM OLD.company_id) THEN
  RAISE EXCEPTION 'Usa lo scollegamento bancario per cambiare la provenienza del pagamento.' USING ERRCODE='23514';
 END IF;
 IF coalesce(NEW.reference,'') !~ '^recon:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' THEN RETURN NEW;END IF;
 -- BEFORE triggers precede the INSERT RLS WITH CHECK. Do not acquire a
 -- resource lock on behalf of an actor who cannot collect this invoice.
 SELECT company_id,external_provider,deleted_at INTO pre_company,pre_provider,pre_deleted
  FROM public.invoices WHERE id=NEW.invoice_id AND company_id=NEW.company_id;
 IF NOT FOUND OR pre_deleted IS NOT NULL THEN
  RAISE EXCEPTION 'Fattura non disponibile per la riconciliazione.' USING ERRCODE='23514';END IF;
 -- Native invoices are outside this imported-budget guard, including locks.
 IF pre_provider IS NULL THEN RETURN NEW;END IF;
 IF auth.uid() IS NULL OR public.user_can_access_company(pre_company) IS NOT TRUE
  OR public.puo_incassare_fatture(pre_company) IS NOT TRUE OR public.utente_sola_lettura(pre_company)
  OR public.commercial_document_access(pre_company,'invoices',NEW.invoice_id,'view') IS NOT TRUE THEN
  RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501';END IF;
 -- Re-read under lock and repeat the same current authorization predicates.
 SELECT * INTO f FROM public.invoices WHERE id=NEW.invoice_id AND company_id=NEW.company_id FOR UPDATE;
 IF NOT FOUND OR f.deleted_at IS NOT NULL THEN
  RAISE EXCEPTION 'Fattura non disponibile per la riconciliazione.' USING ERRCODE='23514';END IF;
 IF f.external_provider IS NULL THEN RETURN NEW;END IF;
 IF auth.uid() IS NULL OR public.user_can_access_company(f.company_id) IS NOT TRUE
  OR public.puo_incassare_fatture(f.company_id) IS NOT TRUE OR public.utente_sola_lettura(f.company_id)
  OR public.commercial_document_access(f.company_id,'invoices',f.id,'view') IS NOT TRUE THEN
  RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501';END IF;
 SELECT * INTO br FROM public.bank_reconciliations WHERE id=substring(NEW.reference FROM 7)::uuid
  AND company_id=NEW.company_id AND invoice_id=NEW.invoice_id AND unmatched_at IS NULL;
 IF NOT FOUND OR br.matched_amount IS DISTINCT FROM NEW.amount OR NEW.amount IS NULL OR NEW.amount<=0
  OR NEW.amount::text IN('NaN','Infinity','-Infinity') OR NEW.amount<>round(NEW.amount,2)
  OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.reference=NEW.reference AND p.id IS DISTINCT FROM NEW.id)
 THEN RAISE EXCEPTION 'Pagamento e quota bancaria non coerenti.' USING ERRCODE='23514';END IF;
 IF f.total IS NULL OR f.total<=0 OR f.total::text IN('NaN','Infinity','-Infinity')
   OR coalesce(f.paid_amount,0)::text IN('NaN','Infinity','-Infinity')
   OR EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.invoice_id=f.id AND
      (p.company_id IS DISTINCT FROM f.company_id OR p.amount IS NULL OR p.amount::text IN('NaN','Infinity','-Infinity')))
 THEN RAISE EXCEPTION 'Storico degli incassi da verificare.' USING ERRCODE='23514';END IF;
 SELECT coalesce(sum(p.amount),0) INTO locale FROM public.invoice_payments p
  WHERE p.invoice_id=f.id AND p.company_id=f.company_id AND (TG_OP='INSERT' OR p.id IS DISTINCT FROM OLD.id);
 IF TG_OP='UPDATE' THEN precedente:=OLD.amount;END IF;
 SELECT coalesce(sum(abs(n.total)),0) INTO credito FROM public.invoices n WHERE n.company_id=f.company_id
  AND n.credited_invoice_id=f.id AND n.deleted_at IS NULL AND n.status NOT IN('draft','cancelled','canceled','void','deleted');
 IF credito::text IN('NaN','Infinity','-Infinity') THEN RAISE EXCEPTION 'Note di credito da verificare.' USING ERRCODE='23514';END IF;
 -- Una baseline del provider non viene sommata a incassi forse già rispecchiati.
 -- Le sole quote bancarie private con prova locale integra hanno origine certa.
 SELECT coalesce(sum(a.amount),0) INTO certificato FROM private.bank_imported_allocations a
  JOIN public.bank_reconciliations r ON r.id=a.reconciliation_id AND r.company_id=a.company_id
    AND r.invoice_id=a.invoice_id AND r.unmatched_at IS NULL AND r.matched_amount=a.amount
  WHERE a.company_id=f.company_id AND a.invoice_id=f.id AND a.reversed_at IS NULL
    AND EXISTS(SELECT 1 FROM public.invoice_payments p WHERE p.company_id=a.company_id AND p.invoice_id=a.invoice_id
      AND p.reference='recon:'||a.reconciliation_id::text AND p.amount=a.amount);
 IF f.external_provider IS DISTINCT FROM 'xml_import' AND coalesce(f.paid_amount,0)<>0
   AND abs(coalesce(f.paid_amount,0)-certificato)>0.004 THEN
  RAISE EXCEPTION 'Saldo esterno e incassi locali senza provenienza certa: verifica la riconciliazione prima di aggiungere un incasso.' USING ERRCODE='PT409';END IF;
 IF greatest(coalesce(f.paid_amount,0)-precedente,locale,0)+NEW.amount
   > greatest(0,round(f.total-credito,2))+0.004 THEN
  RAISE EXCEPTION 'Importo superiore al residuo: aggiorna la fattura.' USING ERRCODE='23514';END IF;
 RETURN NEW;
END $budget$;
REVOKE ALL ON FUNCTION private.bank_imported_payment_budget_guard() FROM PUBLIC,anon,authenticated,service_role;
CREATE TRIGGER a_bank_imported_payment_budget_guard BEFORE INSERT OR UPDATE OF amount,invoice_id,company_id,reference
 ON public.invoice_payments FOR EACH ROW EXECUTE FUNCTION private.bank_imported_payment_budget_guard();
NOTIFY pgrst,'reload schema';
COMMIT;
