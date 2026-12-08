set local lock_timeout = '3s';
do $m$
declare
  corpo text := $corpo$
DECLARE
  v_user_id uuid := auth.uid();
  v_company_id uuid;
  v_silvio_id uuid := '00000000-0000-0000-0000-000000000002';
  v_channel_id uuid;
  v_titolo text := COALESCE(NULLIF(trim(p_titolo), ''), 'Nuova conversazione');
BEGIN
  IF v_user_id IS NULL THEN RAISE EXCEPTION 'Non autenticato'; END IF;
  v_company_id := NULLIF(public.get_effective_company_id(), '00000000-0000-0000-0000-000000000000'::uuid);
  IF v_company_id IS NULL THEN
    SELECT company_id INTO v_company_id FROM public.profiles WHERE id = v_user_id;
  END IF;
  IF v_company_id IS NULL THEN RAISE EXCEPTION 'Profilo senza azienda'; END IF;
  INSERT INTO public.internal_chat_channels (
    company_id, name, description, type, is_system, is_dm, channel_emoji, dm_user_ids, created_by
  ) VALUES (
    v_company_id, 'silvio-ai', left(v_titolo, 120), 'dm', true, true, '✨', ARRAY[v_user_id, v_silvio_id], v_user_id
  ) RETURNING id INTO v_channel_id;
  INSERT INTO public.internal_chat_members (channel_id, user_id, company_id, role)
  VALUES (v_channel_id, v_user_id, v_company_id, 'admin') ON CONFLICT DO NOTHING;
  RETURN v_channel_id;
END;
$corpo$;
begin
  execute format($f$create or replace function private.commercial_raw_rpc_%s(p_titolo text default 'Nuova conversazione')
    returns uuid language plpgsql security definer set search_path to 'public' as %L$f$, ('public.silvio_crea_conversazione(text)'::regprocedure::oid), corpo);
  execute format($f$create or replace function private.commercial_rls_rpc_%s(p_titolo text default 'Nuova conversazione')
    returns uuid language plpgsql set search_path to 'public' as %L$f$, ('public.silvio_crea_conversazione(text)'::regprocedure::oid), corpo);
end
$m$;;
