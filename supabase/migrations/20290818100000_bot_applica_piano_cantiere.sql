-- Il bot WhatsApp applica il piano del cantiere (07/12/2026).
--
-- Prova su Demo Azienda 2: «preparami un piano per finire ORD-2026-001» →
-- «ok procedi» creava solo promemoria; le fasi restavano con le date di
-- febbraio e nessuno risultava assegnato. Nell'app il piano si applica con
-- «Assegna le persone proposte» (commessa_assegna_persona), che pretende un
-- utente collegato: dal bot, che lavora col service role, era chiusa.
--
-- bot_applica_piano_cantiere(p_user, p_order, p_fasi, p_persone) agisce A NOME
-- di p_user (chi ha scritto al bot, riconosciuto dal telefono): imposta il suo
-- id come utente della transazione, così valgono gli STESSI controlli
-- dell'app (accesso all'azienda, «Modifica commesse», commessa visibile, non
-- sola lettura). Poi:
--   - p_fasi    [{fase_id, dal, al}]: date nuove sulle fasi della commessa non
--               completate (le completate non si toccano);
--   - p_persone [{employee_id, fase_id, ore}]: assegnazioni con la stessa
--               funzione dell'app (idempotente: chi c'è già non si duplica).
-- Il piano lo calcola il server (costruisciPiano) e lo conferma l'utente con
-- Sì/No prima di chiamare questa funzione. Solo service role.

CREATE OR REPLACE FUNCTION public.bot_applica_piano_cantiere(
  p_user uuid, p_order uuid, p_fasi jsonb, p_persone jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  o public.orders;
  f jsonb;
  p jsonb;
  fasi_aggiornate int := 0;
  persone_assegnate int := 0;
  dal date;
  al date;
BEGIN
  IF p_user IS NULL OR p_order IS NULL THEN
    RAISE EXCEPTION 'Utente e commessa obbligatori' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(coalesce(p_fasi, '[]'::jsonb)) <> 'array' OR jsonb_typeof(coalesce(p_persone, '[]'::jsonb)) <> 'array'
     OR jsonb_array_length(coalesce(p_fasi, '[]'::jsonb)) > 60 OR jsonb_array_length(coalesce(p_persone, '[]'::jsonb)) > 120 THEN
    RAISE EXCEPTION 'Piano non valido' USING ERRCODE = '22023';
  END IF;

  -- Da qui in poi auth.uid() è chi ha scritto al bot: i controlli sono i suoi.
  PERFORM pg_catalog.set_config('request.jwt.claims',
    pg_catalog.jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);

  SELECT * INTO o FROM public.orders WHERE id = p_order AND deleted_at IS NULL;
  IF NOT FOUND
     OR NOT coalesce(public.user_can_access_company(o.company_id), false)
     OR NOT coalesce(public.has_permission_for_company(p_user, 'can_edit_orders', o.company_id), false)
     OR NOT coalesce(public.can_see_order(o.id, o.assigned_to, o.destination_warehouse_id), false)
     OR coalesce(public.utente_sola_lettura(o.company_id), false) THEN
    RAISE EXCEPTION 'Applicare il piano lo fa chi ha il permesso «Modifica commesse».' USING ERRCODE = '42501';
  END IF;

  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(p_fasi, '[]'::jsonb)) LOOP
    dal := nullif(f->>'dal', '')::date;
    al := nullif(f->>'al', '')::date;
    IF dal IS NULL OR al IS NULL OR al < dal THEN
      RAISE EXCEPTION 'Date della fase non valide' USING ERRCODE = '22023';
    END IF;
    UPDATE public.order_work_phases
       SET start_date = dal, end_date = al, updated_at = now()
     WHERE id = (f->>'fase_id')::uuid AND order_id = o.id
       AND coalesce(status, '') NOT IN ('completata', 'completed')
       AND (start_date IS DISTINCT FROM dal OR end_date IS DISTINCT FROM al);
    IF FOUND THEN fasi_aggiornate := fasi_aggiornate + 1; END IF;
  END LOOP;

  FOR p IN SELECT * FROM jsonb_array_elements(coalesce(p_persone, '[]'::jsonb)) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM public.order_employees
       WHERE order_id = o.id AND employee_id = (p->>'employee_id')::uuid
         AND phase_id IS NOT DISTINCT FROM nullif(p->>'fase_id', '')::uuid
    ) THEN
      persone_assegnate := persone_assegnate + 1;
    END IF;
    PERFORM private.commercial_raw_rpc_1179647(
      o.id, (p->>'employee_id')::uuid, nullif(p->>'fase_id', '')::uuid,
      nullif(p->>'ore', '')::numeric, NULL::uuid);
  END LOOP;

  RETURN jsonb_build_object('fasi_aggiornate', fasi_aggiornate, 'persone_assegnate', persone_assegnate);
END
$function$;

REVOKE ALL ON FUNCTION public.bot_applica_piano_cantiere(uuid, uuid, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bot_applica_piano_cantiere(uuid, uuid, jsonb, jsonb) TO service_role;
