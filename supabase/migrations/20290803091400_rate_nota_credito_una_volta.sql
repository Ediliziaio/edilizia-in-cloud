-- La quota non esigibile delle rate ripartite include già le note di credito.
-- La sottrazione separata resta necessaria per i collegamenti storici senza quota.
DO $migration$
DECLARE
  original text;
  revised text;
  target text := 'case when d.id is null then 0 else public.documento_stornato_totale(d.id) end';
  replacement text := 'case when d.id is null or exists(select 1 from private.quote_fattura_rate(d.id) q where q.rata_id=r.installment_id and q.order_id=r.order_id and round(q.quota_lorda,2)=round(r.importo,2)) and not exists(select 1 from public.order_installments qi left join r eff on eff.installment_id=qi.id and eff.order_id=qi.order_id where qi.order_id=r.order_id and qi.documento_quota_lorda is not null and (eff.importo is null or round(qi.documento_quota_lorda,2) is distinct from round(qi.amount,2) or round(qi.documento_quota_lorda,2) is distinct from round(eff.importo,2))) then 0 else public.documento_stornato_totale(d.id) end';
BEGIN
  original := pg_get_functiondef('public.rate_da_incassare(uuid)'::regprocedure);
  IF position(replacement in original) > 0 AND position(target in original) = 0 THEN
    RETURN;
  END IF;
  IF (length(original) - length(replace(original, target, ''))) / length(target) <> 1 THEN
    RAISE EXCEPTION 'rate_da_incassare non corrisponde alla versione attesa';
  END IF;
  revised := replace(original, target, replacement);
  EXECUTE revised;
END $migration$;

-- Le assegnazioni parziali storiche richiedono una riconciliazione esplicita.
-- Non consentirne di nuove attraverso aggiornamenti diretti della rata.
DO $migration$
DECLARE
 original text;
 revised text;
 target text := 'IF NEW.documento_quota_lorda IS NULL THEN RETURN NEW; END IF;';
 replacement text := 'IF NEW.documento_quota_lorda IS NULL THEN RETURN NEW; END IF;
 IF round(NEW.documento_quota_lorda,2) IS DISTINCT FROM round(NEW.amount,2) THEN
  RAISE EXCEPTION ''La quota della fattura deve coprire interamente la rata: verifica le assegnazioni parziali.'' USING ERRCODE=''23514''; END IF;
 IF TG_OP<>''INSERT'' AND NOT EXISTS(select 1 from public.orders o cross join lateral public.rate_importi(o.company_id) ri where o.id=NEW.order_id and ri.order_id=o.id and ri.installment_id=NEW.id and round(ri.importo,2)=round(NEW.documento_quota_lorda,2)) THEN
  RAISE EXCEPTION ''La rata non coincide con il piano effettivo: verifica e salva il piano prima del collegamento.'' USING ERRCODE=''23514''; END IF;';
BEGIN
 original:=pg_get_functiondef('private.controlla_quota_fattura()'::regprocedure);
 IF position(replacement in original)>0 THEN RETURN; END IF;
 IF (length(original)-length(replace(original,target,'')))/length(target)<>1 THEN
  RAISE EXCEPTION 'Controllo quote rate non corrisponde alla versione attesa';
 END IF;
 revised:=replace(original,target,replacement);
 EXECUTE revised;
END $migration$;

CREATE OR REPLACE FUNCTION private.sincronizza_quote_fattura(p_documento uuid)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 WITH eff AS MATERIALIZED (
  SELECT ri.* FROM public.documenti_fiscali d
  CROSS JOIN LATERAL public.rate_importi(d.company_id) ri WHERE d.id=p_documento
 )
 UPDATE public.order_installments i SET
 is_paid=(q.residuo=0 AND q.quota_esigibile>0),
 paid_date=CASE WHEN q.residuo=0 AND q.quota_esigibile>0 THEN q.incassata_il END
 FROM private.quote_fattura_rate(p_documento) q
 -- Per i collegamenti storici con importi diversi non siamo in grado di ricostruire
 -- l'origine della spunta o della data: non alterare quei dati.
 WHERE i.id=q.rata_id AND round(q.quota_lorda,2)=round(i.amount,2)
 AND EXISTS(select 1 from eff ri where ri.order_id=i.order_id and ri.installment_id=i.id and round(q.quota_lorda,2)=round(ri.importo,2))
 AND (i.is_paid IS DISTINCT FROM (q.residuo=0 AND q.quota_esigibile>0)
 OR i.paid_date IS DISTINCT FROM (CASE WHEN q.residuo=0 AND q.quota_esigibile>0 THEN q.incassata_il END));
END $$;
REVOKE ALL ON FUNCTION private.sincronizza_quote_fattura(uuid) FROM PUBLIC,anon,authenticated;

-- Prima dell'INSERT la rata non è ancora visibile a rate_importi. La verifica
-- differita usa la riga definitiva, nello stesso commit, e annulla l'intera
-- transazione se il saldo ricalcolato non coincide.
CREATE OR REPLACE FUNCTION private.controlla_quota_rata_inserita()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i public.order_installments%rowtype;
BEGIN
 SELECT * INTO i FROM public.order_installments WHERE id=NEW.id;
 IF NOT FOUND OR i.documento_quota_lorda IS NULL THEN RETURN NULL; END IF;
 IF round(i.documento_quota_lorda,2) IS DISTINCT FROM round(i.amount,2)
   OR NOT EXISTS(select 1 from public.orders o cross join lateral public.rate_importi(o.company_id) ri
     where o.id=i.order_id and ri.order_id=o.id and ri.installment_id=i.id
       and round(ri.importo,2)=round(i.documento_quota_lorda,2)) THEN
  RAISE EXCEPTION 'La rata inserita non coincide con il piano effettivo.' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION private.controlla_quota_rata_inserita() FROM PUBLIC,anon,authenticated;
DROP TRIGGER IF EXISTS controlla_quota_rata_inserita ON public.order_installments;
CREATE CONSTRAINT TRIGGER controlla_quota_rata_inserita AFTER INSERT ON public.order_installments
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.controlla_quota_rata_inserita();

-- Gli identificativi sintetici di rate_importi non devono attribuire la quota
-- di una rata di un'altra commessa, anche in caso di collisione UUID.
DO $migration$
DECLARE
 original text;
 revised text;
 target text := 'where q.rata_id=r.installment_id),d.importo_pagato,0)';
 replacement text := 'where q.rata_id=r.installment_id and q.order_id=r.order_id),d.importo_pagato,0)';
BEGIN
 original:=pg_get_functiondef('public.rate_da_incassare(uuid)'::regprocedure);
 IF position(replacement in original)>0 AND position(target in original)=0 THEN RETURN; END IF;
 IF (length(original)-length(replace(original,target,'')))/length(target)<>1 THEN
  RAISE EXCEPTION 'Sorgente quote rate non corrisponde alla versione attesa';
 END IF;
 revised:=replace(original,target,replacement);
 EXECUTE revised;
END $migration$;
