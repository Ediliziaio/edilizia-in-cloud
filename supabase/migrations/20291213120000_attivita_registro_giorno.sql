-- Lettura per la regia. Nessun nuovo evento e nessuna copia dei valori di audit.
create index if not exists user_action_log_giorno_azienda_idx
  on public.user_action_log (company_id, created_at desc, id desc);

create or replace function public.attivita_registro_giorno(
  p_company uuid, p_day date, p_person uuid default null,
  p_area text default '', p_search text default '', p_offset integer default 0
) returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
  dal timestamptz := p_day::timestamp at time zone 'Europe/Rome';
  fino timestamptz := (p_day + 1)::timestamp at time zone 'Europe/Rome';
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.e_amministratore_di(p_company) is not true or public.utente_bloccato() is not false then
    raise exception 'Registro non disponibile' using errcode = '42501';
  end if;
  if p_day is null or p_offset is null or p_offset < 0 or length(p_search) > 100 then
    raise exception 'Filtri non validi' using errcode = '22023';
  end if;
  with fonti(area, tabelle) as (values
    ('attivita', array['tasks','tickets']),
    ('commerciale', array['marketing_contacts','marketing_opportunities','quotes','appointments']),
    ('cantieri', array['orders','order_work_phases','campo_rapportini','giornale_lavori','sal_records','site_deliveries','note_cantiere']),
    ('acquisti', array['suppliers','purchase_orders','ddt_ricezione','goods_receipts','warehouse_movements','warehouse_stock']),
    ('amministrazione', array['invoices','invoice_payments','fatture_ricevute','documenti_fiscali','scadenze'])
  ), giorno as materialized (
    select l.id, l.created_at, l.user_id, f.area, l.tabella, l.azione, l.etichetta,
      nullif(btrim(concat_ws(' ',p.first_name,p.last_name)), '') as persona,
      case when l.tabella in ('tasks','orders') and l.azione <> 'delete'
        and l.record_id ~ '^[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$' then l.record_id end as record_id,
      array(select k from unnest(l.campi_modificati) k
        where k in ('status','title','due_date','assigned_to','priority','notes','stage_id','estimated_hours','actual_hours','quantity','description','completed_at')) as campi
    from public.user_action_log l
    join fonti f on l.tabella = any(f.tabelle)
    left join public.profiles p on p.id=l.user_id and p.company_id=l.company_id
    where l.company_id=p_company and l.created_at >= dal and l.created_at < fino
  ), filtrate as materialized (
    select * from giorno
    where (p_person is null or user_id = p_person)
      and (coalesce(p_area,'')='' or area=p_area)
      and (coalesce(btrim(p_search),'')='' or strpos(lower(concat_ws(' ',etichetta,persona)),lower(btrim(p_search)))>0)
  ), gruppi as (
    select user_id,persona,tabella,azione,count(*) as numero,case when count(*)=1 then min(etichetta) end as esempio
    from filtrate group by user_id,persona,tabella,azione
  ), riepilogo as (
    select user_id,persona,jsonb_agg(jsonb_build_object(
      'tabella',tabella,'azione',azione,'numero',numero,'esempio',esempio) order by tabella,azione) as operazioni
    from gruppi group by user_id,persona
  ), pagina as (
    select * from filtrate order by created_at desc, id desc offset p_offset limit 40
  )
  select jsonb_build_object(
    'persone',coalesce((select jsonb_agg(jsonb_build_object('id',user_id,'nome',persona) order by persona,user_id)
        from (select distinct user_id,persona from giorno) persone),'[]'::jsonb),
    'riepilogo',coalesce((select jsonb_agg(to_jsonb(r) order by persona,user_id) from riepilogo r),'[]'::jsonb),
    'totale',count(*),'creazioni',count(*) filter(where azione='insert'),
    'modifiche',count(*) filter(where azione='update'),'eliminazioni',count(*) filter(where azione='delete'),
    'eventi',coalesce((select jsonb_agg(to_jsonb(g) || jsonb_build_object('id',g.id::text) order by g.created_at desc,g.id desc) from pagina g),'[]'::jsonb)
  ) into result from filtrate;
  return result;
end;
$$;
revoke all on function public.attivita_registro_giorno(uuid,date,uuid,text,text,integer) from public, anon;
grant execute on function public.attivita_registro_giorno(uuid,date,uuid,text,text,integer) to authenticated;
