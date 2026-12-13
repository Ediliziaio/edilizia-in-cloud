-- Ufficio acquisti: otto azioni su richieste d'offerta e ordini al fornitore.
--
-- Fonti native: quelle di oggi (Ufficio acquisti, Commesse, Costi, a seconda
-- della tabella), che restano il tetto. Qui un «consenti» non aggiunge niente,
-- un «nega» toglie; «consultare» negata toglie tutto.
--   supplier_rfqs, _items, _suppliers, _quotes   scrittura          → .2 richiedere offerte
--   supplier_rfq_quotes                          lettura            → .3 confrontare offerte
--   supplier_rfqs aggiudicazione (fornitore scelto, motivazione,
--     stato «aggiudicata»)                                           → .4 scegliere fornitore
--   supplier_rfqs.purchase_order_id (ordine nato dalla richiesta)   → .5
--   purchase_orders insert, o righe e testata di un ordine in bozza → .5 creare ordine
--   ordine uscito dalla bozza: testata, righe, annullo, cancellazione → .6 modificare ordine
--   stato «inviato» o «confermato», invio, conferma, sollecito      → .7 confermare ordine
--   stato «ricevuto», data di consegna, quantità ricevute           → .8 registrare ricezione
--   tutte le sei tabelle                         lettura            → .1 consultare
-- Ciò che avviene dentro il trigger di un'altra tabella (ricezione da DDT,
-- totali ricalcolati) segue chi l'ha mosso, come negli altri domini.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE FUNCTION private.authorization_acquisti_read_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_read_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_acquisti_read_eligible(uuid,uuid,text)'::regprocedure
 WHERE action_id LIKE 'can_manage_purchasing.%';
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions WHERE action_id LIKE 'can_manage_purchasing.%' AND grant_check IS NOT NULL)<>8 THEN
  RAISE EXCEPTION 'Ufficio acquisti: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

