-- 20290820100000_unita_ordine_manuale.sql
--
-- L'ordine delle unità scelto a mano (07/12/2026). Nella scheda «Unità e vendite» le unità si
-- mettono in ordine per tipo (prima le abitative, poi box, posti moto, cantine) e per sigla;
-- dentro ogni tipo il titolare vuole poterle spostare (URBAN VISION, Via Callimaco 28).
--
-- · unita_immobiliari.posizione: null = nessun ordine scelto (si resta sull'ordine per sigla).
--   Il browser la legge come le altre colonne (GRANT per colonna a authenticated).
-- · generale_unita_ordina(generale, ordine): scrive le posizioni nell'ordine dato.
--   Stessa struttura di costo_previsto_commesse: ingresso invoker; con le regole commerciali
--   ristrette il riordino si rifiuta (non c'è un ramo per invoker che possa scrivere: la tabella
--   non ha GRANT di UPDATE); altrimenti commercial_rpc_assert_legacy e il ramo definer, che
--   controlla il permesso di modifica e scrive solo sulle unità di quella generale.

set local lock_timeout = '3s';  -- meglio fallire che bloccare la produzione
alter table public.unita_immobiliari add column if not exists posizione integer;
grant select (posizione) on public.unita_immobiliari to authenticated;

create or replace function private.generale_unita_ordina_raw(p_generale_id uuid, p_ordine uuid[])
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_azienda uuid := public.get_order_company_id(p_generale_id);
  v_scritte integer;
begin
  if auth.uid() is null or v_azienda is null or public.utente_bloccato()
     or not public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda) then
    raise exception 'Non hai il permesso di modificare queste unità.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.commesse_generali g join public.orders o on o.id = g.order_id
                  where g.order_id = p_generale_id and o.deleted_at is null) then
    raise exception 'Commessa generale non trovata.' using errcode = 'P0002';
  end if;
  update public.unita_immobiliari u
     set posizione = x.n::integer, updated_at = now()
    from unnest(p_ordine) with ordinality as x(order_id, n)
    join public.orders f on f.id = x.order_id
   where u.order_id = x.order_id
     and u.company_id = v_azienda
     and f.commessa_generale_id = p_generale_id
     and f.deleted_at is null;
  get diagnostics v_scritte = row_count;
  return v_scritte;
end
$$;

create or replace function public.generale_unita_ordina(p_generale_id uuid, p_ordine uuid[])
returns integer
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Accesso richiesto' using errcode = '42501';
  end if;
  if coalesce(array_length(p_ordine, 1), 0) > 2000 then
    raise exception 'Troppe unità in una volta.' using errcode = '22023';
  end if;
  if private.commercial_rpc_restricted(null::uuid, array[p_generale_id]::uuid[]) then
    raise exception 'Con le regole commerciali attive l''ordine delle unità non si cambia da qui.' using errcode = '42501';
  end if;
  perform private.commercial_rpc_assert_legacy(null::uuid, array[p_generale_id]::uuid[]);
  return private.generale_unita_ordina_raw(p_generale_id, p_ordine);
end
$$;

comment on function public.generale_unita_ordina(uuid, uuid[]) is
  'Ordine delle unità scelto a mano: posizione 1, 2, 3… nell''ordine dato, solo sulle unità della generale, col permesso di modifica. 20290820100000.';

revoke all on function private.generale_unita_ordina_raw(uuid, uuid[]) from public, anon;
revoke all on function public.generale_unita_ordina(uuid, uuid[]) from public, anon;
grant execute on function private.generale_unita_ordina_raw(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.generale_unita_ordina(uuid, uuid[]) to authenticated, service_role;
