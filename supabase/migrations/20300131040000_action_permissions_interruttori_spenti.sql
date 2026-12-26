-- «Non consentire» vale anche sul server, ovunque.
--
-- Prima: negare la consultazione di un modulo lo toglieva dallo schermo (consultazioniAccess.ts), ma le regole
-- di riga, le funzioni e le edge function che guardano il vecchio interruttore (staff_permissions.can_*)
-- continuavano a consegnare e a scrivere i dati: 297 letture e 215 scritture (audit del 25/12/2026, P1-1 e P1-2).
-- Adesso il divieto spegne anche il vecchio interruttore, che tutti già rispettano.
--
-- Il valore scelto dall'amministratore non si perde: gli interruttori spenti da un divieto sono elencati in
-- action_permissions_sospesi e tornano accesi quando il divieto viene tolto.
-- Chi non ha regole per azione (oggi: tutti) non passa da questo codice: lo dicono le clausole WHEN dei trigger.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

ALTER TABLE public.staff_permissions ADD COLUMN IF NOT EXISTS action_permissions_sospesi text[];
COMMENT ON COLUMN public.staff_permissions.action_permissions_sospesi IS
 'Interruttori can_* che sarebbero accesi ma che un divieto per azione tiene spenti. NULL = nessuno.';

-- Gli interruttori che una configurazione tiene spenti. Stessa regola dell'app:
--  * visione: spenta se è negata la consultazione del modulo (la .1), oppure tutte le sue attività;
--  * modifica: spenta con la visione, oppure se sono negate tutte le attività di modifica.
-- Fanno eccezione i moduli in cui la .1 non apre le altre: esportazioni e importi di vendita, voci indipendenti.
CREATE OR REPLACE FUNCTION private.authorization_interruttori_spenti(_policy jsonb)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path=''
AS $fn$
 WITH negate AS MATERIALIZED(
  SELECT e.key FROM jsonb_each(coalesce(_policy->'actions','{}'::jsonb)) e WHERE e.value->>'decision'='deny'
 ), azioni AS MATERIALIZED(
  SELECT a.action_id,a.mutation,a.action_id IN(SELECT key FROM negate) AS negata,
   -- «Creazione corsi» ha un interruttore suo, che il catalogo non cita.
   CASE WHEN a.action_id LIKE 'creazione_corsi.%' THEN 'can_create_courses'
    ELSE lower(regexp_replace(a.legacy_view,'([A-Z])','_\1','g')) END AS visione,
   lower(regexp_replace(a.legacy_edit,'([A-Z])','_\1','g')) AS modifica
  FROM private.authorization_actions a WHERE EXISTS(SELECT 1 FROM negate)
 ), visioni AS(
  SELECT visione FROM azioni WHERE visione IS NOT NULL GROUP BY visione
  HAVING bool_and(negata) OR bool_or(negata AND NOT mutation AND action_id=visione||'.1'
   AND visione NOT IN('can_export_clients','can_view_order_amounts'))
 ), modifiche AS(
  SELECT modifica FROM azioni WHERE modifica IS NOT NULL GROUP BY modifica
  HAVING bool_or(visione IN(SELECT v.visione FROM visioni v)) OR bool_and(negata) FILTER(WHERE mutation)
 )
 SELECT coalesce(array_agg(x ORDER BY x),'{}'::text[]) FROM(SELECT visione x FROM visioni UNION SELECT modifica FROM modifiche)q;
$fn$;
REVOKE ALL ON FUNCTION private.authorization_interruttori_spenti(jsonb) FROM PUBLIC,anon,authenticated,service_role;

