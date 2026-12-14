-- Delega aziendale esplicita, indipendente dalla visione delle task di team.
create table public.registro_deleghe (
  company_id uuid primary key references public.companies(id) on delete cascade,
  destinatario uuid not null references public.profiles(id) on delete cascade,
  giornaliero boolean not null default false,
  configurato_da uuid not null,
  aggiornato timestamptz not null default now(),
  ultimo_giorno date
);
alter table public.registro_deleghe enable row level security;
revoke all on public.registro_deleghe from public,anon,authenticated;

create function public.registro_fonti() returns table(area text,tabelle text[])
language sql immutable set search_path='' as $$
  with fonti(area, tabelle) as (values
    ('attivita', array['tasks','tickets']),
    ('commerciale', array['marketing_contacts','marketing_opportunities','quotes','appointments']),
    ('cantieri', array['orders','order_work_phases','campo_rapportini','giornale_lavori','sal_records','site_deliveries','note_cantiere']),
    ('acquisti', array['suppliers','purchase_orders','ddt_ricezione','goods_receipts','warehouse_movements','warehouse_stock']),
    ('amministrazione', array['invoices','invoice_payments','fatture_ricevute','documenti_fiscali','scadenze'])
  ) select * from fonti;
$$;
revoke all on function public.registro_fonti() from public,anon,authenticated;

create function public.registro_incaricabili(azienda uuid) returns table(id uuid,nome text)
language sql stable security definer set search_path='' as $$
  select p.id,coalesce(nullif(btrim(concat_ws(' ',p.first_name,p.last_name)),''),p.email)
  from public.profiles p where p.company_id=azienda and p.deleted_at is null and not coalesce(p.is_blocked,false)
    and exists(select from public.user_roles u where u.user_id=p.id and u.role in ('company_staff','company_admin'));
$$;
revoke all on function public.registro_incaricabili(uuid) from public,anon,authenticated;

create function public.registro_accesso(p_company uuid) returns boolean
language sql stable security definer set search_path='' as $$
  select auth.uid() is not null and p_company=public.get_effective_company_id()
    and public.utente_bloccato() is false and (public.e_amministratore_di(p_company) is true or exists(
      select from public.registro_deleghe d join public.registro_incaricabili(p_company) i on i.id=d.destinatario
      where d.company_id=p_company and d.destinatario=auth.uid()));
$$;
revoke all on function public.registro_accesso(uuid) from public,anon;
grant execute on function public.registro_accesso(uuid) to authenticated;

create function public.registro_configura(p_company uuid,p_salva boolean default false,
  p_destinatario uuid default null,p_giornaliero boolean default false)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
  if public.registro_accesso(p_company) is not true or public.e_amministratore_di(p_company) is not true then
    raise exception 'Configurazione non consentita' using errcode='42501';
  end if;
  if p_salva then
    if p_destinatario is null then
      delete from public.registro_deleghe where company_id=p_company;
    elsif exists(select from public.registro_incaricabili(p_company) where id=p_destinatario) then
      insert into public.registro_deleghe(company_id,destinatario,giornaliero,configurato_da)
      values(p_company,p_destinatario,p_giornaliero,auth.uid())
      on conflict(company_id) do update set destinatario=excluded.destinatario,
        giornaliero=excluded.giornaliero,configurato_da=auth.uid(),aggiornato=now(),
        ultimo_giorno=case when registro_deleghe.destinatario=excluded.destinatario then registro_deleghe.ultimo_giorno end;
    else raise exception 'Destinatario non valido' using errcode='42501';
    end if;
  end if;
  return jsonb_build_object('persone',(select coalesce(jsonb_agg(i order by i.nome,i.id),'[]') from public.registro_incaricabili(p_company) i),
    'scelta',(select jsonb_build_object('id',destinatario,'attivo',giornaliero) from public.registro_deleghe where company_id=p_company));
end;
$$;
revoke all on function public.registro_configura(uuid,boolean,uuid,boolean) from public,anon;
grant execute on function public.registro_configura(uuid,boolean,uuid,boolean) to authenticated;

-- Lettura per la regia. Nessun nuovo evento e nessuna copia dei valori di audit.
create index if not exists user_action_log_giorno_azienda_idx
  on public.user_action_log (company_id, created_at desc, id desc);

create or replace function public.attivita_registro_giorno(
  p_company uuid, p_day date, p_person uuid default null,
  p_area text default '', p_search text default '', p_offset integer default 0
) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  result jsonb;
  dal timestamptz := p_day::timestamp at time zone 'Europe/Rome';
  fino timestamptz := (p_day + 1)::timestamp at time zone 'Europe/Rome';
begin
  if auth.uid() is null or p_company is null or p_company is distinct from public.get_effective_company_id()
    or public.registro_accesso(p_company) is not true or public.utente_bloccato() is not false then
    raise exception 'Registro non disponibile' using errcode = '42501';
  end if;
  if p_day is null or p_offset is null or p_offset < 0 or length(p_search) > 100 then
    raise exception 'Filtri non validi' using errcode = '22023';
  end if;
  with fonti as (select * from public.registro_fonti()), giorno as materialized (
    select l.id, l.created_at, l.user_id, l.volte, f.area, l.tabella, l.azione, l.etichetta,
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

-- Eseguita solo dal proprietario tramite pg_cron. La notifica non contiene nomi o documenti.
create function public.registro_consegna(istante timestamptz default now()) returns integer
language plpgsql security definer set search_path='' as $$
declare
  locale timestamp := istante at time zone 'Europe/Rome';
  giorno date := locale::date-1;
  numero integer;
begin
  if locale::time < time '08:00' then return 0; end if;
  with pronte as (
    update public.registro_deleghe d set ultimo_giorno=giorno
    where d.giornaliero and (d.ultimo_giorno is null or d.ultimo_giorno<giorno)
      and exists(select from public.registro_incaricabili(d.company_id) where id=d.destinatario)
    returning d.company_id,d.destinatario
  )
  insert into public.notifications(company_id,user_id,type,title,body,action_url)
  select d.company_id,d.destinatario,'registro_giorno','Report attività · '||to_char(giorno,'DD/MM/YYYY'),
    format('%s %s · %s %s. Apri il riepilogo per persona.',r.n,
      case when r.n=1 then 'operazione' else 'operazioni' end,r.persone,
      case when r.persone=1 then 'persona' else 'persone' end),
    '/azienda/attivita?tab=registro&riepilogo=persone&giorno='||to_char(giorno,'YYYY-MM-DD')
  from pronte d cross join lateral (
    select count(*) n,count(distinct l.user_id) persone from public.user_action_log l
    join public.registro_fonti() f on l.tabella=any(f.tabelle)
    where l.company_id=d.company_id and l.created_at>=giorno::timestamp at time zone 'Europe/Rome'
      and l.created_at<(giorno+1)::timestamp at time zone 'Europe/Rome'
  ) r;
  get diagnostics numero=row_count;
  return numero;
end;
$$;
revoke all on function public.registro_consegna(timestamptz) from public,anon,authenticated;
select cron.schedule('registro-giornaliero','0 * * * *','select public.registro_consegna()');
