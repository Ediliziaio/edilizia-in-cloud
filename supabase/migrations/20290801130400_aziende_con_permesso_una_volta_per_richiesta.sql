-- aziende_con_permesso e' usata in 291 clausole di policy su 140 tabelle e, a ogni
-- chiamata, fa una query DINAMICA su staff_permissions (mai messa in piano) piu' una
-- lettura di pg_attribute: 0,25 ms a chiamata. Nelle letture con embed annidati
-- (commesse -> rate -> fattura) le sottoquery della policy vengono rivalutate a ogni
-- esecuzione del LATERAL, quindi la stessa risposta viene ricalcolata migliaia di volte.
-- Qui la risposta viene tenuta per la durata della transazione (una richiesta PostgREST
-- = una transazione), per utente e per permesso. Misurato il 02/12/2026: 200 chiamate
-- da 50 a 10 ms, aziende_con_uno_dei_permessi(7 permessi) x50 da 73 a 8 ms, stesso esito.
-- Se nell'elenco comparisse un NULL la cache non si usa, cosi' il risultato resta identico
-- (array_to_string scarta i NULL).

create or replace function public.aziende_con_permesso(_permission text)
 returns uuid[]
 language plpgsql
 stable
 security definer
 set search_path to 'public'
as $function$
DECLARE
  _uid uuid := auth.uid();
  _out uuid[] := '{}';
  _staff uuid[] := '{}';
  _k text;
  _v text;
BEGIN
  IF _uid IS NULL THEN RETURN '{}'; END IF;

  _k := 'permessi.a'||replace(_uid::text,'-','')||'_'||_permission;
  _v := current_setting(_k, true);
  IF _v IS NOT NULL AND _v <> '' THEN
    IF _v = '-' THEN RETURN '{}'; END IF;
    RETURN string_to_array(_v, ',')::uuid[];
  END IF;

  -- Amministratore della propria azienda.
  IF has_role(_uid, 'company_admin'::app_role) THEN
    _out := _out || ARRAY(SELECT p.company_id FROM public.profiles p WHERE p.id = _uid AND p.company_id IS NOT NULL);
  END IF;

  -- Accessi multi-azienda con grado amministratore.
  _out := _out || ARRAY(
    SELECT mca.company_id FROM public.multi_company_access mca
    WHERE mca.user_id = _uid
      AND mca.status = 'active'
      AND (mca.expires_at IS NULL OR mca.expires_at > now())
      AND mca.access_role::text = 'company_admin'
  );

  -- Permesso esplicito, una riga per azienda. La colonna è dinamica: si
  -- verifica che esista (UNA volta per chiamata, non per riga).
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid = 'public.staff_permissions'::regclass AND a.attname = _permission AND a.attnum > 0 AND NOT a.attisdropped
  ) THEN
    BEGIN
      EXECUTE format(
        'SELECT COALESCE(array_agg(company_id), ''{}'') FROM public.staff_permissions WHERE user_id = $1 AND %I = true',
        _permission
      ) INTO _staff USING _uid;
    EXCEPTION WHEN OTHERS THEN
      _staff := '{}';
    END;
    _out := _out || COALESCE(_staff, '{}');
  END IF;

  IF array_position(_out, NULL) IS NULL THEN
    PERFORM set_config(_k, CASE WHEN coalesce(array_length(_out,1),0)=0 THEN '-' ELSE array_to_string(_out, ',') END, true);
  END IF;

  RETURN _out;
END;
$function$;
