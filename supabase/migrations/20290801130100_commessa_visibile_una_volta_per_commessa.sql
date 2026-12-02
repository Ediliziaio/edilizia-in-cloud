-- Le regole di order_items chiedono «la commessa e' visibile?» con un EXISTS su
-- orders_visibili valutato per OGNI voce: su Demo Azienda 2 sono 1.974 voci su 288
-- commesse, cioe' la stessa risposta ricalcolata 7 volte di media.
-- Queste due funzioni danno la stessa risposta UNA VOLTA PER COMMESSA, con la risposta
-- in cache per la durata della transazione (una richiesta PostgREST = una transazione).
-- NON sono security definer: le regole di riga di orders restano quelle di chi chiede,
-- quindi la risposta e' identica all'EXISTS che sostituiscono.

create or replace function public.commessa_in_elenco_visibile(p_order uuid)
returns boolean language plpgsql stable set search_path to '' as $fn$
DECLARE k text; v text; ok boolean;
BEGIN
  IF p_order IS NULL THEN RETURN false; END IF;
  k:='ov.v'||replace(p_order::text,'-','');
  v:=current_setting(k,true);
  IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
  SELECT EXISTS(SELECT 1 FROM public.orders_visibili o WHERE o.id=p_order) INTO ok;
  PERFORM set_config(k, CASE WHEN ok THEN 't' ELSE 'f' END, true);
  RETURN ok;
END $fn$;

create or replace function public.commessa_in_elenco_assegnata(p_order uuid)
returns boolean language plpgsql stable set search_path to '' as $fn$
DECLARE k text; v text; ok boolean;
BEGIN
  IF p_order IS NULL THEN RETURN false; END IF;
  k:='ov.a'||replace(p_order::text,'-','');
  v:=current_setting(k,true);
  IF v='t' THEN RETURN true; ELSIF v='f' THEN RETURN false; END IF;
  SELECT EXISTS(SELECT 1 FROM public.orders_visibili o
                 WHERE o.id=p_order
                   AND public.can_see_order(o.id,o.assigned_to,o.destination_warehouse_id)) INTO ok;
  PERFORM set_config(k, CASE WHEN ok THEN 't' ELSE 'f' END, true);
  RETURN ok;
END $fn$;

revoke all on function public.commessa_in_elenco_visibile(uuid) from public, anon;
revoke all on function public.commessa_in_elenco_assegnata(uuid) from public, anon;
grant execute on function public.commessa_in_elenco_visibile(uuid) to authenticated;
grant execute on function public.commessa_in_elenco_assegnata(uuid) to authenticated;

comment on function public.commessa_in_elenco_visibile(uuid) is
  'La commessa e'' visibile a chi chiede (stesse regole di orders_visibili), calcolata una volta per commessa nella transazione.';
comment on function public.commessa_in_elenco_assegnata(uuid) is
  'Come commessa_in_elenco_visibile, piu'' can_see_order; una volta per commessa nella transazione.';
