-- Stesso confine della factory249: wrapper invoker, guardia e native owner-only.
create function public.commercial_guard_rpc_578032(p_fattura_id uuid)returns jsonb language plpgsql security definer set search_path=''as $$begin perform private.commercial_rpc_assert_legacy(null,array[p_fattura_id]);return private.commercial_raw_rpc_578032(p_fattura_id);end$$;
create function public.commercial_guard_rpc_9001(p_fattura_id uuid,p_quote jsonb,p_magazzino numeric,p_magazzino_righe jsonb)returns jsonb language plpgsql security definer set search_path=''as $$begin perform private.commercial_rpc_assert_legacy(null,array[p_fattura_id]);return private.commercial_raw_rpc_9001(p_fattura_id,p_quote,p_magazzino,p_magazzino_righe);end$$;
create or replace function public.fattura_collega_commesse(p_fattura_id uuid,p_quote jsonb,p_magazzino numeric default 0,p_magazzino_righe jsonb default null)returns jsonb language plpgsql security invoker set search_path=''as $$begin
 if private.commercial_rpc_restricted(null,array[p_fattura_id])then
  if coalesce(current_setting('role',true),'')<>'authenticated'or current_user<>'authenticated'or auth.uid()is null then raise exception 'Authenticated resource-aware reader required'using errcode='42501';end if;
  return private.commercial_rls_rpc_9001(p_fattura_id,p_quote,p_magazzino,p_magazzino_righe);
 else return public.commercial_guard_rpc_9001(p_fattura_id,p_quote,p_magazzino,p_magazzino_righe);end if;
end$$;
revoke all on function private.commercial_raw_rpc_578032(uuid),private.commercial_raw_rpc_9001(uuid,jsonb,numeric,jsonb)from public,anon,authenticated,service_role;
revoke all on function public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb),public.contabilizza_fattura_ricevuta(uuid),public.commercial_guard_rpc_578032(uuid),public.commercial_guard_rpc_9001(uuid,jsonb,numeric,jsonb)from public,anon;
grant execute on function public.fattura_collega_commesse(uuid,jsonb,numeric,jsonb),public.contabilizza_fattura_ricevuta(uuid),public.commercial_guard_rpc_578032(uuid),public.commercial_guard_rpc_9001(uuid,jsonb,numeric,jsonb)to authenticated,service_role;
