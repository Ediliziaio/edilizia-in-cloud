-- Fase 1: registrazione manuale atomica, nessuna nuova tabella o modifica a dati storici.
-- La nuova RPC e i suoi helper leggono/scrivono come INVOKER; RLS native restano attive.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- Non sovrascrivere una funzione/trigger sconosciuta di un rilascio concorrente.
-- Reapply e un vero no-op: preserva ricevute e stato attivo TRUE del rollout.
DO $eic_manual_install$
DECLARE v_fn integer; v_tr integer;
BEGIN
 SELECT count(*) INTO v_fn FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE(n.nspname='public' AND p.proname='prima_nota_registra_manuale')
   OR(n.nspname='private' AND p.proname IN('prima_nota_manuale_access','prima_nota_manuale_dati',
    'prima_nota_manuale_controllo','prima_nota_manuale_valida','prima_nota_manuale_legacy_protetta',
    'prima_nota_manuale_guard','prima_nota_manuale_archivia','prima_nota_manuale_incasso','prima_nota_manuale_coerenza'));
 SELECT count(*) INTO v_tr FROM pg_trigger t WHERE NOT t.tgisinternal AND(
   (t.tgrelid='public.prima_nota_entries'::regclass AND t.tgname IN('b_prima_nota_manuale_guard',
    'b_prima_nota_manuale_archivia','z_prima_nota_manuale_incasso','prima_nota_manuale_coerenza'))
   OR(t.tgrelid='public.invoice_payments'::regclass AND t.tgname='prima_nota_manuale_coerenza'));
 IF v_fn=0 AND v_tr=0 THEN
  EXECUTE $eic_manual_install_sql$
DO $preflight$
BEGIN
 IF to_regprocedure('public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean)') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_dati(jsonb)') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_controllo(uuid,jsonb)') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_access(uuid)') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_legacy_protetta()') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_valida(uuid,jsonb)') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_guard()') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_archivia()') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_incasso()') IS NOT NULL
  OR to_regprocedure('private.prima_nota_manuale_coerenza()') IS NOT NULL
 THEN RAISE EXCEPTION 'Funzioni nuova registrazione già presenti: verificare definizioni prima del rilascio' USING ERRCODE='55000'; END IF;
 IF to_regclass('public.prima_nota_cancellazioni') IS NULL OR NOT EXISTS(
   SELECT 1 FROM pg_index i WHERE i.indexrelid=to_regclass('public.pn_payment_request_unique') AND i.indisunique AND i.indisvalid)
 THEN RAISE EXCEPTION 'Mancano registro richieste/tombstone nativi' USING ERRCODE='55000'; END IF;
 IF EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.prima_nota_entries'::regclass
  AND tgname IN('b_prima_nota_manuale_guard','b_prima_nota_manuale_archivia','z_prima_nota_manuale_incasso','prima_nota_manuale_coerenza'))
 THEN RAISE EXCEPTION 'Nome trigger già occupato' USING ERRCODE='55000'; END IF;
END $preflight$;

CREATE FUNCTION private.prima_nota_manuale_access(p_company uuid)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $function$
BEGIN
 IF auth.uid() IS NULL OR p_company IS NULL OR public.utente_bloccato()
  OR public.utente_e_cliente_esterno() OR NOT coalesce(public.user_can_access_company(p_company),false)
  OR public.utente_sola_lettura(p_company)
  OR NOT(coalesce(public.has_permission_for_company(auth.uid(),'can_view_prima_nota',p_company),false)
    OR coalesce(public.user_can_write_accountant_company(p_company),false))
 THEN RAISE EXCEPTION 'Non hai il permesso di registrare movimenti per questa azienda' USING ERRCODE='42501'; END IF;
END $function$;

