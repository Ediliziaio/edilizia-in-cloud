-- Only set links. The caller retains table permissions, RLS and draft triggers.
create or replace function public.generale_collega_vendite(
  p_generale uuid, p_versione uuid, p_righe jsonb
) returns integer language plpgsql security invoker set search_path = '' as $$
declare
  n integer := jsonb_array_length(p_righe);
  applicate integer;
begin
  if n is null or n not between 1 and 500 or not exists (
    select 1 from public.commesse_generali g
    join public.generale_piano_versioni v on v.generale_id=g.order_id and v.company_id=g.company_id
    where g.order_id=p_generale and g.modello='sviluppo' and v.id=p_versione and v.stato='bozza'
      and public.puo_modificare_commessa(g.order_id)
      and public.has_permission_for_company(auth.uid(),'can_view_margins',g.company_id)
      and public.has_permission_for_company(auth.uid(),'can_view_order_amounts',g.company_id)
  ) then raise exception 'Piano non disponibile' using errcode='42501'; end if;

  -- Serialize competing previews, including different rows targeting the same unit.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_versione::text,0));
  perform 1 from public.generale_piano_voci
    where versione_id=p_versione and generale_id=p_generale and categoria='vendite' and tipo='ricavo'
    order by id for update;

  with richieste as (
    select * from jsonb_to_recordset(p_righe) as x(
      voce uuid, figlia uuid, descrizione text, sigla text, piano numeric, listino numeric)
  )
  update public.generale_piano_voci p set figlia_id=r.figlia
    from richieste r
    join public.orders o on o.id=r.figlia and o.commessa_generale_id=p_generale and o.deleted_at is null
    join public.unita_immobiliari u on u.order_id=o.id and u.company_id=o.company_id
    join public.generale_piano_versioni v on v.id=p_versione and v.generale_id=p_generale
      and v.company_id=o.company_id and v.stato='bozza'
    where p.versione_id=p_versione and p.generale_id=p_generale and p.company_id=o.company_id
      and p.id=r.voce and p.figlia_id is null and p.tipo='ricavo' and p.categoria='vendite'
      and p.importo=r.piano and p.descrizione=r.descrizione
      and u.divisa_il is null and u.sigla=r.sigla and u.prezzo_listino=r.listino
      and (select count(distinct figlia) from richieste)=n
      and not exists (select 1 from public.generale_piano_voci a
        where a.versione_id=p_versione and a.tipo='ricavo' and a.categoria='vendite' and a.figlia_id=r.figlia);
  get diagnostics applicate = row_count;
  if applicate <> n then raise exception 'Anteprima non valida o superata' using errcode='P0002'; end if;
  return applicate;
end $$;
revoke all on function public.generale_collega_vendite(uuid,uuid,jsonb) from public, anon;
grant execute on function public.generale_collega_vendite(uuid,uuid,jsonb) to authenticated;
