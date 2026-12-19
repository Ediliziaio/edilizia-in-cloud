-- Dopo programmazione_incarichi_continuativi. Nessuna riga creata al rilascio.
create table private.programmazione_opzioni (
 company_id uuid primary key references public.companies(id),
 disponibile boolean not null default false,
 limite_ai integer not null default 0 check(limite_ai between 0 and 1000),
 data_ai date, richieste integer not null default 0,
 nascosti jsonb not null default '[]' check(jsonb_typeof(nascosti)='array' and jsonb_array_length(nascosti)<=4 and nascosti <@ '["modelli","storico","riepilogo","suggerimenti"]'::jsonb),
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
  insert into private.programmazione_opzioni as o(company_id,attiva,origine,vista,sinonimi,nascosti)
  values(p_company_id,(p_config->>'attiva')::boolean,p_config->>'origine',p_config->>'vista',coalesce(p_config->>'alias',''),coalesce(p_config->'nascosti',cfg.nascosti,'[]'::jsonb))
  on conflict(company_id) do update set nascosti=excluded.nascosti,sinonimi=excluded.sinonimi,attiva=excluded.attiva,origine=excluded.origine,vista=excluded.vista,
    versione=o.versione+1,autore=auth.uid(),modifica=now();
 end if;
 select * into cfg from private.programmazione_opzioni where company_id=p_company_id;
 return jsonb_build_object('disponibile',coalesce(cfg.disponibile,false),'ai',coalesce(cfg.limite_ai>0,false),'nascosti',coalesce(cfg.nascosti,'[]'::jsonb),'alias',coalesce(cfg.sinonimi,''),'attiva',coalesce(cfg.attiva and cfg.disponibile,false),'origine',coalesce(cfg.origine,'automatica'),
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
 versione_giornata integer, comando boolean not null default false,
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
 return jsonb_build_object('testo',coalesce(nota.testo,''),'versione',coalesce(nota.versione,0),
 'conferma',(select jsonb_build_object('nota',versione,'giornata',versione_giornata,'comando',comando)
 from private.programmazione_appunti where company_id=p_company_id and autore=u and giorno=p_giorno and versione_giornata is not null order by versione desc limit 1));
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

-- Il percorso batch applica le verifiche di ambito anche allo staff senza accesso diretto alle tabelle.
-- Se la revisione della nota è obsoleta, anche il salvataggio viene annullato.
create function private.programmazione_registra_conferma(p_company_id uuid,p_giorno date,p_nota integer,p_versione integer,p_comando boolean,p_interventi jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if not exists(select 1 from private.programmazione_opzioni where company_id=p_company_id and attiva and disponibile) then raise insufficient_privilege; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||u::text|| (p_giorno-date '2000-01-01')::text,1313));
 if exists(
  select from jsonb_array_elements(p_interventi) i
  cross join lateral jsonb_array_elements_text(i->'mezzi') v(id)
  where not exists(select from public.mezzi m where m.id=v.id::uuid and m.company_id=p_company_id and m.deleted_at is null and m.stato='in_servizio')
 ) then raise exception 'Mezzo o attrezzatura non disponibile.' using errcode='22023'; end if;
 update private.programmazione_appunti a set versione_giornata=p_versione,comando=p_comando
 where a.company_id=p_company_id and a.autore=u and a.giorno=p_giorno and a.versione=p_nota
 and p_versione>0 and (a.versione_giornata is null or (not a.comando and not p_comando))
 and not exists(select 1 from private.programmazione_appunti b where b.company_id=p_company_id and b.autore=u and b.giorno=p_giorno and b.versione>p_nota);
 if not found then raise exception 'Nota già applicata o modificata. Ricarica la giornata.' using errcode='PT409'; end if;
end $$;
create function public.programmazione_conferma_nota(p_company_id uuid,p_giorno date,p_nota integer,p_versione integer,p_interventi jsonb,p_comando boolean)
returns integer language plpgsql security invoker set search_path='' as $$
declare nuova integer; esito jsonb;
begin
 if p_versione is null or p_nota is null or p_comando is null or jsonb_typeof(p_interventi) is distinct from 'array' then raise invalid_parameter_value; end if;
 if exists(
   with turni as (
    select n, m.id, nullif(i->>'inizio','')::time dal, nullif(i->>'fine','')::time al
    from jsonb_array_elements(p_interventi) with ordinality r(i,n)
    cross join lateral jsonb_array_elements_text(i->'mezzi') m(id))
   select from turni a join turni b on b.id=a.id and b.n>a.n and a.dal<b.al and b.dal<a.al
 ) then raise exception 'Mezzo o attrezzatura già in uso in questa fascia.' using errcode='22023'; end if;
 esito:=public.programmazione_salva_giorni(p_company_id,
  jsonb_build_array(jsonb_build_object('giorno',p_giorno,'interventi',p_interventi,'parziale',false)),
  jsonb_build_object(p_giorno::text,p_versione),gen_random_uuid());
 nuova:=(esito->'versioni'->>p_giorno::text)::integer;
 if nuova is distinct from p_versione+1 then raise exception 'Versione non confermata.' using errcode='PT409'; end if;
 perform private.programmazione_registra_conferma(p_company_id,p_giorno,p_nota,nuova,p_comando,p_interventi);
 return nuova;
end $$;
revoke all on function private.programmazione_registra_conferma(uuid,date,integer,integer,boolean,jsonb),public.programmazione_conferma_nota(uuid,date,integer,integer,jsonb,boolean) from public,anon;
grant execute on function private.programmazione_registra_conferma(uuid,date,integer,integer,boolean,jsonb),public.programmazione_conferma_nota(uuid,date,integer,integer,jsonb,boolean) to authenticated;

-- Un modello punta a una revisione immutabile. Nessuna seconda copia del testo.
create table private.programmazione_modelli (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null, autore uuid not null, giorno date not null, versione integer not null,
 nome text not null check(length(btrim(nome)) between 1 and 80),
 foreign key(company_id,autore,giorno,versione) references private.programmazione_appunti on delete cascade
);
create unique index programmazione_modelli_nome on private.programmazione_modelli(company_id,autore,lower(nome));
alter table private.programmazione_modelli enable row level security;
revoke all on private.programmazione_modelli from public,anon,authenticated;

create function private.programmazione_modelli(p_company_id uuid,p_nome text,p_giorno date,p_versione int,p_elimina uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid();
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if u is null or not exists(select from private.programmazione_opzioni where company_id=p_company_id and attiva and disponibile) then raise insufficient_privilege; end if;
 if p_elimina is not null and p_nome is not null then raise invalid_parameter_value; end if;
 if p_elimina is not null then
  delete from private.programmazione_modelli where company_id=p_company_id and autore=u and id=p_elimina;
 elsif p_nome is not null then
  perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||u::text,1314));
  if (select count(*) from private.programmazione_modelli where company_id=p_company_id and autore=u)>=50 then raise exception 'Limite di 50 modelli raggiunto.' using errcode='22023'; end if;
  insert into private.programmazione_modelli(company_id,autore,giorno,versione,nome)
   select company_id,autore,giorno,versione,btrim(p_nome) from private.programmazione_appunti
   where company_id=p_company_id and autore=u and giorno=p_giorno and versione=p_versione and btrim(testo)<>'';
  if not found then raise invalid_parameter_value; end if;
 end if;
 return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'nome',nome,'giorno',giorno,'versione',versione) order by nome),'[]')
 from private.programmazione_modelli where company_id=p_company_id and autore=u);