CREATE FUNCTION private.prima_nota_manuale_dati(p_dati jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SECURITY INVOKER SET search_path='' AS $function$
DECLARE d jsonb; k text; v numeric; giorno date; banca uuid; liquidita uuid;
BEGIN
 IF jsonb_typeof(p_dati) IS DISTINCT FROM 'object' OR EXISTS(SELECT 1 FROM jsonb_object_keys(p_dati) x(k)
  WHERE x.k<>ALL(ARRAY['direction','category','description','amount','entry_date','payment_method','reference_number',
   'account_label','bank_account_id','conto_liquidita_id','supplier_id','order_id','invoice_id','attachment_url','attachment_name','notes']))
 THEN RAISE EXCEPTION 'Campi non ammessi per una registrazione manuale' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(p_dati) x WHERE x.key<>'amount' AND jsonb_typeof(x.value) NOT IN('string','null'))
 THEN RAISE EXCEPTION 'Formato campi non valido' USING ERRCODE='22023'; END IF;
 v:=(p_dati->>'amount')::numeric; giorno:=(p_dati->>'entry_date')::date;
 banca:=nullif(btrim(p_dati->>'bank_account_id'),'')::uuid;
 liquidita:=nullif(btrim(p_dati->>'conto_liquidita_id'),'')::uuid;
 IF v IS NULL OR v::text IN('NaN','Infinity','-Infinity') OR v<=0 OR v<>round(v,2)
  OR v>9999999999.99 OR giorno IS NULL OR NOT pg_catalog.isfinite(giorno)
  OR coalesce(p_dati->>'direction','') NOT IN('entrata','uscita')
  OR length(btrim(coalesce(p_dati->>'description',''))) NOT BETWEEN 1 AND 2000
  OR length(btrim(coalesce(p_dati->>'category',''))) NOT BETWEEN 1 AND 100
 THEN RAISE EXCEPTION 'Indica verso, categoria, descrizione, data e importo valido al centesimo' USING ERRCODE='22023'; END IF;
 d:=jsonb_build_object('direction',p_dati->>'direction','category',btrim(p_dati->>'category'),
  'description',btrim(p_dati->>'description'),'amount',round(v,2),'entry_date',giorno,
  'bank_account_id',banca,'conto_liquidita_id',liquidita,
  -- Il nome conto e derivato dal trigger nativo quando esiste un identificativo.
  'account_label',CASE WHEN banca IS NOT NULL THEN 'banca' WHEN liquidita IS NOT NULL THEN 'conto'
    ELSE coalesce(nullif(btrim(p_dati->>'account_label'),''),'banca') END);
 FOREACH k IN ARRAY ARRAY['payment_method','reference_number','attachment_url','attachment_name','notes'] LOOP
  IF length(coalesce(p_dati->>k,''))>(CASE WHEN k='notes' THEN 5000 WHEN k='attachment_url' THEN 4096 ELSE 512 END)
  THEN RAISE EXCEPTION 'Campo troppo lungo: %',k USING ERRCODE='22023'; END IF;
  d:=d||jsonb_build_object(k,nullif(btrim(p_dati->>k),''));
 END LOOP;
 FOREACH k IN ARRAY ARRAY['supplier_id','order_id','invoice_id'] LOOP
  d:=d||jsonb_build_object(k,nullif(btrim(p_dati->>k),'')::uuid);
 END LOOP;
 RETURN d;
END $function$;

CREATE FUNCTION private.prima_nota_manuale_controllo(p_company uuid,p_dati jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY INVOKER SET search_path='' AS $function$
DECLARE d jsonb; candidati jsonb; impronta text;
BEGIN
 PERFORM private.prima_nota_manuale_access(p_company);
 d:=private.prima_nota_manuale_dati(p_dati);
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,2810));
 -- Non scegliere una riga arbitraria e non interpretare uguaglianza importo/data come identita.
 WITH c AS MATERIALIZED(
  SELECT p.* FROM public.prima_nota_entries p
  WHERE p.company_id=p_company AND p.direction=d->>'direction' AND p.amount=(d->>'amount')::numeric
   AND p.entry_date=(d->>'entry_date')::date AND p.reversal_of IS NULL
   AND NOT EXISTS(SELECT 1 FROM public.prima_nota_entries r WHERE r.company_id=p_company AND r.reversal_of=p.id)
   AND CASE WHEN d->>'bank_account_id' IS NOT NULL THEN p.bank_account_id=(d->>'bank_account_id')::uuid
     WHEN d->>'conto_liquidita_id' IS NOT NULL THEN p.conto_liquidita_id=(d->>'conto_liquidita_id')::uuid
     ELSE p.account_label=d->>'account_label' END
  ORDER BY p.id LIMIT 51
 ) SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'description',description,'amount',amount,'entry_date',entry_date,
    'is_auto',is_auto,'auto_source',auto_source,'bank_transaction_id',bank_transaction_id,
    'updated_at',updated_at,'versione_hash',md5(to_jsonb(c)::text)) ORDER BY id),'[]') INTO candidati FROM c;
 IF jsonb_array_length(candidati)>50 THEN RAISE EXCEPTION 'Troppi movimenti compatibili: restringi il controllo prima di registrare' USING ERRCODE='54000'; END IF;
 impronta:=md5(jsonb_build_object('versione','prima_nota_manuale_v1','company',p_company,
  'dati',d-'attachment_url'-'attachment_name','candidati',candidati)::text);
 RETURN jsonb_build_object('candidati',candidati,'impronta',impronta);
END $function$;

