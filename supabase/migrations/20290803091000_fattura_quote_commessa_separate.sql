-- Quote economiche esplicite distinte dai collegamenti documentali/PA.
-- Nessun dato storico viene interpretato o ripartito automaticamente.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create schema if not exists private;
create table if not exists private.fattura_commessa_quote (
  company_id uuid not null,
  fattura_id uuid not null references public.documenti_fiscali(id) on delete cascade,
  ordine_id uuid not null references public.orders(id) on delete restrict,
  importo numeric(18,2) not null check (importo > 0),
  primary key (fattura_id, ordine_id)
);
create index if not exists fattura_commessa_quote_ordine_idx on private.fattura_commessa_quote (company_id,ordine_id,fattura_id);
alter table private.fattura_commessa_quote enable row level security;
revoke all on private.fattura_commessa_quote from public, anon, authenticated;

-- Il marcatore distingue quote mai definite da ripartizione confermata vuota.
create table if not exists private.fattura_commessa_ripartizioni (
  company_id uuid not null,
  fattura_id uuid primary key references public.documenti_fiscali(id) on delete cascade,
  confermata_at timestamptz not null default pg_catalog.now(),
  confermata_da uuid
);
alter table private.fattura_commessa_ripartizioni enable row level security;
revoke all on private.fattura_commessa_ripartizioni from public, anon, authenticated;
-- Solo per reinstallazione/idempotenza di un laboratorio che ha già quote.
insert into private.fattura_commessa_ripartizioni(company_id,fattura_id)
 select distinct q.company_id,q.fattura_id from private.fattura_commessa_quote q
 on conflict(fattura_id) do nothing;

-- I vecchi riferimenti PA e le nuove quote condividono il lock del documento:
-- nessun riferimento cambiato durante il salvataggio sfugge al controllo versione.
create or replace function private.fattura_quote_blocca_documento()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  for v_id in
    select distinct x.id from (values
      (case when tg_op <> 'INSERT' then old.fattura_id else null end),
      (case when tg_op <> 'DELETE' then new.fattura_id else null end)
    ) x(id) where x.id is not null order by x.id
  loop
    perform 1 from public.documenti_fiscali d where d.id = v_id for update;
  end loop;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
revoke all on function private.fattura_quote_blocca_documento() from public, anon, authenticated;
drop trigger if exists fattura_quote_blocca_documento on public.fattura_ordine;
create trigger fattura_quote_blocca_documento before insert or update or delete
  on public.fattura_ordine for each row execute function private.fattura_quote_blocca_documento();

create or replace function private.fattura_quote_versione(p_company uuid,p_fattura uuid)
returns text language sql volatile security definer set search_path = '' as $$
 select pg_catalog.md5(pg_catalog.jsonb_build_object(
   'documento',pg_catalog.jsonb_build_array(d.id,d.company_id,d.ordine_id,d.tipo,d.stato,d.totale_documento,d.totale_da_pagare,d.updated_at),
   'configurata',exists(select 1 from private.fattura_commessa_ripartizioni x where x.fattura_id=d.id and x.company_id=d.company_id),
   'riferimenti',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(f.ordine_id,f.importo_associato) order by f.ordine_id)
     from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id),'[]'::jsonb),
   'quote',coalesce((select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_array(q.ordine_id,q.importo) order by q.ordine_id)
     from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id),'[]'::jsonb)
 )::text)
 from public.documenti_fiscali d where d.company_id=p_company and d.id=p_fattura and d.deleted_at is null
$$;
revoke all on function private.fattura_quote_versione(uuid,uuid) from public, anon, authenticated;

