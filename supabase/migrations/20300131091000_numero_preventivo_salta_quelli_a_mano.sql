-- Il numero del preventivo salta quelli già presi (28/12/2026).
-- Chi scriveva a mano un numero più avanti del contatore (contatore a 43, preventivo OFF-2026-044 scritto a mano)
-- si vedeva proporre proprio quello al preventivo dopo, e il salvataggio falliva con «numero già usato».
-- Cambia solo la funzione: nessun preventivo e nessun contatore viene toccato qui. L'indice idx_quotes_number conta
-- anche i preventivi nel cestino, quindi si guarda pure lì. Firma, permessi e resto del corpo sono quelli di prima.
CREATE OR REPLACE FUNCTION public.generate_quote_number(p_company_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_anno     integer := EXTRACT(YEAR FROM now())::integer;
  v_ultimo   integer;
  v_prefix   text;
  v_formato  text;
  v_regex    text;
  v_numero   text;
BEGIN
  IF NOT public.user_can_access_company(p_company_id) THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  SELECT upper(regexp_replace(coalesce(nullif(trim(numero_prefisso), ''), 'OFF'), '[^A-Za-z0-9]', '', 'g')),
         coalesce(nullif(trim(numero_formato), ''), '{PREFIX}-{YYYY}-{NNN}')
    INTO v_prefix, v_formato
    FROM public.preventivo_impostazioni
   WHERE company_id = p_company_id;
  v_prefix  := left(coalesce(nullif(v_prefix, ''), 'OFF'), 8);
  v_formato := coalesce(v_formato, '{PREFIX}-{YYYY}-{NNN}');
  IF position('{N' in v_formato) = 0 THEN
    v_formato := v_formato || '-{NNN}';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('quote_number:' || p_company_id::text || ':' || v_anno::text));

  v_regex := '^' || regexp_replace(v_formato, '([.\\+*?\[\]^$(){}|/])', '\\\1', 'g') || '$';
  v_regex := replace(v_regex, '\{PREFIX\}', v_prefix);
  v_regex := replace(v_regex, '\{YYYY\}', v_anno::text);
  v_regex := replace(v_regex, '\{YY\}', right(v_anno::text, 2));
  v_regex := regexp_replace(v_regex, '\\\{N+\\\}', '([0-9]+)');

  INSERT INTO public.quote_number_counters (company_id, anno, ultimo)
  SELECT p_company_id, v_anno,
         GREATEST(
           COALESCE(MAX((regexp_match(quote_number, v_regex))[1]::integer), 0),
           CASE WHEN position('{YY' in v_formato) = 0 THEN
             COALESCE((SELECT max(c.ultimo) FROM public.quote_number_counters c
                        WHERE c.company_id = p_company_id AND c.anno < v_anno), 0)
           ELSE 0 END)
    FROM public.quotes
   WHERE company_id = p_company_id
     AND quote_number ~ v_regex
  ON CONFLICT (company_id, anno) DO NOTHING;

  LOOP
    UPDATE public.quote_number_counters
       SET ultimo = ultimo + 1
     WHERE company_id = p_company_id AND anno = v_anno
    RETURNING ultimo INTO v_ultimo;

    v_numero := regexp_replace(
             replace(replace(replace(v_formato, '{PREFIX}', v_prefix), '{YYYY}', v_anno::text), '{YY}', right(v_anno::text, 2)),
             '\{N+\}',
             lpad(v_ultimo::text,
                  greatest(3, length(v_ultimo::text), length(coalesce((regexp_match(v_formato, '\{(N+)\}'))[1], 'NNN'))),
                  '0'));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.quotes WHERE company_id = p_company_id AND quote_number = v_numero);
  END LOOP;

  RETURN v_numero;
END;
$function$;

REVOKE ALL ON FUNCTION public.generate_quote_number(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_quote_number(uuid) TO authenticated, service_role;