CREATE FUNCTION private.prima_nota_manuale_valida(p_company uuid,p_dati jsonb)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $function$
DECLARE d jsonb; fattura public.invoices; imp numeric; pagato_locale numeric; pagato numeric;
BEGIN
 PERFORM private.prima_nota_manuale_access(p_company);
 d:=private.prima_nota_manuale_dati(p_dati); imp:=(d->>'amount')::numeric;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,2810));
 -- Validazioni tenant sotto RLS delle stesse anagrafiche usate dal modulo.
 IF d->>'supplier_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.suppliers s WHERE s.id=(d->>'supplier_id')::uuid AND s.company_id=p_company)
  OR d->>'order_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=(d->>'order_id')::uuid AND o.company_id=p_company)
  OR d->>'bank_account_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.bank_accounts_operativi ba WHERE ba.id=(d->>'bank_account_id')::uuid AND ba.company_id=p_company AND ba.is_active)
  OR d->>'conto_liquidita_id' IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.contabilita_conti cc WHERE cc.id=(d->>'conto_liquidita_id')::uuid AND cc.company_id=p_company AND cc.attivo AND cc.movimentabile)
 THEN RAISE EXCEPTION 'Riferimento non disponibile per questa azienda' USING ERRCODE='42501'; END IF;
 IF d->>'invoice_id' IS NOT NULL THEN
  IF d->>'direction'<>'entrata' THEN RAISE EXCEPTION 'L''incasso fattura e un''entrata' USING ERRCODE='22023'; END IF;
  SELECT * INTO fattura FROM public.invoices WHERE id=(d->>'invoice_id')::uuid AND company_id=p_company;
  IF NOT FOUND OR fattura.deleted_at IS NOT NULL OR fattura.document_type IS DISTINCT FROM 'invoice'
   OR fattura.status IN('cancelled','credited','draft') OR EXISTS(SELECT 1 FROM public.documenti_fiscali n WHERE n.id=fattura.id AND n.company_id=p_company)
  THEN RAISE EXCEPTION 'Fattura non disponibile per un incasso manuale importato' USING ERRCODE='22023'; END IF;
  SELECT coalesce(sum(ip.amount),0) INTO pagato_locale FROM public.invoice_payments ip WHERE ip.company_id=p_company AND ip.invoice_id=fattura.id;
  IF fattura.external_provider='xml_import' THEN
   -- La funzione nativa aggiorna paid_amount per delta: comprende anche storico XML senza ledger locale.
   pagato:=coalesce(fattura.paid_amount,0);
  ELSIF fattura.external_provider IS NOT NULL THEN
   IF coalesce(fattura.paid_amount,0)<>0 THEN
    RAISE EXCEPTION 'Il gestionale esterno contiene incassi storici da confrontare: verifica i pagamenti prima di registrarne altri' USING ERRCODE='PT409';
   END IF;
   -- Provider offline: il ledger locale e noto; non sommarlo a una baseline remota ambigua.
   pagato:=pagato_locale;
  ELSE
   IF abs(coalesce(fattura.paid_amount,0)-pagato_locale)>0.004 THEN
    RAISE EXCEPTION 'Il saldo della fattura non coincide con i pagamenti: verifica lo storico prima di registrare' USING ERRCODE='PT409';
   END IF;
   pagato:=pagato_locale;
  END IF;
  IF pagato<0 OR coalesce(fattura.total,0)<=0 OR imp>greatest(0,coalesce(fattura.total,0)-pagato)+0.004
  THEN RAISE EXCEPTION 'Importo oltre il residuo della fattura o storico da verificare' USING ERRCODE='22023'; END IF;
 END IF;
END $function$;

-- Rollout in due fasi: soltanto DDL del proprietario attiva la protezione dei vecchi client.
-- La nuova ricevuta e sempre protetta, anche mentre il frontend precedente resta online.
CREATE FUNCTION private.prima_nota_manuale_legacy_protetta()
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path='' AS $function$
 SELECT false
$function$;

