-- Scadenzario (.1-.4), tesoreria (.1-.4), riconciliazione bancaria (.1-.3): 11 azioni.
--
-- Come 20290914350000: conferibili (ambito azienda, non delegabili) e il «nega» applicato nel
-- database con trigger BEFORE zz_authorization_* separati. Regole di riga, permessi nativi,
-- ACL e dispatcher restano come sono. Il trigger guarda CHI AGISCE
-- (authorization_request_actor): la sincronizzazione bancaria e i job senza utente passano,
-- l'amministratore pure.
--
-- Cascata dalla .1 dove la .1 è la consultazione: scadenzario e tesoreria. Nella
-- riconciliazione la .1 è «Associare», un'azione come le altre.
--
-- Cosa ferma ciascuna azione:
--  * scadenzario.2 — inserire una scadenza MANUALE (non generata, senza fattura, costo o voce
--    di commessa). Le scadenze che nascono dai documenti no: si governano dal documento.
--  * scadenzario.3 — modificare, annullare o cancellare una scadenza manuale. I campi del
--    pagamento (paid_amount, paid_date, status pagata/parziale/da_pagare, prima_nota_entry_id,
--    alert_sent_at) no: li scrive il percorso dei pagamenti, che ha i suoi permessi.
--  * scadenzario.4, tesoreria.1, tesoreria.2 — consultazioni: solo nell'interfaccia.
--  * tesoreria.3 — registrare, modificare o cancellare un movimento (bank_transactions:
--    inserimento, cancellazione, colonne del movimento).
--  * tesoreria.4 — collegare il movimento alla voce di cassa: categoria, voce, ripartizione,
--    chiusura senza documento; e le regole di categorizzazione.
--  * riconciliazione.1 — associare: un collegamento che compare sul movimento, una riga nuova
--    di bank_reconciliations.
--  * riconciliazione.2 — scollegare: un collegamento che sparisce, una riconciliazione
--    annullata (unmatched_at) o cancellata.
--  * riconciliazione.3 — confermare: una proposta (suggestion) che diventa riconciliata, la
--    proposta controllata o rifiutata.
-- Le operazioni di pagamento che collegano un movimento (can_manage_payments.5) passano anche
-- da qui: se una delle due azioni è negata, si fermano. È voluto: il «nega» vince.
-- Non coperti di proposito: bank_accounts (i conti, non i movimenti), reconciliation_suggestions
-- e metadata (li scrive il motore delle proposte).
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.authorization_finanza_eligible(_company uuid,_actor uuid,_scope text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$ SELECT _scope='company' AND private.authorization_sedi_grant_eligible(_company,_actor,'company'); $fn$;
REVOKE ALL ON FUNCTION private.authorization_finanza_eligible(uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;

UPDATE private.authorization_actions SET scope_options=ARRAY['company'],delegable=false,delegation_check=NULL,
 grant_check='private.authorization_finanza_eligible(uuid,uuid,text)'::regprocedure
 WHERE split_part(action_id,'.',1) IN('can_view_scadenzario','can_view_tesoreria','can_reconcile_bank_transactions');
DO $verifica$
BEGIN
 IF (SELECT count(*) FROM private.authorization_actions
  WHERE grant_check='private.authorization_finanza_eligible(uuid,uuid,text)'::regprocedure)<>11 THEN
  RAISE EXCEPTION 'Scadenzario e tesoreria: azioni del catalogo mancanti' USING ERRCODE='55000';END IF;
END $verifica$;

CREATE OR REPLACE FUNCTION private.authorization_finanza_assert(_company uuid,_domain text,_action int)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
BEGIN
 PERFORM private.authorization_azione_assert(_company,_domain,_action,_domain<>'can_reconcile_bank_transactions',
  'Questa operazione '||CASE _domain WHEN 'can_view_scadenzario' THEN 'sulle scadenze'
   WHEN 'can_view_tesoreria' THEN 'sui movimenti di tesoreria' ELSE 'sulla riconciliazione bancaria' END||' non ti è consentita.');
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_finanza_assert(uuid,text,int) FROM PUBLIC,anon,authenticated,service_role;

-- Scadenze manuali.
CREATE OR REPLACE FUNCTION private.authorization_scadenze_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 D constant text:='can_view_scadenzario';
 riga jsonb:=to_jsonb(coalesce(NEW,OLD));
 prima jsonb:=CASE WHEN TG_OP='UPDATE' THEN to_jsonb(OLD) END;
 io uuid;cambiate text[];azione int;
 manuale boolean;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 -- Manuale è la scadenza che non viene da un documento: com'è adesso o com'era.
 manuale:=NOT coalesce((riga->>'is_auto_generated')::boolean,false) AND riga->>'invoice_id' IS NULL
  AND riga->>'cost_id' IS NULL AND riga->>'order_item_id' IS NULL;
 IF prima IS NOT NULL THEN
  manuale:=manuale OR (NOT coalesce((prima->>'is_auto_generated')::boolean,false) AND prima->>'invoice_id' IS NULL
   AND prima->>'cost_id' IS NULL AND prima->>'order_item_id' IS NULL);
 END IF;
 IF NOT manuale THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_OP='INSERT' THEN azione:=2;
 ELSIF TG_OP='DELETE' THEN azione:=3;
 ELSE
  cambiate:=private.authorization_colonne_cambiate(to_jsonb(NEW),to_jsonb(OLD));
  IF cambiate && ARRAY['description','amount','due_date','payment_method','notes','tipo','direction','is_recurring',
    'recurrence_rule','alert_days_before','order_id','supplier_id','contact_id','is_previsionale','company_id',
    'is_auto_generated','invoice_id','cost_id','order_item_id']
   OR ('status'=ANY(cambiate) AND 'annullata' IN(NEW.status,OLD.status)) THEN azione:=3;
  ELSE RETURN NEW;END IF;
 END IF;
 PERFORM private.authorization_finanza_assert((riga->>'company_id')::uuid,D,azione);
 IF prima IS NOT NULL AND (prima->>'company_id')::uuid IS DISTINCT FROM (riga->>'company_id')::uuid THEN
  PERFORM private.authorization_finanza_assert((prima->>'company_id')::uuid,D,azione);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_scadenze_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Movimenti bancari: registrazione, voce di cassa, riconciliazione.
CREATE OR REPLACE FUNCTION private.authorization_movimenti_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
 T constant text:='can_view_tesoreria';R constant text:='can_reconcile_bank_transactions';
 LINK constant text[]:=ARRAY['linked_invoice_id','linked_cost_id','linked_scadenza_id','linked_installment_id','reconciled_invoice_id'];
 io uuid;cambiate text[];azienda uuid;c text;
 richieste text[]:='{}';  -- 'dominio.azione'
 nuovo jsonb;vecchio jsonb;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 azienda:=(to_jsonb(coalesce(NEW,OLD))->>'company_id')::uuid;
 IF TG_OP IN('INSERT','DELETE') THEN richieste:=ARRAY[T||'.3'];
 ELSE
  nuovo:=to_jsonb(NEW);vecchio:=to_jsonb(OLD);
  cambiate:=private.authorization_colonne_cambiate(nuovo,vecchio);
  IF cambiate && ARRAY['company_id','account_id','booking_date','value_date','amount','amount_eur','currency','description',
    'creditor_name','debtor_name','creditor_iban','debtor_iban','merchant_name','counterparty_name','counterparty_iban',
    'reference','transaction_type','note','external_transaction_id','source'] THEN richieste:=richieste||(T||'.3');END IF;
  IF cambiate && ARRAY['category','category_icon','cassa_voce_id','cassa_voce_origine','cassa_voce_il','cassa_voce_da',
    'cassa_ripartizione','chiuso_senza_documento','chiuso_senza_documento_da','chiuso_senza_documento_il'] THEN
   richieste:=richieste||(T||'.4');END IF;
  FOREACH c IN ARRAY LINK LOOP
   IF c=ANY(cambiate) THEN
    IF nuovo->>c IS NOT NULL THEN richieste:=richieste||(R||'.1');END IF;
    IF vecchio->>c IS NOT NULL THEN richieste:=richieste||(R||'.2');END IF;
   END IF;
  END LOOP;
  IF 'reconciliation_status'=ANY(cambiate) THEN
   IF OLD.reconciliation_status='reconciled' THEN richieste:=richieste||(R||'.2');
   ELSIF NEW.reconciliation_status='reconciled' THEN
    richieste:=richieste||(R||CASE WHEN OLD.reconciliation_status='suggestion' THEN '.3' ELSE '.1' END);END IF;
  END IF;
  IF cambiate && ARRAY['proposta_controllata_at','proposta_rifiutata_at','proposta_rifiutata_da'] THEN
   richieste:=richieste||(R||'.3');END IF;
 END IF;
 FOREACH c IN ARRAY richieste LOOP
  PERFORM private.authorization_finanza_assert(azienda,split_part(c,'.',1),split_part(c,'.',2)::int);
  IF TG_OP='UPDATE' AND OLD.company_id IS DISTINCT FROM azienda THEN
   PERFORM private.authorization_finanza_assert(OLD.company_id,split_part(c,'.',1),split_part(c,'.',2)::int);END IF;
 END LOOP;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_movimenti_guard() FROM PUBLIC,anon,authenticated,service_role;

-- Riconciliazioni e regole di categorizzazione.
CREATE OR REPLACE FUNCTION private.authorization_riconciliazioni_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE io uuid;dominio text;azione int;
BEGIN
 IF pg_trigger_depth()>1 THEN RETURN coalesce(NEW,OLD);END IF;
 io:=private.authorization_request_actor();
 IF io IS NULL THEN RETURN coalesce(NEW,OLD);END IF;
 IF TG_TABLE_NAME='bank_categorization_rules' THEN dominio:='can_view_tesoreria';azione:=4;
 ELSE dominio:='can_reconcile_bank_transactions';
  IF TG_OP='INSERT' THEN azione:=1;
  ELSIF TG_OP='DELETE' THEN azione:=2;
  ELSIF NEW.unmatched_at IS DISTINCT FROM OLD.unmatched_at THEN azione:=CASE WHEN NEW.unmatched_at IS NULL THEN 1 ELSE 2 END;
  ELSIF NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.transaction_id IS DISTINCT FROM OLD.transaction_id THEN azione:=1;
  ELSE RETURN NEW;END IF;
 END IF;
 PERFORM private.authorization_finanza_assert((to_jsonb(coalesce(NEW,OLD))->>'company_id')::uuid,dominio,azione);
 IF TG_OP='UPDATE' AND OLD.company_id IS DISTINCT FROM NEW.company_id THEN
  PERFORM private.authorization_finanza_assert(OLD.company_id,dominio,azione);END IF;
 RETURN coalesce(NEW,OLD);
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_riconciliazioni_guard() FROM PUBLIC,anon,authenticated,service_role;

DO $trg$
DECLARE r record;
BEGIN
 FOR r IN SELECT * FROM(VALUES('scadenze','authorization_scadenze_guard'),('bank_transactions','authorization_movimenti_guard'),
  ('bank_reconciliations','authorization_riconciliazioni_guard'),('bank_categorization_rules','authorization_riconciliazioni_guard'))v(tabella,funzione) LOOP
  IF to_regclass('public.'||r.tabella) IS NULL THEN RAISE EXCEPTION 'Tabella della finanza assente: %',r.tabella;END IF;
  EXECUTE format('DROP TRIGGER IF EXISTS zz_authorization_finanza ON public.%I',r.tabella);
  EXECUTE format('CREATE TRIGGER zz_authorization_finanza BEFORE INSERT OR UPDATE OR DELETE ON public.%I
   FOR EACH ROW EXECUTE FUNCTION private.%I()',r.tabella,r.funzione);
 END LOOP;
END $trg$;
COMMIT;
