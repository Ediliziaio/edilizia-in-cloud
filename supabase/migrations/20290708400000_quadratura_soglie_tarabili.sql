-- ════════════════════════════════════════════════════════════════════════════
-- Le soglie della quadratura: tarabili, e spegnibili per azienda (30/11/2026)
-- ════════════════════════════════════════════════════════════════════════════
-- La quadratura dello scadenzario sa dire che una distinta Ri.Ba. non torna con
-- la banca. Prima di farla suonare serve decidere QUANDO: uno scarto dello 0,7%
-- su una distinta è arrotondamento, uno dell'8% è un problema. Su questo
-- progetto è già successo di spegnere un avviso perché suonava sempre (il
-- confronto sbagliato del 30/11 dava +1207% su Vulcano): una spia che suona
-- sempre non la guarda nessuno.
--
-- Quindi la soglia NON sta nel codice. Sta qui, in due posti:
--   · `platform_settings` — il valore buono per tutti (1% e 500 €, entrambi da
--     superare sulla STESSA distinta: la percentuale sola grida sulle distinte
--     piccole, l'importo solo su quelle grandi);
--   · `company_acquisti_impostazioni` — l'azienda che ha i suoi numeri la taglia
--     più larga o più stretta, e chi non li vuole spegne l'avviso del tutto
--     (`quadratura_avvisi` a false). Il titolare può cambiare le cose ogni
--     volta: niente avviso che non si possa tarare o spegnere.
--
-- `quadratura_soglie(azienda)` è l'unica fonte: la legge il controllo del
-- canarino e la legge il riquadro nello scadenzario, così la pagina e l'email
-- non possono dire due cose diverse.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE public.company_acquisti_impostazioni
  ADD COLUMN IF NOT EXISTS quadratura_avvisi boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS quadratura_scarto_pct numeric,
  ADD COLUMN IF NOT EXISTS quadratura_scarto_euro numeric;

COMMENT ON COLUMN public.company_acquisti_impostazioni.quadratura_avvisi IS
  'Falso: nessun avviso sulla quadratura dello scadenzario per questa azienda (il riquadro nella pagina resta).';
COMMENT ON COLUMN public.company_acquisti_impostazioni.quadratura_scarto_pct IS
  'Soglia dello scarto in percentuale, solo per questa azienda. Null: vale quella di piattaforma.';
COMMENT ON COLUMN public.company_acquisti_impostazioni.quadratura_scarto_euro IS
  'Soglia dello scarto in euro, solo per questa azienda. Null: vale quella di piattaforma.';

-- Su questa tabella `authenticated` ha il GRANT per colonna: una colonna nuova
-- che il browser deve leggere va aggiunta, altrimenti la select fallisce.
GRANT SELECT (quadratura_avvisi, quadratura_scarto_pct, quadratura_scarto_euro)
  ON public.company_acquisti_impostazioni TO authenticated;

INSERT INTO public.platform_settings (key, value) VALUES
  ('quadratura_scarto_pct_minimo',  '1'),
  ('quadratura_scarto_euro_minimo', '500'),
  ('quadratura_promemoria_ore',     '24')
ON CONFLICT (key) DO NOTHING;

CREATE OR REPLACE FUNCTION public.quadratura_soglie(p_company_id uuid)
RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_pct numeric;
  v_euro numeric;
  v_ore integer;
  v_attiva boolean;
  v_sua_pct numeric;
  v_sua_euro numeric;
BEGIN
  IF NOT (public.ai_is_service_role()
          OR public.has_role(auth.uid(), 'super_admin'::public.app_role)
          OR (auth.uid() IS NOT NULL AND public.user_can_access_company(p_company_id))) THEN
    RAISE EXCEPTION 'Le soglie della quadratura si leggono dentro la propria azienda' USING errcode = '42501';
  END IF;

  -- I valori di piattaforma. Se la riga manca o non è un numero si ricade sui
  -- predefiniti scritti qui: meglio una soglia sensata che nessun controllo.
  SELECT max(CASE WHEN key = 'quadratura_scarto_pct_minimo'  THEN nullif(value, '')::numeric END),
         max(CASE WHEN key = 'quadratura_scarto_euro_minimo' THEN nullif(value, '')::numeric END),
         max(CASE WHEN key = 'quadratura_promemoria_ore'     THEN nullif(value, '')::integer END)
    INTO v_pct, v_euro, v_ore
    FROM public.platform_settings
   WHERE key IN ('quadratura_scarto_pct_minimo', 'quadratura_scarto_euro_minimo', 'quadratura_promemoria_ore');

  SELECT coalesce(s.quadratura_avvisi, true), s.quadratura_scarto_pct, s.quadratura_scarto_euro
    INTO v_attiva, v_sua_pct, v_sua_euro
    FROM public.company_acquisti_impostazioni s
   WHERE s.company_id = p_company_id;

  RETURN jsonb_build_object(
    'attiva',      coalesce(v_attiva, true),
    'scarto_pct',  greatest(coalesce(v_sua_pct, v_pct, 1), 0),
    'scarto_euro', greatest(coalesce(v_sua_euro, v_euro, 500), 0),
    'promemoria_ore', greatest(coalesce(v_ore, 24), 1),
    'sua_pct',     v_sua_pct,
    'sua_euro',    v_sua_euro
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.quadratura_soglie(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quadratura_soglie(uuid) TO authenticated, service_role;

COMMENT ON FUNCTION public.quadratura_soglie(uuid) IS
  'Le soglie oltre cui una distinta Ri.Ba. che non torna diventa un avviso, e se gli avvisi sono accesi per questa azienda: impostazione dell''azienda, altrimenti di piattaforma, altrimenti 1% e 500 €. Unica fonte per il canarino e per il riquadro nello scadenzario.';

CREATE OR REPLACE FUNCTION public.quadratura_impostazioni_salva(
  p_company uuid,
  p_avvisi boolean,
  p_scarto_pct numeric DEFAULT NULL,
  p_scarto_euro numeric DEFAULT NULL
) RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Stesso cancello delle altre impostazioni degli acquisti.
  IF auth.uid() IS NULL OR NOT public.user_can_access_company(p_company)
     OR NOT (public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company)
             OR public.has_role(auth.uid(), 'super_admin'::public.app_role)
             OR EXISTS (SELECT 1 FROM public.user_roles ur JOIN public.profiles p ON p.id = ur.user_id
                         WHERE ur.user_id = auth.uid() AND ur.role = 'company_admin'::public.app_role AND p.company_id = p_company)) THEN
    RAISE EXCEPTION 'Gli avvisi della quadratura li cambia l''amministratore o chi modifica la configurazione ordini' USING errcode = '42501';
  END IF;
  IF p_scarto_pct IS NOT NULL AND (p_scarto_pct < 0 OR p_scarto_pct > 100) THEN
    RAISE EXCEPTION 'La soglia in percentuale sta fra 0 e 100' USING errcode = '22023';
  END IF;
  IF p_scarto_euro IS NOT NULL AND p_scarto_euro < 0 THEN
    RAISE EXCEPTION 'La soglia in euro non può essere negativa' USING errcode = '22023';
  END IF;

  INSERT INTO public.company_acquisti_impostazioni AS s
         (company_id, quadratura_avvisi, quadratura_scarto_pct, quadratura_scarto_euro, updated_at, updated_by)
  VALUES (p_company, coalesce(p_avvisi, true), p_scarto_pct, p_scarto_euro, now(), auth.uid())
  ON CONFLICT (company_id) DO UPDATE
    SET quadratura_avvisi = coalesce(excluded.quadratura_avvisi, true),
        quadratura_scarto_pct = excluded.quadratura_scarto_pct,
        quadratura_scarto_euro = excluded.quadratura_scarto_euro,
        updated_at = now(), updated_by = auth.uid();

  RETURN public.quadratura_soglie(p_company);
END;
$function$;

REVOKE ALL ON FUNCTION public.quadratura_impostazioni_salva(uuid, boolean, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quadratura_impostazioni_salva(uuid, boolean, numeric, numeric) TO authenticated, service_role;

COMMENT ON FUNCTION public.quadratura_impostazioni_salva(uuid, boolean, numeric, numeric) IS
  'Accende/spegne gli avvisi della quadratura per un''azienda e ne cambia le soglie (null = quelle di piattaforma). Restituisce le soglie come le vede quadratura_soglie.';