CREATE FUNCTION private.prima_nota_manuale_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $function$
DECLARE d jsonb; controllo jsonb; ricevuta jsonb; nuova_origine boolean; fonte record; fonte_id uuid;
 legame boolean:=false; verificato boolean;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF OLD.payment_payload->>'origine'='prima_nota_manuale_v1' AND
    (NEW.company_id IS DISTINCT FROM OLD.company_id OR NEW.created_by IS DISTINCT FROM OLD.created_by
     OR NEW.id IS DISTINCT FROM OLD.id OR NEW.payment_request_id IS DISTINCT FROM OLD.payment_request_id OR NEW.payment_payload IS DISTINCT FROM OLD.payment_payload)
  THEN RAISE EXCEPTION 'Identita e ricevuta della richiesta non sono modificabili' USING ERRCODE='PT409'; END IF;
  IF OLD.payment_payload->>'origine' IS DISTINCT FROM 'prima_nota_manuale_v1'
   AND NEW.payment_payload->>'origine'='prima_nota_manuale_v1'
  THEN RAISE EXCEPTION 'Non puoi assegnare una ricevuta nuova a una registrazione esistente' USING ERRCODE='PT409'; END IF;
  RETURN NEW;
 END IF;
 nuova_origine:=NEW.payment_payload->>'origine'='prima_nota_manuale_v1';
 IF NOT coalesce(nuova_origine,false) AND NOT private.prima_nota_manuale_legacy_protetta() THEN
  RETURN NEW; -- Solo compatibilita temporanea del rollout; nessun GUC o flag dal client.
 END IF;
 -- Un flag JSON non e un'identita del writer: solo il ruolo DB realmente privilegiato
 -- puo produrre una riga automatica senza la ricevuta manuale. Nessun GUC e consultato.
 IF(NEW.is_auto IS TRUE AND nullif(btrim(NEW.auto_source),'') IS NOT NULL)
  AND(current_user=pg_get_userbyid((SELECT relowner FROM pg_class WHERE oid='public.prima_nota_entries'::regclass))
    OR current_user='service_role') THEN
  IF nuova_origine THEN RAISE EXCEPTION 'Ricevuta manuale incompatibile con origine automatica' USING ERRCODE='22023'; END IF;
  RETURN NEW;
 END IF;
 -- Per gli utenti ordinari servono legami strutturali reali e visibili, non UUID inventati.
 FOR fonte IN SELECT * FROM(VALUES
  ('gruppo_id','prima_nota_gruppi'),('installment_id','order_installments'),('cost_id','company_costs'),
  ('sal_sub_id','sal_subappaltatori'),('unita_movimento_id','unita_movimenti'),('bank_transaction_id','bank_transactions'),
  ('documento_fiscale_id','documenti_fiscali'),('movimento_id','movimenti_cassa_native'),('reversal_of','prima_nota_entries'),
  ('scadenza_id','scadenze'),('invoice_payment_id','invoice_payments'),('order_item_id','order_items'),
  ('employee_id','employees'),('cedolino_id','hr_cedolini'),('f24_id','f24_entries')) f(campo,tabella) LOOP
  fonte_id:=(to_jsonb(NEW)->>fonte.campo)::uuid;
  IF fonte_id IS NULL THEN CONTINUE; END IF;
  legame:=true;
  IF nuova_origine OR to_regclass('public.'||fonte.tabella) IS NULL
  THEN RAISE EXCEPTION 'Origine non verificabile per registrazione manuale: %',fonte.campo USING ERRCODE='23514'; END IF;
  IF fonte.tabella IN('order_installments','order_items') THEN
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I f JOIN public.orders o ON o.id=f.order_id WHERE f.id=$1 AND o.company_id=$2)',fonte.tabella)
    INTO verificato USING fonte_id,NEW.company_id;
  ELSE
   EXECUTE format('SELECT EXISTS(SELECT 1 FROM public.%I f WHERE f.id=$1 AND f.company_id=$2)',fonte.tabella)
    INTO verificato USING fonte_id,NEW.company_id;
  END IF;
  IF NOT coalesce(verificato,false) THEN RAISE EXCEPTION 'Collegamento origine non appartenente all''azienda o non visibile: %',fonte.campo USING ERRCODE='23514'; END IF;
 END LOOP;
 IF legame THEN RETURN NEW; END IF;
 -- Senza origine reale resta una creazione manuale, anche se il client falsifica is_auto/source.
 IF NEW.is_auto IS NOT FALSE OR NEW.auto_source IS NOT NULL THEN
  RAISE EXCEPTION 'Usa il comando manuale: origine automatica non verificata' USING ERRCODE='PT409';
 END IF;
 PERFORM private.prima_nota_manuale_access(NEW.company_id);
 IF NEW.payment_request_id IS NULL OR NOT coalesce(nuova_origine,false) OR NEW.created_by IS DISTINCT FROM auth.uid()
 THEN RAISE EXCEPTION 'Usa il comando di registrazione manuale con controllo duplicati' USING ERRCODE='PT409'; END IF;
 d:=private.prima_nota_manuale_dati(jsonb_build_object(
  'direction',NEW.direction,'category',NEW.category,'description',NEW.description,'amount',NEW.amount,'entry_date',NEW.entry_date,
  'payment_method',NEW.payment_method,'reference_number',NEW.reference_number,'account_label',NEW.account_label,
  'bank_account_id',NEW.bank_account_id,'conto_liquidita_id',NEW.conto_liquidita_id,'supplier_id',NEW.supplier_id,
  'order_id',NEW.order_id,'invoice_id',NEW.invoice_id,'attachment_url',NEW.attachment_url,'attachment_name',NEW.attachment_name,'notes',NEW.notes));
 ricevuta:=NEW.payment_payload;
 IF jsonb_typeof(ricevuta) IS DISTINCT FROM 'object' OR ricevuta->'dati' IS DISTINCT FROM d
  OR jsonb_typeof(ricevuta->'conferma') IS DISTINCT FROM 'boolean'
  OR NOT(ricevuta ? 'impronta_richiesta') OR jsonb_typeof(ricevuta->'impronta_richiesta') NOT IN('null','string')
  OR(ricevuta->>'impronta_richiesta' IS NOT NULL AND ricevuta->>'impronta_richiesta' IS DISTINCT FROM ricevuta->>'impronta')
  OR jsonb_typeof(ricevuta->'impronta') IS DISTINCT FROM 'string'
  OR coalesce(ricevuta->>'impronta','')!~'^[a-f0-9]{32}$'
 THEN RAISE EXCEPTION 'Ricevuta non corrispondente ai dati reali' USING ERRCODE='PT409'; END IF;
 PERFORM private.prima_nota_manuale_valida(NEW.company_id,d);
 controllo:=private.prima_nota_manuale_controllo(NEW.company_id,d);
 IF ricevuta->>'impronta' IS DISTINCT FROM controllo->>'impronta'
  OR(jsonb_array_length(controllo->'candidati')>0 AND NOT(ricevuta->>'conferma')::boolean)
 THEN RAISE EXCEPTION 'Registrazioni compatibili cambiate: aggiorna e conferma esplicitamente' USING ERRCODE='PT409'; END IF;
 RETURN NEW;