-- Le regole esplicite dell'utente nell'azienda, solo se non è amministratore
-- e ne ha almeno una sulle otto azioni.
CREATE FUNCTION private.authorization_acquisti_policy(_actor uuid,_company uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT s.action_permissions->'actions' FROM public.staff_permissions s
 WHERE s.user_id=_actor AND s.company_id=_company AND _actor IS NOT NULL
 AND NOT private.authorization_target_is_administrator(s.company_id,_actor)
 AND EXISTS(SELECT 1 FROM generate_series(1,8)g
  WHERE coalesce(s.action_permissions->'actions'->('can_manage_purchasing.'||g)->>'decision','inherit')<>'inherit');
$fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_policy(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se l'azione è negata (lei o la consultazione).
CREATE FUNCTION private.authorization_acquisti_denied(_policy jsonb,_action int)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$
 SELECT coalesce(_policy->'can_manage_purchasing.1'->>'decision','')='deny'
  OR coalesce(_policy->('can_manage_purchasing.'||_action)->>'decision','')='deny';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_denied(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION private.authorization_acquisti_assert(_company uuid,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF private.authorization_acquisti_denied(private.authorization_acquisti_policy(private.authorization_request_actor(),_company),_action) THEN
  RAISE EXCEPTION 'Questa operazione dell''ufficio acquisti non ti è consentita.' USING ERRCODE='42501';END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_assert(uuid,int) FROM PUBLIC,anon,authenticated,service_role;

-- Vero se una delle colonne è cambiata.
CREATE FUNCTION private.authorization_acquisti_cambiate(_new jsonb,_old jsonb,_cols text[])
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=''
AS $fn$ SELECT EXISTS(SELECT 1 FROM unnest(_cols)c WHERE _new->c IS DISTINCT FROM _old->c); $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_cambiate(jsonb,jsonb,text[]) FROM PUBLIC,anon,authenticated,service_role;

-- Un'azione su una riga, ripetuta sull'azienda di prima se la riga cambia azienda.
CREATE FUNCTION private.authorization_acquisti_assert_riga(_new jsonb,_old jsonb,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_acquisti_assert(coalesce(_new->>'company_id',_old->>'company_id')::uuid,_action);
 IF _new IS NOT NULL AND _old IS NOT NULL AND _new->>'company_id' IS DISTINCT FROM _old->>'company_id' THEN
  PERFORM private.authorization_acquisti_assert((_old->>'company_id')::uuid,_action);END IF;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_assert_riga(jsonb,jsonb,int) FROM PUBLIC,anon,authenticated,service_role;

-- Richiesta d'offerta: aggiudicazione .4, ordine collegato .5, il resto .2.
CREATE FUNCTION private.authorization_acquisti_rfq_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE n jsonb;o jsonb;
 scelta constant text[]:=ARRAY['supplier_id_aggiudicato','aggiudicata_at','motivazione_scelta'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP<>'UPDATE' THEN PERFORM private.authorization_acquisti_assert_riga(
   CASE WHEN TG_OP='INSERT' THEN to_jsonb(NEW) END,CASE WHEN TG_OP='DELETE' THEN to_jsonb(OLD) END,2);
  RETURN coalesce(NEW,OLD);END IF;
 n:=to_jsonb(NEW);o:=to_jsonb(OLD);
 IF private.authorization_acquisti_cambiate(n,o,scelta)
  OR (NEW.status IS DISTINCT FROM OLD.status AND 'aggiudicata' IN (NEW.status,OLD.status)) THEN
  PERFORM private.authorization_acquisti_assert_riga(n,o,4);END IF;
 IF NEW.purchase_order_id IS DISTINCT FROM OLD.purchase_order_id THEN PERFORM private.authorization_acquisti_assert_riga(n,o,5);END IF;
 IF (n-scelta-'purchase_order_id'-'updated_at'-'status')<>(o-scelta-'purchase_order_id'-'updated_at'-'status')
  OR (NEW.status IS DISTINCT FROM OLD.status AND 'aggiudicata' NOT IN (NEW.status,OLD.status)) THEN
  PERFORM private.authorization_acquisti_assert_riga(n,o,2);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_rfq_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Righe, fornitori interpellati e offerte della richiesta: .2.
CREATE FUNCTION private.authorization_acquisti_rfq_figlie_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 PERFORM private.authorization_acquisti_assert_riga(CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END,CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,2);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_rfq_figlie_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Ordine al fornitore.
CREATE FUNCTION private.authorization_acquisti_ordine_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE n jsonb;o jsonb;
 conferma constant text[]:=ARRAY['sent_at','confirmed_at','conferma_sollecitata_il'];
 ricezione constant text[]:=ARRAY['actual_delivery_date'];
 seguono constant text[]:=ARRAY['updated_at','status','last_verification_id','subtotal','vat_total','total'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN PERFORM private.authorization_acquisti_assert_riga(to_jsonb(NEW),NULL,5);RETURN NEW;END IF;
 IF TG_OP='DELETE' THEN PERFORM private.authorization_acquisti_assert_riga(NULL,to_jsonb(OLD),6);RETURN OLD;END IF;
 n:=to_jsonb(NEW);o:=to_jsonb(OLD);
 IF NEW.status IS DISTINCT FROM OLD.status THEN
  PERFORM private.authorization_acquisti_assert_riga(n,o,CASE
   WHEN NEW.status IN ('inviato','confermato') THEN 7
   WHEN NEW.status='ricevuto' THEN 8
   ELSE 6 END);
 END IF;
 IF private.authorization_acquisti_cambiate(n,o,conferma) THEN PERFORM private.authorization_acquisti_assert_riga(n,o,7);END IF;
 IF private.authorization_acquisti_cambiate(n,o,ricezione) THEN PERFORM private.authorization_acquisti_assert_riga(n,o,8);END IF;
 IF (n-seguono-conferma-ricezione)<>(o-seguono-conferma-ricezione) THEN
  PERFORM private.authorization_acquisti_assert_riga(n,o,CASE WHEN OLD.status='bozza' THEN 5 ELSE 6 END);END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_ordine_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Righe dell'ordine: in bozza .5, dopo .6; le sole quantità ricevute .8.
CREATE FUNCTION private.authorization_acquisti_ordine_righe_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE n jsonb;o jsonb;bozza boolean;
 ricezione constant text[]:=ARRAY['quantity_received','received_date','updated_at'];
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 n:=CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END;o:=CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END;
 IF TG_OP='UPDATE' AND (n-ricezione)=(o-ricezione) THEN
  PERFORM private.authorization_acquisti_assert_riga(n,o,8);RETURN NEW;END IF;
 -- Un ordine che non si vede ancora (creato nello stesso comando) è in composizione.
 -- Se la riga passa da un ordine all'altro, entrambi devono essere in bozza.
 SELECT bool_and(p.status='bozza') INTO bozza FROM public.purchase_orders p
  WHERE p.id IN ((n->>'purchase_order_id')::uuid,(o->>'purchase_order_id')::uuid);
 PERFORM private.authorization_acquisti_assert_riga(n,o,CASE WHEN coalesce(bozza,true) THEN 5 ELSE 6 END);
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_acquisti_ordine_righe_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Per le regole di lettura: vero salvo l'azione (o la consultazione) negata.
CREATE FUNCTION public.authorization_acquisti_read_allowed(_company uuid,_action int)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT NOT private.authorization_acquisti_denied(private.authorization_acquisti_policy(private.authorization_request_actor(),_company),_action); $fn$;
REVOKE ALL ON FUNCTION public.authorization_acquisti_read_allowed(uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_acquisti_read_allowed(uuid,int) TO authenticated,service_role;

-- Chi ha almeno una regola esplicita sugli acquisti, in qualche azienda: senza,
-- le regole di lettura non chiamano niente riga per riga.
CREATE FUNCTION public.authorization_acquisti_has_rules()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 SELECT EXISTS(SELECT 1 FROM public.staff_permissions s WHERE s.user_id=private.authorization_request_actor()
  AND private.authorization_acquisti_policy(s.user_id,s.company_id) IS NOT NULL);
$fn$;
REVOKE ALL ON FUNCTION public.authorization_acquisti_has_rules() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.authorization_acquisti_has_rules() TO authenticated,service_role;

DO $tabelle$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('supplier_rfqs','private.authorization_acquisti_rfq_guard()',1),
  ('supplier_rfq_items','private.authorization_acquisti_rfq_figlie_guard()',1),
  ('supplier_rfq_suppliers','private.authorization_acquisti_rfq_figlie_guard()',1),
  ('supplier_rfq_quotes','private.authorization_acquisti_rfq_figlie_guard()',3),
  ('purchase_orders','private.authorization_acquisti_ordine_guard()',1),
  ('purchase_order_items','private.authorization_acquisti_ordine_righe_guard()',1))v(t,f,lettura) LOOP
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_acquisti ON public.%I',r.t);
  EXECUTE format('CREATE TRIGGER zz_authorization_acquisti BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION %s',r.t,r.f);
  EXECUTE format('DROP POLICY IF EXISTS authorization_acquisti_read ON public.%I',r.t);
  EXECUTE format('CREATE POLICY authorization_acquisti_read ON public.%I AS RESTRICTIVE FOR SELECT TO authenticated
   USING(NOT (SELECT public.authorization_acquisti_has_rules()) OR public.authorization_acquisti_read_allowed(company_id,%s))',r.t,r.lettura);
 END LOOP;
END $tabelle$;
COMMIT;