-- Snapshot completo riservato a chi può gestire la fatturazione e vede ogni
-- commessa associata; non rivela commesse nascoste neanche tramite conteggi.
create or replace function public.fattura_quote_leggi(p_company uuid,p_fattura uuid)
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
declare d public.documenti_fiscali%rowtype; risultato jsonb;
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or public.user_can_access_company(p_company) is not true
    or public.puo_gestire_documento_fiscale(p_company,'fattura') is not true then
   raise exception 'Fattura non disponibile' using errcode='42501';
 end if;
 select * into d from public.documenti_fiscali x where x.id=p_fattura and x.company_id=p_company and x.deleted_at is null for share;
 if not found then raise exception 'Fattura non disponibile' using errcode='42501'; end if;
 if exists(select 1 from (
   select d.ordine_id as id union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=p_fattura
   union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_fattura
 ) x where x.id is not null and (private.office_visible_order(x.id) is not true
    or private.fattura_commessa_commerciale_visibile(p_company,x.id) is not true)) then
   raise exception 'Ripartizione non disponibile per i permessi delle commesse' using errcode='42501';
 end if;
 select pg_catalog.jsonb_build_object('versione',private.fattura_quote_versione(p_company,p_fattura),
  'totale',case when d.totale_documento is null then null else pg_catalog.abs(d.totale_documento) end,
  'configurata',exists(select 1 from private.fattura_commessa_ripartizioni x where x.fattura_id=d.id and x.company_id=d.company_id),
  'quote',coalesce(pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('ordine_id',q.ordine_id,'importo',q.importo) order by q.ordine_id)
    filter(where q.ordine_id is not null),'[]'::jsonb)) into risultato
 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_fattura;
 return risultato;
end $$;
revoke all on function public.fattura_quote_leggi(uuid,uuid) from public,anon;
grant execute on function public.fattura_quote_leggi(uuid,uuid) to authenticated;