END $function$;

-- Solo archivio DELETE con privilegi elevati: nessuna lettura di candidati o scrittura finanziaria Definer.
CREATE FUNCTION private.prima_nota_manuale_archivia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE a public.prima_nota_cancellazioni; esito jsonb;
BEGIN
 IF OLD.payment_payload->>'origine' IS DISTINCT FROM 'prima_nota_manuale_v1' THEN RETURN OLD; END IF;
 IF auth.uid() IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno()
  OR NOT coalesce(public.user_can_access_company(OLD.company_id),false) OR public.utente_sola_lettura(OLD.company_id)
 THEN RAISE EXCEPTION 'Non puoi eliminare questa registrazione' USING ERRCODE='42501'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(OLD.company_id::text,2810));
 IF EXISTS(SELECT 1 FROM public.invoice_payments ip WHERE ip.reference='prima_nota:'||OLD.id::text)
 THEN RAISE EXCEPTION 'Elimina prima l''incasso con il comando nativo della Prima Nota' USING ERRCODE='PT409'; END IF;
 esito:=jsonb_build_object('eliminata',true,'eliminati_ids',jsonb_build_array(OLD.id),'invoice_id',OLD.invoice_id);
 INSERT INTO public.prima_nota_cancellazioni(entry_id,company_id,payment_request_id,snapshot,esito,deleted_by)
 VALUES(OLD.id,OLD.company_id,OLD.payment_request_id,to_jsonb(OLD),esito,auth.uid()) ON CONFLICT DO NOTHING;
 SELECT * INTO a FROM public.prima_nota_cancellazioni WHERE entry_id=OLD.id;
 -- Il comando nativo puo avere gia archiviato la riga prima di rimuovere il pagamento che ne aggiorna il linkage.
 -- L'identita durevole deve coincidere; non sovrascrivere lo snapshot originale con una versione successiva.
 IF NOT FOUND OR a.company_id IS DISTINCT FROM OLD.company_id OR a.payment_request_id IS DISTINCT FROM OLD.payment_request_id
  OR a.snapshot->'payment_payload' IS DISTINCT FROM OLD.payment_payload
  OR a.snapshot->>'created_by' IS DISTINCT FROM OLD.created_by::text
  OR a.snapshot->>'id' IS DISTINCT FROM OLD.id::text
 THEN RAISE EXCEPTION 'Archivio richiesta incompatibile: nessuna cancellazione' USING ERRCODE='PT409'; END IF;
 RETURN OLD;
END $function$;

-- La stessa atomicita vale per l'INSERT API con ricevuta/snapshot deliberatamente validi.
CREATE FUNCTION private.prima_nota_manuale_incasso()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $function$
BEGIN
 IF NEW.payment_payload->>'origine'='prima_nota_manuale_v1' AND NEW.invoice_id IS NOT NULL THEN
  INSERT INTO public.invoice_payments(invoice_id,company_id,amount,payment_date,payment_method,reference,notes,created_by)
  VALUES(NEW.invoice_id,NEW.company_id,NEW.amount,NEW.entry_date,NEW.payment_method,'prima_nota:'||NEW.id::text,
   'Incasso registrato dalla Prima nota',auth.uid());
 END IF;
 RETURN NEW;
END $function$;

