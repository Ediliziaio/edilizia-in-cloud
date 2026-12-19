-- Compatibilità con i client precedenti. Nessuna riga necessaria al primo accesso.
alter table private.programmazione_opzioni alter column disponibile set default true;
update private.programmazione_opzioni set disponibile=true, attiva=false
where not disponibile;
alter table private.programmazione_opzioni add constraint personalizzazione_libera check (disponibile);

create or replace function private.programmazione_modalita(p_company_id uuid,p_config jsonb default null)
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
  if (p_config->>'versione')::integer is distinct from coalesce(cfg.versione,0) then
    raise exception 'Configurazione modificata, ricarica.' using errcode='PT409';
  end if;
  insert into private.programmazione_opzioni as o(company_id,attiva,origine,vista,sinonimi,nascosti)
  values(p_company_id,(p_config->>'attiva')::boolean,p_config->>'origine',p_config->>'vista',coalesce(p_config->>'alias',''),coalesce(p_config->'nascosti',cfg.nascosti,'[]'::jsonb))
  on conflict(company_id) do update set nascosti=excluded.nascosti,sinonimi=excluded.sinonimi,attiva=excluded.attiva,origine=excluded.origine,vista=excluded.vista,
    versione=o.versione+1,autore=auth.uid(),modifica=now();
 end if;
 select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
 return jsonb_build_object('disponibile',true,'ai',coalesce(cfg.limite_ai>0,false),'nascosti',coalesce(cfg.nascosti,'[]'::jsonb),'alias',coalesce(cfg.sinonimi,''),'attiva',coalesce(cfg.attiva,false),'origine',coalesce(cfg.origine,'automatica'),
   'vista',coalesce(cfg.vista,'lavagna'),'versione',coalesce(cfg.versione,0),'admin',admin);
end $$;

create or replace function private.programmazione_monitor(p_company_id uuid,p_opzioni jsonb default null)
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
  insert into private.programmazione_opzioni as o(company_id,origine,vista,limite_ai)
  values(p_company_id,'automatica','lavagna',(p_opzioni->>'limite')::int)
  on conflict(company_id) do update set limite_ai=excluded.limite_ai,versione=o.versione+1,autore=auth.uid(),modifica=now();
 end if;
 select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
 return jsonb_build_object('versione',coalesce(cfg.versione,0),'disponibile',true,
 'limite',coalesce(cfg.limite_ai,0),'richieste',case when cfg.data_ai=oggi then cfg.richieste else 0 end,
 'modalita',case when cfg.attiva then cfg.origine||' / '||cfg.vista else 'Standard' end,
 'giorni',(select count(*) from public.programmazione_giornate where company_id=p_company_id and giorno between oggi-29 and oggi),
 'cantieri',(select count(distinct i.order_id) from public.programmazione_interventi i join public.programmazione_giornate g on g.id=i.giornata_id where g.company_id=p_company_id and g.giorno between oggi-29 and oggi),
 'note',(select count(distinct (autore,giorno)) from private.programmazione_appunti where company_id=p_company_id and giorno between oggi-29 and oggi));
end $$;
