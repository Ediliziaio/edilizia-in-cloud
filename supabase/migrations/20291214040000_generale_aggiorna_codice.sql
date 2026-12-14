-- Mantiene sia i controlli dell'RPC corrente sia le policy su orders.
create function public.commessa_generale_aggiorna_con_codice(
  p_generale_id uuid, p_nome text, p_valore numeric, p_modello text,
  p_codice text, p_codice_precedente text
) returns void language plpgsql security invoker set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Accesso richiesto.' using errcode = '42501';
  end if;
  if nullif(btrim(p_codice), '') is null then
    raise exception 'Il codice non può essere vuoto.' using errcode = '22023';
  end if;
  perform public.commessa_generale_aggiorna(p_generale_id, p_nome, p_valore, p_modello);
  update public.orders set order_code = btrim(p_codice)
   where id = p_generale_id and workflow_kind = 'generale' and deleted_at is null
     and order_code is not distinct from p_codice_precedente;
  if not found then
    raise exception 'Codice cambiato o commessa non modificabile. Ricarica la pagina.' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.commessa_generale_aggiorna_con_codice(uuid,text,numeric,text,text,text) from public, anon;
grant execute on function public.commessa_generale_aggiorna_con_codice(uuid,text,numeric,text,text,text) to authenticated;