-- Vincolo solo di lettura, ristretto al marker nuovo. Il Definer evita che RLS nasconda la PN
-- a chi puo ancora modificare il suo pagamento ma non leggere piu il registro intero.
-- Nessun dato e restituito e nessuna riga viene scritta dal controllo.
CREATE FUNCTION private.prima_nota_manuale_coerenza()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $function$
DECLARE refs text[]:='{}'; riferimento text; p public.prima_nota_entries; n integer;
BEGIN
 IF TG_TABLE_NAME='prima_nota_entries' THEN
  IF TG_OP<>'DELETE' THEN refs:=array_append(refs,'prima_nota:'||NEW.id::text); END IF;
  IF TG_OP<>'INSERT' THEN refs:=array_append(refs,'prima_nota:'||OLD.id::text); END IF;
 ELSE
  IF TG_OP<>'DELETE' THEN refs:=array_append(refs,NEW.reference); END IF;
  IF TG_OP<>'INSERT' THEN refs:=array_append(refs,OLD.reference); END IF;
 END IF;
 FOR riferimento IN SELECT DISTINCT r FROM unnest(refs) r
  WHERE r ~ '^prima_nota:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' LOOP
  SELECT * INTO p FROM public.prima_nota_entries WHERE id::text=substring(riferimento FROM 12)
   AND payment_payload->>'origine'='prima_nota_manuale_v1';
  IF NOT FOUND THEN CONTINUE; END IF; -- La cancellazione canonica ha gia archiviato la PN.
  SELECT count(*) INTO n FROM public.invoice_payments ip WHERE ip.reference=riferimento;
  IF p.invoice_id IS NULL THEN
   IF n<>0 THEN RAISE EXCEPTION 'Pagamento e registrazione manuale non coerenti: usa il comando nativo' USING ERRCODE='23514'; END IF;
  ELSIF n<>1 OR NOT EXISTS(SELECT 1 FROM public.invoice_payments ip WHERE ip.reference=riferimento
    AND ip.company_id=p.company_id AND ip.invoice_id=p.invoice_id AND ip.amount=p.amount
    AND ip.payment_date=p.entry_date AND ip.payment_method IS NOT DISTINCT FROM p.payment_method)
   OR p.direction IS DISTINCT FROM 'entrata' THEN
   RAISE EXCEPTION 'Pagamento e registrazione manuale non coerenti: usa il comando nativo' USING ERRCODE='23514';
  END IF;
 END LOOP;
 RETURN NULL;
END $function$;

CREATE FUNCTION public.prima_nota_registra_manuale(
 p_company uuid,p_request uuid,p_dati jsonb,p_impronta text DEFAULT NULL,
 p_conferma boolean DEFAULT false,p_anteprima boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $function$
DECLARE d jsonb; controllo jsonb; payload jsonb; precedente public.prima_nota_entries;
 nuova public.prima_nota_entries; imp numeric;
BEGIN
 PERFORM private.prima_nota_manuale_access(p_company);
 IF p_request IS NULL OR p_conferma IS NULL OR p_anteprima IS NULL THEN RAISE EXCEPTION 'Manca identita richiesta o scelta esplicita' USING ERRCODE='22023'; END IF;
 d:=private.prima_nota_manuale_dati(p_dati); imp:=(d->>'amount')::numeric;
 IF p_impronta IS NOT NULL AND p_impronta!~'^[a-f0-9]{32}$' THEN RAISE EXCEPTION 'Impronta non valida' USING ERRCODE='22023'; END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_company::text,2810));
 SELECT * INTO precedente FROM public.prima_nota_entries
 WHERE company_id=p_company AND payment_request_id=p_request FOR UPDATE;
 IF FOUND THEN
  IF precedente.created_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'Richiesta appartenente ad altro utente' USING ERRCODE='42501'; END IF;
  IF precedente.payment_payload->>'origine' IS DISTINCT FROM 'prima_nota_manuale_v1'
   OR precedente.payment_payload->'dati' IS DISTINCT FROM d
   OR precedente.payment_payload->'conferma' IS DISTINCT FROM to_jsonb(p_conferma)
   OR precedente.payment_payload->'impronta_richiesta' IS DISTINCT FROM coalesce(to_jsonb(p_impronta),'null'::jsonb)
  THEN RAISE EXCEPTION 'Richiesta gia usata con dati diversi' USING ERRCODE='PT409'; END IF;
  RETURN jsonb_build_object('esito','gia_registrata','id',precedente.id,'invoice_id',precedente.invoice_id,'replayed',true);
 END IF;
 PERFORM private.prima_nota_manuale_valida(p_company,d);
 controllo:=private.prima_nota_manuale_controllo(p_company,d);
 IF p_anteprima THEN RETURN controllo||jsonb_build_object('esito','anteprima','replayed',false); END IF;
 IF(p_impronta IS NOT NULL AND p_impronta IS DISTINCT FROM controllo->>'impronta')
  OR(jsonb_array_length(controllo->'candidati')>0 AND(NOT p_conferma OR p_impronta IS NULL))
 THEN RETURN controllo||jsonb_build_object('esito','da_verificare','replayed',false); END IF;
 payload:=jsonb_build_object('origine','prima_nota_manuale_v1','dati',d,'impronta',controllo->>'impronta','impronta_richiesta',p_impronta,'conferma',p_conferma);
 INSERT INTO public.prima_nota_entries(company_id,direction,category,description,amount,entry_date,payment_method,
  reference_number,supplier_id,order_id,invoice_id,account_label,bank_account_id,conto_liquidita_id,
  attachment_url,attachment_name,notes,is_auto,created_by,payment_request_id,payment_payload)
 VALUES(p_company,d->>'direction',d->>'category',d->>'description',imp,(d->>'entry_date')::date,d->>'payment_method',
  d->>'reference_number',(d->>'supplier_id')::uuid,(d->>'order_id')::uuid,(d->>'invoice_id')::uuid,d->>'account_label',
  (d->>'bank_account_id')::uuid,(d->>'conto_liquidita_id')::uuid,d->>'attachment_url',d->>'attachment_name',d->>'notes',
  false,auth.uid(),p_request,payload) RETURNING * INTO nuova;
 IF nuova.invoice_id IS NOT NULL AND(SELECT count(*) FROM public.invoice_payments ip
   WHERE ip.reference='prima_nota:'||nuova.id::text AND ip.company_id=p_company AND ip.invoice_id=nuova.invoice_id
    AND ip.amount=nuova.amount AND ip.payment_date=nuova.entry_date AND ip.payment_method IS NOT DISTINCT FROM nuova.payment_method)<>1
 THEN RAISE EXCEPTION 'Incasso non registrato atomicamente: nessuna registrazione salvata' USING ERRCODE='23514'; END IF;
 RETURN jsonb_build_object('esito','creata','id',nuova.id,'invoice_id',nuova.invoice_id,'replayed',false);