end $$;
create function public.programmazione_modelli(p_company_id uuid,p_nome text default null,p_giorno date default null,p_versione int default null,p_elimina uuid default null)
returns jsonb language sql security invoker set search_path='' as $$select private.programmazione_modelli(p_company_id,p_nome,p_giorno,p_versione,p_elimina)$$;
revoke all on function private.programmazione_modelli(uuid,text,date,int,uuid),public.programmazione_modelli(uuid,text,date,int,uuid) from public,anon;
grant execute on function private.programmazione_modelli(uuid,text,date,int,uuid),public.programmazione_modelli(uuid,text,date,int,uuid) to authenticated;

-- Il controllo della sorgente e la copia sono nella stessa transazione.
create function private.programmazione_verifica_origine(p_company_id uuid,p_origine date,p_revisione integer,p_nota integer)
returns void language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); sorgente uuid;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if u is null or not exists(select from private.programmazione_opzioni where company_id=p_company_id and attiva and disponibile) then raise insufficient_privilege; end if;
 select id into sorgente from public.programmazione_giornate where company_id=p_company_id and giorno=p_origine and versione=p_revisione for share;
 perform pg_advisory_xact_lock(hashtextextended(p_company_id::text||u::text|| (p_origine-date '2000-01-01')::text,1313));
 if sorgente is null or p_nota is null or p_nota is distinct from (select max(versione) from private.programmazione_appunti where company_id=p_company_id and autore=u and giorno=p_origine) then
  raise exception 'Origine o nota modificata. Ricarica prima di ripetere.' using errcode='PT409';
 end if;