create or replace function public.fattura_quote_salva(p_company uuid,p_fattura uuid,p_versione text,p_quote jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare d public.documenti_fiscali%rowtype; elemento jsonb; v_ordine uuid; v_importo numeric; v_somma numeric:=0; v_ids uuid[]:='{}';
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or public.user_can_access_company(p_company) is not true
    or public.puo_gestire_documento_fiscale(p_company,'fattura') is not true then
   raise exception 'Fattura non disponibile' using errcode='42501';
 end if;
 select * into d from public.documenti_fiscali x where x.id=p_fattura and x.company_id=p_company and x.deleted_at is null for update;
 if not found then raise exception 'Fattura non disponibile' using errcode='42501'; end if;
 if coalesce(d.tipo::text,'') not in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','nota_credito','invoice','debit_note','credit_note','TD01','TD02','TD03','TD04','TD05','TD06','TD07','TD08','TD09','TD24','TD25')
   or d.stato in ('annullata','annullato','stornata','deleted','canceled','cancelled','void')
   or d.totale_documento is null or not (pg_catalog.abs(d.totale_documento)>0) then
   raise exception 'Serve una fattura valida con totale documento definito' using errcode='22023';
 end if;
 -- Anche i vecchi riferimenti devono essere visibili prima di consentire un cambiamento.
 perform public.fattura_quote_leggi(p_company,p_fattura);
 if p_versione is null or p_versione is distinct from private.fattura_quote_versione(p_company,p_fattura) then
   raise exception 'La fattura o i collegamenti sono cambiati: ricarica prima di salvare' using errcode='PT409';
 end if;
 if pg_catalog.jsonb_typeof(p_quote) is distinct from 'array' or pg_catalog.jsonb_array_length(p_quote) not between 0 and 200 then
   raise exception 'Ripartizione non valida' using errcode='22023';
 end if;
 for elemento in select value from pg_catalog.jsonb_array_elements(p_quote) order by value->>'ordine_id' loop
   if pg_catalog.jsonb_typeof(elemento) is distinct from 'object'
      or coalesce(elemento->>'ordine_id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or pg_catalog.jsonb_typeof(elemento->'importo') is distinct from 'number'
      or (elemento->>'importo') !~ '^[0-9]+(\.[0-9]{1,2})?$' then
     raise exception 'Quota non valida' using errcode='22023';
   end if;
   v_ordine:=(elemento->>'ordine_id')::uuid; v_importo:=(elemento->>'importo')::numeric;
   if v_ordine=any(v_ids) then raise exception 'Commessa presente più volte' using errcode='23505'; end if;
   if v_importo<=0 or v_importo>pg_catalog.abs(d.totale_documento) then raise exception 'Importo della quota non valido' using errcode='22023'; end if;
   -- Blocca il cestino concorrente: una commessa non può essere archiviata
   -- tra la verifica e l'inserimento della sua quota economica.
   perform 1 from public.orders o where o.id=v_ordine and o.company_id=p_company and o.deleted_at is null and private.office_visible_order(o.id)
    and private.fattura_commessa_commerciale_visibile(p_company,o.id) for share;
   if not found then
     raise exception 'Commessa non disponibile' using errcode='42501';
   end if;
   v_ids:=pg_catalog.array_append(v_ids,v_ordine); v_somma:=v_somma+v_importo;
 end loop;
 if v_somma>pg_catalog.abs(d.totale_documento) then raise exception 'Le quote superano il totale della fattura' using errcode='23514'; end if;
 if exists(select 1 from public.lp_certificati_pagamento cp where cp.company_id=p_company and cp.documento_fiscale_id=p_fattura
   and (pg_catalog.cardinality(v_ids)<>1 or cp.order_id<>v_ids[1] or v_somma<>pg_catalog.abs(d.totale_documento))) then
   raise exception 'La fattura è collegata a un certificato: occorre attribuirla interamente alla sua commessa' using errcode='23514';
 end if;
 if exists(select 1 from public.order_installments r join public.orders o on o.id=r.order_id and o.company_id=p_company
   where r.documento_fiscale_id=p_fattura and (pg_catalog.cardinality(v_ids)<>1 or r.order_id<>v_ids[1] or v_somma<>pg_catalog.abs(d.totale_documento))) then
   raise exception 'La fattura è collegata a una rata: occorre attribuirla interamente alla sua commessa' using errcode='23514';
 end if;
 insert into private.fattura_commessa_ripartizioni(company_id,fattura_id,confermata_at,confermata_da) values(p_company,p_fattura,pg_catalog.now(),auth.uid())
 on conflict(fattura_id) do update set confermata_at=excluded.confermata_at,confermata_da=excluded.confermata_da where private.fattura_commessa_ripartizioni.company_id=p_company;
 delete from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_fattura;
 insert into private.fattura_commessa_quote(company_id,fattura_id,ordine_id,importo)
 select p_company,p_fattura,(x->>'ordine_id')::uuid,(x->>'importo')::numeric from pg_catalog.jsonb_array_elements(p_quote) x;
 return public.fattura_quote_leggi(p_company,p_fattura);
end $$;
revoke all on function public.fattura_quote_salva(uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.fattura_quote_salva(uuid,uuid,text,jsonb) to authenticated;

-- Non permettere che il documento sia rimpicciolito sotto quote già confermate.
create or replace function private.fattura_quote_controlla_totale()
returns trigger language plpgsql security definer set search_path='' as $$
declare somma numeric;
begin
 select coalesce(pg_catalog.sum(q.importo),0) into somma from private.fattura_commessa_quote q where q.fattura_id=old.id and q.company_id=old.company_id;
 if somma>0 and (new.company_id is distinct from old.company_id or new.totale_documento is null or pg_catalog.abs(new.totale_documento)<somma) then
   raise exception 'Modifica prima la ripartizione: le quote supererebbero il totale della fattura' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function private.fattura_quote_controlla_totale() from public,anon,authenticated;
drop trigger if exists fattura_quote_controlla_totale on public.documenti_fiscali;
create trigger fattura_quote_controlla_totale before update of totale_documento,company_id on public.documenti_fiscali
 for each row execute function private.fattura_quote_controlla_totale();

-- Restituisce esclusivamente lo stato della commessa richiesta. Non espone le
-- altre commesse: servono internamente soltanto per riconoscere l'ambiguità.
create or replace function private.fattura_quote_per_commessa_dati(p_company uuid,p_ordine uuid,p_fattura uuid)
returns table(fattura_id uuid,stato text,importo numeric)
language sql stable security definer set search_path='' as $$
with documenti as (
   select d.* from public.documenti_fiscali d
    where d.company_id=p_company and d.deleted_at is null and (p_fattura is null or d.id=p_fattura) and (
      d.ordine_id=p_ordine
      or exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id and f.ordine_id=p_ordine)
      or exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id and q.ordine_id=p_ordine)
    )
 ), numeri as (
  select d.*,
   (select count(*) from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id) as n_quote,
   exists(select 1 from private.fattura_commessa_ripartizioni r where r.company_id=p_company and r.fattura_id=d.id) as configurata,
   (select q.importo from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id and q.ordine_id=p_ordine) as quota,
   (select count(distinct x.ordine_id) from (
     select d.ordine_id as ordine_id where d.ordine_id is not null
     union all select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id
   ) x) as n_legacy,
   (select count(*) from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id and (f.importo_associato is null or f.importo_associato<=0)) as n_incerte,
   (select count(*) from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id) as n_righe,
   (select pg_catalog.sum(f.importo_associato) from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id) as somma_legacy,
   (select f.importo_associato from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id and f.ordine_id=p_ordine limit 1) as quota_legacy,
   (d.ordine_id is null or exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id and f.ordine_id=d.ordine_id)) as diretta_in_legacy
  from documenti d
 ), stati as (
  select n.id,
   case
    when coalesce(n.tipo::text,'') not in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','nota_credito','invoice','debit_note','credit_note','TD01','TD02','TD03','TD04','TD05','TD06','TD07','TD08','TD09','TD24','TD25') then 'riferimento'
    when n.configurata and n.quota is not null then 'quota'
    when n.configurata then 'riferimento'
    when n.totale_documento is null then 'da_verificare'
    when n.n_legacy=1 and n.quota_legacy is null and n.ordine_id=p_ordine then 'intera'
    when pg_catalog.abs(n.totale_documento)<=0 then 'da_verificare'
    when n.n_legacy=1 and n.quota_legacy>0 and n.quota_legacy<=pg_catalog.abs(n.totale_documento) then 'quota'
    when n.n_legacy>1 and n.n_incerte=0 and n.n_righe=n.n_legacy and n.diretta_in_legacy and n.somma_legacy<=pg_catalog.abs(n.totale_documento) and n.quota_legacy>0 then 'quota'
    else 'da_verificare' end as esito,
   case when n.configurata then n.quota else n.quota_legacy end as valore
  from numeri n
 )
 select s.id,s.esito,case when s.esito='quota' then s.valore else null end from stati s;