END $function$;

REVOKE ALL ON FUNCTION private.prima_nota_manuale_access(uuid),private.prima_nota_manuale_dati(jsonb),
 private.prima_nota_manuale_controllo(uuid,jsonb),private.prima_nota_manuale_valida(uuid,jsonb),private.prima_nota_manuale_legacy_protetta() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION private.prima_nota_manuale_access(uuid),private.prima_nota_manuale_dati(jsonb),
 private.prima_nota_manuale_controllo(uuid,jsonb),private.prima_nota_manuale_valida(uuid,jsonb),private.prima_nota_manuale_legacy_protetta() TO authenticated;
GRANT EXECUTE ON FUNCTION private.prima_nota_manuale_legacy_protetta() TO service_role;
REVOKE ALL ON FUNCTION private.prima_nota_manuale_guard(),private.prima_nota_manuale_archivia(),private.prima_nota_manuale_incasso(),private.prima_nota_manuale_coerenza() FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean) TO authenticated;
CREATE TRIGGER b_prima_nota_manuale_guard BEFORE INSERT OR UPDATE ON public.prima_nota_entries
 FOR EACH ROW EXECUTE FUNCTION private.prima_nota_manuale_guard();
CREATE TRIGGER b_prima_nota_manuale_archivia BEFORE DELETE ON public.prima_nota_entries
 FOR EACH ROW EXECUTE FUNCTION private.prima_nota_manuale_archivia();
CREATE TRIGGER z_prima_nota_manuale_incasso AFTER INSERT ON public.prima_nota_entries
 FOR EACH ROW EXECUTE FUNCTION private.prima_nota_manuale_incasso();
CREATE CONSTRAINT TRIGGER prima_nota_manuale_coerenza AFTER INSERT OR UPDATE OR DELETE ON public.prima_nota_entries
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.prima_nota_manuale_coerenza();
CREATE CONSTRAINT TRIGGER prima_nota_manuale_coerenza AFTER INSERT OR UPDATE OR DELETE ON public.invoice_payments
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION private.prima_nota_manuale_coerenza();
NOTIFY pgrst,'reload schema';
$eic_manual_install_sql$;
  RETURN;
 END IF;
 -- Include nel conteggio anche overload sconosciuti con lo stesso nome: stato parziale/ambiguo rifiutato.
 IF v_fn<>10 OR v_tr<>5 THEN
  RAISE EXCEPTION 'Installazione manuale parziale o override sconosciuto: nessuna modifica' USING ERRCODE='55000';
 END IF;
 EXECUTE $eic_manual_contract_sql$
