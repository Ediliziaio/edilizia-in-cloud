-- Dopo programmazione_incarichi_continuativi. Nessuna riga creata al rilascio.
create table private.programmazione_opzioni (
 company_id uuid primary key references public.companies(id),
 disponibile boolean not null default false,
 limite_ai integer not null default 0 check(limite_ai between 0 and 1000),
 data_ai date, richieste integer not null default 0,
 sinonimi text not null default '' check(length(sinonimi)<=4000),
 attiva boolean not null default false,
 origine text not null check(origine in ('automatica','manuale','ibrida')),
 vista text not null check(vista in ('lavagna','note','ibrida','mappa','periodo')),
 versione integer not null default 1,
 autore uuid not null default auth.uid(),
 modifica timestamptz not null default now()
);
alter table private.programmazione_opzioni enable row level security;
revoke all on private.programmazione_opzioni from public,anon,authenticated;

create function private.programmazione_modalita(p_company_id uuid,p_config jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg private.programmazione_opzioni;
 admin boolean;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,p_config is not null);
 admin:=coalesce(public.e_amministratore_di(p_company_id) and not public.utente_sola_lettura(p_company_id),false);
 if p_config is not null then
  if not admin then raise insufficient_privilege; end if;
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text,1312));
  select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
  if not coalesce(cfg.disponibile,false) then raise insufficient_privilege; end if;
  if (p_config->>'versione')::integer is distinct from coalesce(cfg.versione,0) then
    raise exception 'Configurazione modificata, ricarica.' using errcode='PT409';
  end if;
  insert into private.programmazione_opzioni as o(company_id,attiva,origine,vista,sinonimi)
  values(p_company_id,(p_config->>'attiva')::boolean,p_config->>'origine',p_config->>'vista',coalesce(p_config->>'alias',''))
  on conflict(company_id) do update set sinonimi=excluded.sinonimi,attiva=excluded.attiva,origine=excluded.origine,vista=excluded.vista,
    versione=o.versione+1,autore=auth.uid(),modifica=now();
 end if;
 select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
 return jsonb_build_object('disponibile',coalesce(cfg.disponibile,false),'ai',coalesce(cfg.limite_ai>0,false),'alias',coalesce(cfg.sinonimi,''),'attiva',coalesce(cfg.attiva and cfg.disponibile,false),'origine',coalesce(cfg.origine,'automatica'),
   'vista',coalesce(cfg.vista,'lavagna'),'versione',coalesce(cfg.versione,0),'admin',admin);
end $$;
create function public.programmazione_modalita(p_company_id uuid,p_config jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$
 select private.programmazione_modalita(p_company_id,p_config)
$$;
revoke all on function private.programmazione_modalita(uuid,jsonb), public.programmazione_modalita(uuid,jsonb) from public,anon;
grant execute on function private.programmazione_modalita(uuid,jsonb), public.programmazione_modalita(uuid,jsonb) to authenticated;

-- Revisioni personali append-only. I testi non sono visibili agli altri pianificatori.
create table private.programmazione_appunti (
 company_id uuid not null references public.companies(id),
 autore uuid not null,
 giorno date not null,
 versione integer not null,
 testo text not null check(length(testo)<=16000),
 modifica timestamptz not null default now(),
 primary key(company_id,autore,giorno,versione)
);
alter table private.programmazione_appunti enable row level security;
revoke all on private.programmazione_appunti from public,anon,authenticated;
create function private.programmazione_nota(p_company_id uuid,p_giorno date,p_testo text default null,p_versione int default null,p_ricerca text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid();
 nota private.programmazione_appunti;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,p_testo is not null);
 if not exists(select 1 from private.programmazione_opzioni where company_id=p_company_id and attiva and disponibile) then raise insufficient_privilege; end if;
 if p_ricerca is not null then
  return (select coalesce(jsonb_agg(to_jsonb(r)),'[]') from (
   select giorno,versione,modifica,left(testo,100) as estratto from private.programmazione_appunti
   where company_id=p_company_id and autore=u and
   (case when p_ricerca='' then giorno=p_giorno else strpos(lower(testo),lower(p_ricerca))>0 end)
   order by giorno desc,versione desc limit 30
  )r);
 end if;
 if p_testo is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||u::text|| (p_giorno-date '2000-01-01')::text,1313));
 end if;
 select * into nota from private.programmazione_appunti
 where company_id=p_company_id and autore=u and giorno=p_giorno
 and (p_testo is not null or p_versione is null or versione=p_versione)
 order by versione desc limit 1;
 if p_testo is not null and nota.testo is distinct from p_testo then
  if p_versione is distinct from coalesce(nota.versione,0) then
    raise exception 'Nota cambiata in un’altra sessione.' using errcode='PT409';
  end if;
  insert into private.programmazione_appunti(company_id,autore,giorno,versione,testo)
  values(p_company_id,u,p_giorno,coalesce(nota.versione,0)+1,p_testo) returning * into nota;
 end if;
 return jsonb_build_object('testo',coalesce(nota.testo,''),'versione',coalesce(nota.versione,0));