$$;
revoke all on function private.fattura_quote_per_commessa_dati(uuid,uuid,uuid) from public,anon,authenticated;

-- Helper interno per le funzioni economiche già autorizzate dal chiamante.
create or replace function private.fattura_quota_stato(p_company uuid,p_fattura uuid,p_ordine uuid)
returns table(stato text,importo numeric)
language sql stable security definer set search_path='' as $$
 select q.stato,q.importo from private.fattura_quote_per_commessa_dati(p_company,p_ordine,p_fattura) q
$$;
revoke all on function private.fattura_quota_stato(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function public.fattura_quote_per_commessa(p_company uuid,p_ordine uuid)
returns table(fattura_id uuid,stato text,importo numeric)
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno()
    or public.user_can_access_company(p_company) is not true
    or not exists(select 1 from public.orders o where o.id=p_ordine and o.company_id=p_company and o.deleted_at is null and private.office_visible_order(o.id)
      and private.fattura_commessa_commerciale_visibile(p_company,o.id))
    or not (coalesce((private.office_order_rights(p_ordine)->>'amounts')::boolean,false)
      or public.puo_gestire_documento_fiscale(p_company,'fattura')) then
   raise exception 'Commessa non disponibile' using errcode='42501';
 end if;
 return query select q.fattura_id,q.stato,q.importo from private.fattura_quote_per_commessa_dati(p_company,p_ordine,null) q;
end $$;
revoke all on function public.fattura_quote_per_commessa(uuid,uuid) from public,anon;
grant execute on function public.fattura_quote_per_commessa(uuid,uuid) to authenticated;

-- I client precedenti possono continuare a scrivere riferimenti PA senza importo.
-- Non possono invece sovrascrivere o aggiungere quote economiche legacy quando
-- esiste una ripartizione esplicita, né creare quote che superano il documento.
create or replace function private.fattura_quote_blocca_legacy()
returns trigger language plpgsql security definer set search_path='' as $$
declare d public.documenti_fiscali%rowtype; somma numeric;
begin
 if tg_op='UPDATE' and new.importo_associato is not distinct from old.importo_associato and new.fattura_id is not distinct from old.fattura_id then return new; end if;
 if new.importo_associato is null then return new; end if;
 select * into d from public.documenti_fiscali x where x.id=new.fattura_id and x.company_id=new.company_id;
 if not found then raise exception 'Fattura non disponibile' using errcode='23503'; end if;
 if coalesce(d.tipo::text,'') not in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','nota_credito','invoice','debit_note','credit_note','TD01','TD02','TD03','TD04','TD05','TD06','TD07','TD08','TD09','TD24','TD25') then return new; end if;
 if exists(select 1 from private.fattura_commessa_ripartizioni q where q.company_id=new.company_id and q.fattura_id=new.fattura_id) then
   raise exception 'Modifica le quote dalla ripartizione della fattura' using errcode='23514';
 end if;
 if new.importo_associato<=0 or new.importo_associato<>pg_catalog.round(new.importo_associato,2) then
   raise exception 'Quota non valida' using errcode='22023';
 end if;
 select coalesce(pg_catalog.sum(f.importo_associato),0) into somma from public.fattura_ordine f
  where f.company_id=new.company_id and f.fattura_id=new.fattura_id and (tg_op='INSERT' or f.id is distinct from old.id);
 if d.totale_documento is null or somma+new.importo_associato>pg_catalog.abs(d.totale_documento) then
   raise exception 'Le quote superano il totale della fattura' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function private.fattura_quote_blocca_legacy() from public,anon,authenticated;
drop trigger if exists fattura_quote_blocca_legacy on public.fattura_ordine;
-- Naming: blocca_documento comes first alphabetically and acquires the lock.
create trigger fattura_quote_blocca_legacy before insert or update of importo_associato,fattura_id,company_id on public.fattura_ordine
 for each row execute function private.fattura_quote_blocca_legacy();

-- I certificati esistenti non vengono riscritti. Nuovi collegamenti possono
-- usare solo una fattura intera e certa della commessa del certificato.
create or replace function private.fattura_quota_certificato()
returns trigger language plpgsql security definer set search_path='' as $$
declare s text; q numeric; totale numeric;
begin
 if new.documento_fiscale_id is null or (tg_op='UPDATE' and new.documento_fiscale_id is not distinct from old.documento_fiscale_id and new.order_id is not distinct from old.order_id and new.company_id is not distinct from old.company_id) then return new; end if;
 -- Il lock coordina il collegamento con salvataggi concorrenti di quote e PA.
 select pg_catalog.abs(d.totale_documento) into totale from public.documenti_fiscali d
  where d.id=new.documento_fiscale_id and d.company_id=new.company_id and d.deleted_at is null for update;
 if not found or totale is null or totale<=0 then raise exception 'Fattura non disponibile per il certificato' using errcode='23514'; end if;
 select x.stato,x.importo into s,q from private.fattura_quota_stato(new.company_id,new.documento_fiscale_id,new.order_id) x;
 if not coalesce(s='intera' or (s='quota' and q=totale),false) then
   raise exception 'Collega al certificato solo una fattura interamente attribuita alla sua commessa' using errcode='23514';
 end if;
 return new;
end $$;
revoke all on function private.fattura_quota_certificato() from public,anon,authenticated;
drop trigger if exists fattura_quota_certificato on public.lp_certificati_pagamento;
create trigger fattura_quota_certificato before insert or update of documento_fiscale_id,order_id,company_id on public.lp_certificati_pagamento
 for each row execute function private.fattura_quota_certificato();
