-- Il bot di WhatsApp deve sapere quali campi l'azienda vuole sul rapportino di una
-- commessa, ma gira col service role e spesso per un operaio che non ha nemmeno un
-- account auth: `modulo_rapportino_per_ordine` non gli serve, perché passa da
-- `auth.uid()` e dal service role solleva 42501.
--
-- Qui la stessa risoluzione (`private.modulo_cantiere_risolvi`) senza il controllo
-- sul chiamante, aperta SOLO al service role: chi la chiama ha già stabilito di chi
-- è la commessa.
create or replace function public.modulo_rapportino_servizio(p_order_id uuid, p_company_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public, private
as $$
declare v_company uuid;
begin
  select company_id into v_company from public.orders where id = p_order_id and deleted_at is null;
  if v_company is null or v_company <> p_company_id then
    return null;
  end if;
  return (select m.schema from public.moduli_cantiere m
           where m.id = private.modulo_cantiere_risolvi(p_order_id, 'rapportino'));
end $$;

revoke all on function public.modulo_rapportino_servizio(uuid, uuid) from public, anon, authenticated;
grant execute on function public.modulo_rapportino_servizio(uuid, uuid) to service_role;

do $$
begin
  if has_function_privilege('anon', 'public.modulo_rapportino_servizio(uuid, uuid)', 'execute')
     or has_function_privilege('authenticated', 'public.modulo_rapportino_servizio(uuid, uuid)', 'execute') then
    raise exception 'modulo_rapportino_servizio non deve essere eseguibile da anon o authenticated';
  end if;
  if not has_function_privilege('service_role', 'public.modulo_rapportino_servizio(uuid, uuid)', 'execute') then
    raise exception 'modulo_rapportino_servizio deve essere eseguibile dal service role';
  end if;
end $$;