DO $guard$
DECLARE spec record; proc oid; owner_id oid; auth_id oid; service_id oid; expected integer;
BEGIN
 LOCK TABLE public.prima_nota_entries,public.invoice_payments,public.prima_nota_cancellazioni IN SHARE ROW EXCLUSIVE MODE;
 auth_id:='authenticated'::regrole; service_id:='service_role'::regrole;
 FOR spec IN SELECT * FROM(VALUES
 ('public.prima_nota_registra_manuale(uuid,uuid,jsonb,text,boolean,boolean)','91516ddd82bd88d2cc2ef685464a146a',true,false),
 ('private.prima_nota_manuale_access(uuid)','562756d26ee2f28fdc50d5797c4595e3',true,false),
 ('private.prima_nota_manuale_archivia()','2ce2d56673665f846ea96d2e73228c12',false,false),
 ('private.prima_nota_manuale_coerenza()','5e578f844671078e10d2b44245366cab',false,false),
 ('private.prima_nota_manuale_controllo(uuid,jsonb)','dfab2e1aeb57a976b50ad75f4a460f83',true,false),
 ('private.prima_nota_manuale_dati(jsonb)','db4cac3badd07f10ea1442eea4a2cde3',true,false),
 ('private.prima_nota_manuale_guard()','632801d8288ea1083d09cb90555bfb31',false,false),
 ('private.prima_nota_manuale_incasso()','09c4976a63d1457dabb20a9ab66202c2',false,false),
 ('private.prima_nota_manuale_legacy_protetta()','e8785b5993cef52218c984cf770f9771',true,true),
 ('private.prima_nota_manuale_valida(uuid,jsonb)','550f96293d269b3d8f703410898a6fda',true,false)
 ) f(signature,fingerprint,authenticated_exec,service_exec) LOOP
  proc:=to_regprocedure(spec.signature);
  IF proc IS NULL OR(md5(pg_get_functiondef(proc)) IS DISTINCT FROM spec.fingerprint
   AND NOT(spec.signature='private.prima_nota_manuale_legacy_protetta()'
    AND md5(pg_get_functiondef(proc)) IN ('e8785b5993cef52218c984cf770f9771','2eb93a8b53abdecfb203d504f3170e0b')))
  THEN RAISE EXCEPTION 'Corpo funzione sconosciuto o assente: %',spec.signature USING ERRCODE='55000'; END IF;
  SELECT proowner INTO owner_id FROM pg_proc WHERE oid=proc;
  expected:=1+(CASE WHEN spec.authenticated_exec THEN 1 ELSE 0 END)+(CASE WHEN spec.service_exec THEN 1 ELSE 0 END);
  IF pg_get_userbyid(owner_id) IS DISTINCT FROM current_user
   OR(SELECT count(*) FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=proc)<>expected
   OR EXISTS(SELECT 1 FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a WHERE p.oid=proc
     AND(a.privilege_type<>'EXECUTE' OR a.grantor<>owner_id OR a.is_grantable
       OR NOT(a.grantee=owner_id OR(spec.authenticated_exec AND a.grantee=auth_id) OR(spec.service_exec AND a.grantee=service_id))))
  THEN RAISE EXCEPTION 'Owner/ACL cambiati per %',spec.signature USING ERRCODE='55000'; END IF;
 END LOOP;
 FOR spec IN SELECT * FROM(VALUES
 ('public.invoice_payments','prima_nota_manuale_coerenza','461d086aaff2acbc30370c88e4b735b1'),
 ('public.prima_nota_entries','b_prima_nota_manuale_archivia','fe3f74a32faaedfd6ad9db04191d9d10'),
 ('public.prima_nota_entries','b_prima_nota_manuale_guard','cccfff93944a6f9cfd6c03f9766447e6'),
 ('public.prima_nota_entries','prima_nota_manuale_coerenza','d7577eea31de372c0ff577268a610c4b'),
 ('public.prima_nota_entries','z_prima_nota_manuale_incasso','389a138423b8a6b579269a9c6274d8f3')
 ) f(relation,name,fingerprint) LOOP
  IF NOT EXISTS(SELECT 1 FROM pg_trigger t WHERE t.tgrelid=to_regclass(spec.relation) AND t.tgname=spec.name
    AND NOT t.tgisinternal AND t.tgenabled='O' AND md5(pg_get_triggerdef(t.oid,false))=spec.fingerprint)
  THEN RAISE EXCEPTION 'Trigger sconosciuto o alterato: %.%',spec.relation,spec.name USING ERRCODE='55000'; END IF;
 END LOOP;
END $guard$;
$eic_manual_contract_sql$;
 RETURN; -- Nessun CREATE/GRANT/NOTIFY o DML quando l'installazione e gia esatta.
END $eic_manual_install$;
COMMIT;