end $$;
create function public.programmazione_ripeti_nota(p_company_id uuid,p_giornate jsonb,p_versioni jsonb,p_richiesta uuid,p_origine date,p_revisione integer,p_nota integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if exists(select from jsonb_array_elements(p_giornate) g where (g->>'giorno')::date not between p_origine+1 and p_origine+90 or p_versioni->>(g->>'giorno') is distinct from '0') then raise invalid_parameter_value; end if;
 perform private.programmazione_verifica_origine(p_company_id,p_origine,p_revisione,p_nota);
 if exists(select from jsonb_array_elements(p_giornate) g cross join lateral jsonb_array_elements(g->'interventi') i cross join lateral jsonb_array_elements_text(i->'mezzi') v(id)
  where not exists(select from public.mezzi m where m.id=v.id::uuid and m.company_id=p_company_id and m.deleted_at is null and m.stato='in_servizio'))
 then raise exception 'Mezzo non disponibile per la copia.' using errcode='22023'; end if;
 return public.programmazione_salva_giorni(p_company_id,p_giornate,p_versioni,p_richiesta);
end $$;
revoke all on function private.programmazione_verifica_origine(uuid,date,integer,integer),public.programmazione_ripeti_nota(uuid,jsonb,jsonb,uuid,date,integer,integer) from public,anon;
grant execute on function private.programmazione_verifica_origine(uuid,date,integer,integer),public.programmazione_ripeti_nota(uuid,jsonb,jsonb,uuid,date,integer,integer) to authenticated;

-- Per lo staff con ambito commerciale attivo, la lettura invoker non può
-- interrogare le tabelle RPC-only. Si applicano i controlli del batch alla
-- giornata intera e si restituiscono solo profili visibili al pianificatore.
create function private.programmazione_lettura_operativa(p_company_id uuid,p_giorno date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare controllo jsonb; dati jsonb;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if p_giorno is null or not exists(select from private.programmazione_opzioni where company_id=p_company_id and disponibile and attiva) then raise insufficient_privilege; end if;
 controllo:=public.programmazione_verifica_giorni(p_company_id,jsonb_build_array(jsonb_build_object('giorno',p_giorno,'interventi','[]'::jsonb)));
 if controllo->'precedenti'->p_giorno::text is null then raise insufficient_privilege; end if;
 dati:=private.programmazione_leggi_nativa(p_company_id,p_giorno);
 if exists(select from public.programmazione_giornate g join public.programmazione_interventi i on i.giornata_id=g.id
  join public.programmazione_persone pp on pp.intervento_id=i.id left join public.hr_profili h on h.id=pp.hr_profilo_id and h.company_id=p_company_id
  where g.company_id=p_company_id and g.giorno=p_giorno and (pp.company_id<>p_company_id or h.id is null or public.commercial_ancestor_access(p_company_id,to_jsonb(h),'view') is not true))
 then raise insufficient_privilege; end if;
 return dati || jsonb_build_object('letturaVerificata',true,'utenti',coalesce((
  select jsonb_object_agg(h.id,h.user_id) from public.hr_profili h where h.company_id=p_company_id and h.user_id is not null and coalesce(h.attivo,true)
   and public.commercial_ancestor_access(p_company_id,to_jsonb(h),'view') is true),'{}'::jsonb));
end $$;
create function public.programmazione_lettura_operativa(p_company_id uuid,p_giorno date)
returns jsonb language sql stable security invoker set search_path='' as $$select private.programmazione_lettura_operativa(p_company_id,p_giorno)$$;
revoke all on function private.programmazione_lettura_operativa(uuid,date),public.programmazione_lettura_operativa(uuid,date) from public,anon;
grant execute on function private.programmazione_lettura_operativa(uuid,date),public.programmazione_lettura_operativa(uuid,date) to authenticated;

-- Rilettura nella transazione di pubblicazione: la disponibilità può cambiare dopo l'anteprima.
create function private.programmazione_verifica_pubblicazione(p_company_id uuid,p_giorno date,p_versione integer)
returns void language plpgsql security definer set search_path='' as $$
declare g record; esito jsonb; righe jsonb;
begin
 perform private.programmazione_incarichi_autorizza(p_company_id,true);
 if not exists(select from private.programmazione_opzioni where company_id=p_company_id and attiva and disponibile) then raise insufficient_privilege; end if;
 select * into g from public.programmazione_giornate where company_id=p_company_id and giorno=p_giorno for update;
 if g.id is null or p_versione is distinct from g.versione then raise exception 'La giornata è cambiata.' using errcode='PT409'; end if;
 righe:=private.programmazione_leggi_nativa(p_company_id,p_giorno)->'interventi';
 esito:=public.programmazione_verifica_giorni(p_company_id,jsonb_build_array(jsonb_build_object('giorno',p_giorno,'interventi',righe)));
 if jsonb_typeof(esito->'problemi') is distinct from 'array' or exists(select from jsonb_array_elements(esito->'problemi') p where (p->>'bloccante')::boolean)
 then raise exception 'Disponibilità cambiata. Verifica gli interventi.' using errcode='22023'; end if;
 if exists(select from public.programmazione_interventi i join public.programmazione_mezzi pm on pm.intervento_id=i.id
 left join public.mezzi m on m.id=pm.mezzo_id and m.company_id=p_company_id and m.deleted_at is null and m.stato='in_servizio'
 where i.giornata_id=g.id and m.id is null)
 then raise exception 'Un mezzo non è più in servizio.' using errcode='22023'; end if;
 if exists(select from public.programmazione_interventi i join public.programmazione_mezzi a on a.intervento_id=i.id
 join public.programmazione_mezzi b on b.mezzo_id=a.mezzo_id and b.intervento_id>a.intervento_id
 join public.programmazione_interventi j on j.id=b.intervento_id and j.giornata_id=i.giornata_id
 where i.giornata_id=g.id and i.inizio<j.fine and j.inizio<i.fine)
 then raise exception 'Un mezzo ha orari sovrapposti.' using errcode='22023'; end if;
end $$;
create function public.programmazione_pubblica_operativa(p_company_id uuid,p_giorno date,p_versione integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.programmazione_verifica_pubblicazione(p_company_id,p_giorno,p_versione);
 return public.programmazione_pubblica(p_company_id,p_giorno,p_versione);
end $$;
revoke all on function private.programmazione_verifica_pubblicazione(uuid,date,integer),public.programmazione_pubblica_operativa(uuid,date,integer) from public,anon;
grant execute on function private.programmazione_verifica_pubblicazione(uuid,date,integer),public.programmazione_pubblica_operativa(uuid,date,integer) to authenticated;

-- Modifica compatta di una nota personale già salvata. Lo storico resta completo.
create function public.programmazione_delta_nota(p_company_id uuid,p_giorno date,p_versione integer,p_inizio integer,p_elimina integer,p_inserisci text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare corrente jsonb; testo text; nuovo text;
begin
 corrente:=private.programmazione_nota(p_company_id,p_giorno);
 if p_versione is null or p_versione<=0 or (corrente->>'versione')::integer is distinct from p_versione then
  raise exception 'La nota è cambiata.' using errcode='PT409';
 end if;
 testo:=corrente->>'testo';
 if p_inizio is null or p_elimina is null or p_inserisci is null or length(p_inserisci)>16000 or
  p_inizio not between 0 and length(testo) or p_elimina not between 0 and length(testo)-p_inizio then raise invalid_parameter_value; end if;
 nuovo:=overlay(testo placing p_inserisci from p_inizio+1 for p_elimina);
 return private.programmazione_nota(p_company_id,p_giorno,nuovo,p_versione)-'testo';
end $$;
revoke all on function public.programmazione_delta_nota(uuid,date,integer,integer,integer,text) from public,anon;
grant execute on function public.programmazione_delta_nota(uuid,date,integer,integer,integer,text) to authenticated;