end $$;
create function public.programmazione_nota(p_company_id uuid,p_giorno date,p_testo text default null,p_versione int default null,p_ricerca text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select private.programmazione_nota(p_company_id,p_giorno,p_testo,p_versione,p_ricerca)
$$;
revoke all on function private.programmazione_nota(uuid,date,text,int,text), public.programmazione_nota(uuid,date,text,int,text) from public,anon;
grant execute on function private.programmazione_nota(uuid,date,text,int,text), public.programmazione_nota(uuid,date,text,int,text) to authenticated;

-- Interruttore piattaforma separato dall'adesione dell'azienda.
create function private.programmazione_monitor(p_company_id uuid,p_opzioni jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 cfg private.programmazione_opzioni;
 oggi date := (now() at time zone 'Europe/Rome')::date;
begin
 if auth.uid() is null or not coalesce(public.is_super_admin() and not public.utente_bloccato(),false) then raise insufficient_privilege; end if;
 if p_opzioni is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text,1312));
  select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
  if (p_opzioni->>'versione')::int is distinct from coalesce(cfg.versione,0) then raise exception 'Ricarica le impostazioni' using errcode='PT409'; end if;
  insert into private.programmazione_opzioni as o(company_id,origine,vista,disponibile,limite_ai)
  values(p_company_id,'automatica','lavagna',(p_opzioni->>'disponibile')::boolean,(p_opzioni->>'limite')::int)
  on conflict(company_id) do update set disponibile=excluded.disponibile,limite_ai=excluded.limite_ai,versione=o.versione+1,autore=auth.uid(),modifica=now();
 end if;
 select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
 return jsonb_build_object('versione',coalesce(cfg.versione,0),'disponibile',coalesce(cfg.disponibile,false),
 'limite',coalesce(cfg.limite_ai,0),'richieste',case when cfg.data_ai=oggi then cfg.richieste else 0 end,
 'modalita',case when cfg.attiva and cfg.disponibile then cfg.origine||' / '||cfg.vista else 'Standard' end,
 'giorni',(select count(*) from public.programmazione_giornate where company_id=p_company_id and giorno between oggi-29 and oggi),
 'cantieri',(select count(distinct i.order_id) from public.programmazione_interventi i join public.programmazione_giornate g on g.id=i.giornata_id where g.company_id=p_company_id and g.giorno between oggi-29 and oggi),
 'note',(select count(distinct (autore,giorno)) from private.programmazione_appunti where company_id=p_company_id and giorno between oggi-29 and oggi));
end $$;
create function public.programmazione_monitor(p_company_id uuid,p_opzioni jsonb default null)
returns jsonb language sql security invoker set search_path='' as $$select private.programmazione_monitor(p_company_id,p_opzioni)$$;
create function private.programmazione_quota(p_company_id uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare oggi date:=(now() at time zone 'Europe/Rome')::date;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 update private.programmazione_opzioni set data_ai=oggi,richieste=case when data_ai=oggi then richieste+1 else 1 end
 where company_id=p_company_id and disponibile and attiva and limite_ai>0 and (data_ai is distinct from oggi or richieste<limite_ai);
 return found;
end $$;
create function public.programmazione_quota(p_company_id uuid)
returns boolean language sql security invoker set search_path='' as $$select private.programmazione_quota(p_company_id)$$;
revoke all on function private.programmazione_monitor(uuid,jsonb),public.programmazione_monitor(uuid,jsonb),private.programmazione_quota(uuid),public.programmazione_quota(uuid) from public,anon;
grant execute on function private.programmazione_monitor(uuid,jsonb),public.programmazione_monitor(uuid,jsonb),private.programmazione_quota(uuid),public.programmazione_quota(uuid) to authenticated;