-- La riga come l'ha scelta l'amministratore: gli interruttori sospesi si leggono accesi.
CREATE OR REPLACE FUNCTION private.authorization_interruttori_visibili(_riga jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SECURITY INVOKER SET search_path=''
AS $fn$
 SELECT CASE WHEN jsonb_typeof(_riga->'action_permissions_sospesi')='array'
  THEN _riga||coalesce((SELECT jsonb_object_agg(k,true) FROM jsonb_array_elements_text(_riga->'action_permissions_sospesi') k),'{}'::jsonb)
  ELSE _riga END-'action_permissions_sospesi';
$fn$;
REVOKE ALL ON FUNCTION private.authorization_interruttori_visibili(jsonb) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.authorization_interruttori_applica()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE spenti text[]:=private.authorization_interruttori_spenti(NEW.action_permissions);
 sospesi text[];riga jsonb:=to_jsonb(NEW);cambi jsonb:='{}'::jsonb;k text;sola boolean:=coalesce(NEW.sola_lettura,false);
 -- Le coppie che permessi_modifica_segue_visibilita tiene allineate: niente modifica senza visione.
 coppie constant text[]:=ARRAY['orders','warehouse','mezzi','operai','customers','tickets','giornale_lavori','persone',
  'marketing_contacts','marketing_opportunities','preventivi'];
BEGIN
 SELECT coalesce(array_agg(DISTINCT x),'{}'::text[]) INTO sospesi FROM unnest(NEW.action_permissions_sospesi) x
 WHERE x ~ '^can_[a-z_]+$' AND riga?x;
 -- Quel controllo gira prima di questo e vede spente le visioni sospese: qui si applica alla scelta vera.
 FOREACH k IN ARRAY coppie LOOP
  IF NOT('can_view_'||k=ANY(sospesi)) AND riga->('can_view_'||k) IS DISTINCT FROM 'true'::jsonb THEN
   sospesi:=array_remove(sospesi,'can_edit_'||k);
  ELSIF 'can_view_'||k=ANY(sospesi) AND NOT sola AND NOT NEW.permessi_dettagliati AND TG_OP='UPDATE' THEN
   IF (OLD.sola_lettura OR OLD.permessi_dettagliati) AND NOT('can_edit_'||k=ANY(sospesi)) THEN sospesi:=sospesi||('can_edit_'||k);END IF;
  END IF;
 END LOOP;
 -- In sola lettura le scritture sono spente per scelta, non per il divieto: non tornano da sole.
 IF sola THEN
  SELECT coalesce(array_agg(x),'{}'::text[]) INTO sospesi FROM unnest(sospesi) x
  WHERE x !~ '^can_(edit|manage|approve|delete|create|riscrivere|validate)_';
 END IF;
 -- Gli interruttori d'insieme (Marketing, Impostazioni) valgono finché resta acceso almeno uno dei loro moduli.
 IF 'can_view_automazioni'=ANY(spenti) THEN spenti:=spenti||'can_view_marketing_automations'::text;END IF;
 FOR k IN SELECT g.insieme FROM(VALUES
   ('can_view_marketing',ARRAY['can_view_marketing_dashboard','can_view_callcenter_dashboard','can_view_marketing_contacts',
    'can_view_marketing_opportunities','can_view_marketing_activities','can_view_marketing_appointments','can_view_marketing_automations',
    'can_view_marketing_ai_agent','can_view_marketing_email','can_view_sms_marketing','can_view_marketing_whatsapp',
    'can_view_marketing_reports','can_view_reputazione','can_view_sales_os']),
   ('can_edit_marketing',ARRAY['can_edit_marketing_contacts','can_edit_marketing_opportunities']),
   ('can_view_settings',ARRAY['can_view_settings_profile','can_view_settings_orders','can_view_settings_customization',
    'can_view_settings_people','can_view_settings_security','can_view_settings_pricing','can_view_settings_suppliers',
    'can_view_settings_integrations','can_view_settings_scontistica','can_view_settings_finanziamenti','can_view_settings_bundle']),
   ('can_edit_settings',ARRAY['can_edit_settings_profile','can_edit_settings_orders','can_edit_settings_customization',
    'can_edit_settings_people','can_edit_settings_pricing','can_edit_settings_suppliers','can_edit_settings_integrations',
    'can_edit_settings_scontistica','can_edit_settings_finanziamenti','can_edit_settings_bundle'])
  ) g(insieme,moduli) WHERE (SELECT bool_or(m=ANY(spenti)) AND NOT bool_or(NOT m=ANY(spenti))
   FROM unnest(g.moduli) m WHERE riga->m='true'::jsonb OR m=ANY(sospesi)) LOOP
  spenti:=spenti||k;
 END LOOP;
 FOREACH k IN ARRAY spenti LOOP
  IF riga->k='true'::jsonb THEN
   cambi:=cambi||jsonb_build_object(k,false);
   IF NOT k=ANY(sospesi) THEN sospesi:=sospesi||k;END IF;
  END IF;
 END LOOP;
 FOREACH k IN ARRAY sospesi LOOP
  IF k=ANY(spenti) THEN CONTINUE;END IF;
  cambi:=cambi||jsonb_build_object(k,true);sospesi:=array_remove(sospesi,k);
 END LOOP;
 NEW:=jsonb_populate_record(NEW,cambi);
 IF cambi?|ARRAY['can_edit_marketing','can_edit_marketing_contacts','can_edit_marketing_opportunities'] THEN
  NEW.can_edit_marketing:=NEW.can_edit_marketing_contacts OR NEW.can_edit_marketing_opportunities;
 END IF;
 NEW.action_permissions_sospesi:=nullif(sospesi,'{}'::text[]);
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_interruttori_applica() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zy_authorization_interruttori ON public.staff_permissions;
CREATE TRIGGER zy_authorization_interruttori BEFORE INSERT OR UPDATE ON public.staff_permissions
 FOR EACH ROW WHEN(NEW.action_permissions IS NOT NULL OR NEW.action_permissions_sospesi IS NOT NULL)
 EXECUTE FUNCTION private.authorization_interruttori_applica();

-- Chi salva gli interruttori dalla vecchia scheda li vede spenti e li conferma spenti: da quel momento lo sono
-- davvero, e togliere il divieto non li riaccende. Il salvataggio verificato (definer) segue invece la sua strada.
CREATE OR REPLACE FUNCTION private.authorization_interruttori_scelta_diretta()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $fn$
BEGIN
 IF current_user NOT IN('postgres','supabase_admin') THEN NEW.action_permissions_sospesi:=NULL;END IF;
 RETURN NEW;
END $fn$;
REVOKE ALL ON FUNCTION private.authorization_interruttori_scelta_diretta() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS zx_authorization_scelta_diretta ON public.staff_permissions;
DO $trg$
DECLARE colonne text;
BEGIN
 SELECT string_agg(quote_ident(attname),',' ORDER BY attnum) INTO STRICT colonne FROM pg_attribute
 WHERE attrelid='public.staff_permissions'::regclass AND attnum>0 AND NOT attisdropped AND atttypid='boolean'::regtype AND attname ~ '^can_';
 EXECUTE 'CREATE TRIGGER zx_authorization_scelta_diretta BEFORE UPDATE OF '||colonne||' ON public.staff_permissions
  FOR EACH ROW WHEN(OLD.action_permissions_sospesi IS NOT NULL) EXECUTE FUNCTION private.authorization_interruttori_scelta_diretta()';
END $trg$;

-- Salvataggio e scheda della persona ragionano sulla scelta dell'amministratore, non sul valore sospeso.
DO $salva$
DECLARE f text;n text;r record;
BEGIN
 FOR r IN SELECT * FROM(VALUES
  ('public.authorization_save_user(uuid,uuid,bigint,jsonb,jsonb)','before_data:=to_jsonb(existing);',
   'before_data:=private.authorization_interruttori_visibili(to_jsonb(existing));'),
  ('public.authorization_save_user(uuid,uuid,bigint,jsonb,jsonb)','SET %s, action_permissions=$4 FROM',
   'SET %s, action_permissions=$4, action_permissions_sospesi=(SELECT array_agg(k) FROM unnest(p.action_permissions_sospesi) k WHERE ($1->k) IS DISTINCT FROM ''''false''''::jsonb) FROM'),
  ('public.authorization_save_user(uuid,uuid,bigint,jsonb,jsonb)',' -- Check subject eligibility against the prospective row.',
   E' after_data:=private.authorization_interruttori_visibili(after_data);\n -- Check subject eligibility against the prospective row.'),
  ('private.authorization_workspace_payload(uuid,uuid,jsonb)',E'BEGIN\n SELECT coalesce(jsonb_object_agg(key,value)',
   E'BEGIN\n _permissions:=private.authorization_interruttori_visibili(_permissions);\n SELECT coalesce(jsonb_object_agg(key,value)')
 )v(funzione,prima,dopo) LOOP
  f:=pg_get_functiondef(r.funzione::regprocedure);
  IF strpos(f,r.dopo)>0 THEN CONTINUE;END IF;
  IF (length(f)-length(replace(f,r.prima,'')))/length(r.prima)<>1 THEN RAISE EXCEPTION 'Funzione % cambiata: rivedere',r.funzione;END IF;
  EXECUTE replace(f,r.prima,r.dopo);
 END LOOP;
END $salva$;

-- Ogni interruttore citato dal catalogo deve esistere: un nome sbagliato lascerebbe aperto il modulo in silenzio.
DO $controllo$
DECLARE mancanti text;
BEGIN
 SELECT string_agg(DISTINCT x,', ') INTO mancanti FROM private.authorization_actions a
 CROSS JOIN LATERAL unnest(ARRAY[lower(regexp_replace(a.legacy_view,'([A-Z])','_\1','g')),lower(regexp_replace(a.legacy_edit,'([A-Z])','_\1','g'))]) x
 WHERE x IS NOT NULL AND NOT EXISTS(SELECT 1 FROM pg_attribute t WHERE t.attrelid='public.staff_permissions'::regclass AND t.attname=x AND NOT t.attisdropped);
 IF mancanti IS NOT NULL THEN RAISE EXCEPTION 'Interruttori inesistenti nel catalogo: %',mancanti;END IF;
END $controllo$;
COMMIT;
