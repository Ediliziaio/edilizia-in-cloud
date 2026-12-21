-- Solo bozze non collegate a offerte. La RPC dell'editor verifica i permessi,
-- aggiorna la versione e mantiene intatti i costi nella tabella riservata.
create or replace function public.mcp_revisione_computo(
  p_company_id uuid, p_id uuid, p_revision integer, p_payload jsonb, p_total numeric
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  originale jsonb;
begin
  if auth.uid() is null or not coalesce(public.has_permission_for_company(auth.uid(),'can_edit_preventivi',p_company_id),false)
    or not coalesce(public.has_permission_for_company(auth.uid(),'can_view_preventivi',p_company_id),false)
  then raise exception 'Access denied' using errcode='42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('computo-save:'||p_company_id::text||':'||p_id::text,20261201));
  select payload into originale from public.computo_preventivo_drafts
    where company_id=p_company_id and id=p_id and revision=p_revision for update;
  if not found or p_revision < 1 then raise exception 'Draft revision conflict' using errcode='PT409'; end if;
  if exists(select 1 from public.quotes where company_id=p_company_id and source='modulo:computo:'||p_id::text)
    or originale - array['voci','sconto','revisioni'] is distinct from p_payload - array['voci','sconto','revisioni']
    or jsonb_array_length(p_payload->'revisioni') is distinct from coalesce(jsonb_array_length(originale->'revisioni'),0)+1
    or p_total is null or p_total < 0
  then raise exception 'Draft requires editor' using errcode='PT409'; end if;
  return public.computo_preventivo_salva_progressivo(p_company_id,p_id,p_revision,p_payload,p_total,null);
end $$;
revoke all on function public.mcp_revisione_computo(uuid,uuid,integer,jsonb,numeric) from public, anon;
grant execute on function public.mcp_revisione_computo(uuid,uuid,integer,jsonb,numeric) to authenticated;
notify pgrst,'reload schema';
