-- 20290821140000_silvio_conversazione_azienda_effettiva.sql
--
-- Una conversazione con Silvio non partiva per chi entra in un'azienda dall'area super admin
-- (07/12/2026, Demo Azienda 2): silvio_crea_conversazione prendeva l'azienda solo dal profilo,
-- e il profilo del super admin non ne ha. Errore «Profilo senza azienda», 400, la chat restava ferma.
--
-- Ora l'azienda è quella effettiva (get_effective_company_id: l'azienda della scheda, già
-- verificata — super admin, azienda del profilo o accesso multi-azienda attivo; altrimenti
-- l'uuid zero, che qui non vale), con il profilo come ripiego. Per un utente normale non cambia
-- niente: senza intestazione della scheda resta l'azienda del profilo.
--
-- Sono i due rami dell'ingresso commerciale (public.silvio_crea_conversazione resta uguale):
-- private.commercial_raw_rpc_<n> (definer) e private.commercial_rls_rpc_<n> (invoker), dove <n> è
-- l'OID di public.silvio_crea_conversazione(text) (in produzione 163827): dipende dal database,
-- quindi si calcola. Il corpo non nomina orders.

do $m$
declare
  n oid := 'public.silvio_crea_conversazione(text)'::regprocedure::oid;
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
  if to_regprocedure(format('private.commercial_raw_rpc_%s(text)', n)) is null
     or to_regprocedure(format('private.commercial_rls_rpc_%s(text)', n)) is null then
    raise exception 'Involucri di silvio_crea_conversazione mancanti (OID %)', n using errcode = '55000';
  end if;
  execute format($f$create or replace function private.commercial_raw_rpc_%s(p_titolo text default 'Nuova conversazione')
    returns uuid language plpgsql security definer set search_path to 'public' as %L$f$, n, corpo);
  execute format($f$create or replace function private.commercial_rls_rpc_%s(p_titolo text default 'Nuova conversazione')
    returns uuid language plpgsql set search_path to 'public' as %L$f$, n, corpo);
end
$m$;
