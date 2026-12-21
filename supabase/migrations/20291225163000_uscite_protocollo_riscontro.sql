-- Registro interno separato dall'IVA. Eseguire in una sola transazione.
set local lock_timeout = '3s';
lock table public.company_costs in share row exclusive mode;
create table public.uscite_protocolli (
  company_id uuid not null references public.companies(id) on delete cascade,
  costo uuid not null,
  anno integer not null,
  progressivo bigint not null check (progressivo > 0),
  assegnato_il timestamptz not null default now(),
  primary key (company_id,costo),
  unique (company_id,anno,progressivo)
);
alter table public.uscite_protocolli enable row level security;
revoke all on public.uscite_protocolli from public, anon, authenticated;
grant select on public.uscite_protocolli to authenticated;
create policy lettura_protocollo on public.uscite_protocolli for select to authenticated
using (exists (select 1 from public.company_costs c where c.id=costo and c.company_id=uscite_protocolli.company_id
  and c.senza_fattura and c.annullato_il is null));

-- Non aggiornare i costi storici (trigger pagamenti). La cancellazione non libera numeri.
with storico as (
  select company_id,id,coalesce(documento_data,due_date,(created_at at time zone 'Europe/Rome')::date,current_date) giorno,created_at
  from public.company_costs where senza_fattura and annullato_il is null
)
insert into public.uscite_protocolli(company_id,costo,anno,progressivo)
select company_id,id,extract(year from giorno),
 row_number() over(partition by company_id,extract(year from giorno) order by giorno,created_at,id)
from storico;

create table private.uscite_numeratori (
  azienda uuid references public.companies(id) on delete cascade,
  anno integer, ultimo bigint not null, primary key(azienda,anno)
);
revoke all on private.uscite_numeratori from public,anon,authenticated;
insert into private.uscite_numeratori select company_id,anno,max(progressivo) from public.uscite_protocolli group by 1,2;

create function private.uscita_numera() returns trigger language plpgsql security definer set search_path='' as $$
declare
  a integer := extract(year from coalesce(new.documento_data,new.due_date,(new.created_at at time zone 'Europe/Rome')::date,current_date));
  n bigint;
begin
  if exists(select from public.uscite_protocolli where company_id=new.company_id and costo=new.id) then return new; end if;
  insert into private.uscite_numeratori as z values(new.company_id,a,1)
  on conflict (azienda,anno) do update set ultimo=z.ultimo+1 returning ultimo into n;
  insert into public.uscite_protocolli(company_id,costo,anno,progressivo) values(new.company_id,new.id,a,n);
  return new;
end $$;
revoke all on function private.uscita_numera() from public,anon,authenticated;
create trigger uscita_numera after insert or update of senza_fattura,annullato_il,company_id on public.company_costs
for each row when (new.senza_fattura and new.annullato_il is null) execute function private.uscita_numera();

-- Cartella autonoma USF per commessa generale, senza azzeramento annuale.
-- Una nuova assegnazione cambia solo il progressivo di cartella. I numeri non si riciclano.
alter table public.uscite_protocolli add column cartella text, add column numero_cartella bigint,
 add unique(company_id,cartella,numero_cartella);
create table private.uscite_cartelle(
 azienda uuid references public.companies(id) on delete cascade, cartella text,
 ultimo bigint not null, primary key(azienda,cartella)
);
revoke all on private.uscite_cartelle from public,anon,authenticated;
create function private.uscita_cartella(c public.company_costs) returns text
language sql stable set search_path='' as $$
 with quote as (
   select a->>'order_id' chiave,
     case when coalesce(a->>'importo',a->>'pct') ~ '^[0-9]+([.][0-9]+)?$'
          then coalesce(a->>'importo',a->>'pct')::numeric else 0 end peso
   from jsonb_array_elements(case when jsonb_typeof(c.allocations)='array' then c.allocations else '[]'::jsonb end) a
   union all select c.order_id::text,-1 where c.order_id is not null
 )
 select case when not exists(select from quote) then 'SG' else (
   select coalesce(o.commessa_generale_id,o.id)::text from quote q
   join public.orders o on o.company_id=c.company_id and o.id=case when q.chiave ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then q.chiave::uuid end
   where o.deleted_at is null order by q.peso desc,o.created_at,o.id limit 1
 ) end
$$;
revoke all on function private.uscita_cartella(public.company_costs) from public,anon,authenticated;
with cartelle as materialized (
 select u.company_id,u.costo,u.anno,u.progressivo,private.uscita_cartella(c) chiave
 from public.uscite_protocolli u join public.company_costs c on c.id=u.costo and c.company_id=u.company_id
), numerate as (
 select *,row_number() over(partition by company_id,chiave order by anno,progressivo) n from cartelle where chiave is not null
)
update public.uscite_protocolli u set cartella=n.chiave,numero_cartella=n.n
from numerate n where u.company_id=n.company_id and u.costo=n.costo;
insert into private.uscite_cartelle select company_id,cartella,max(numero_cartella) from public.uscite_protocolli
 where cartella is not null group by 1,2;

create function private.uscita_numera_cartella() returns trigger language plpgsql security definer set search_path='' as $$
declare
 chiave text := private.uscita_cartella(new);
 n bigint;
begin
 if exists(select from public.uscite_protocolli u where u.company_id=new.company_id and u.costo=new.id and u.cartella is not distinct from chiave)
 then return new; end if;
 if chiave is not null then
   insert into private.uscite_cartelle as z values(new.company_id,chiave,1)
   on conflict(azienda,cartella) do update set ultimo=z.ultimo+1 returning ultimo into n;
 end if;
 update public.uscite_protocolli set cartella=chiave,numero_cartella=n where company_id=new.company_id and costo=new.id;
 return new;
end $$;
revoke all on function private.uscita_numera_cartella() from public,anon,authenticated;
create trigger uscita_numera_cartella after insert or update of order_id,allocations,senza_fattura,annullato_il,company_id on public.company_costs
for each row when (new.senza_fattura and new.annullato_il is null) execute function private.uscita_numera_cartella();

-- Lettura condivisa: si può soltanto segnare un costo visibile come aperto.
create table public.uscite_lette(
 company_id uuid references public.companies(id) on delete cascade, costo uuid, primary key(company_id,costo)
);
alter table public.uscite_lette enable row level security;
revoke all on public.uscite_lette from public,anon,authenticated;
grant select,insert on public.uscite_lette to authenticated;
create policy lettura_uscite_lette on public.uscite_lette for select to authenticated using
 (exists(select from public.uscite_protocolli p where p.company_id=uscite_lette.company_id and p.costo=uscite_lette.costo));
create policy segna_uscita_letta on public.uscite_lette for insert to authenticated with check
 (not public.utente_sola_lettura(company_id) and public.user_can_access_company(company_id)
 and exists(select from public.uscite_protocolli p where p.company_id=uscite_lette.company_id and p.costo=uscite_lette.costo));

-- La stessa fonte del dialogo di pagamento. Se mancano i permessi, nessun importo presunto.
create function public.uscita_saldo(p_id uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare d jsonb;
begin
 d:=public.dettaglio_pagamento_costo(p_id);
 return jsonb_build_object('pagato',d->'pagato','residuo',d->'residuo','verifica',d->'da_verificare');
exception when insufficient_privilege then return null;
end $$;
revoke all on function public.uscita_saldo(uuid) from public,anon;
grant execute on function public.uscita_saldo(uuid) to authenticated;

-- Registro append-only. Le modifiche riaprono la verifica. Nessun dato di pagamento
-- viene riscritto dal controllo o dall'approvazione.
create table public.uscite_storico (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  costo uuid not null,
  evento text not null check(evento in ('creata','modificata','verificata','approvata','riaperta','collegata','annullata')),
  autore uuid default auth.uid(),
  versione timestamptz,
  campi text[] not null default '{}',
  data_evento timestamptz not null default clock_timestamp()
);
create index uscite_storico_ricerca on public.uscite_storico(company_id,costo,id desc);
alter table public.uscite_storico enable row level security;
revoke all on public.uscite_storico from public,anon,authenticated;
grant select on public.uscite_storico to authenticated;
create policy storico_visibile on public.uscite_storico for select to authenticated using (
 exists(select from public.company_costs c where c.id=uscite_storico.costo and c.company_id=uscite_storico.company_id)
);

-- Un solo riscontro per movimento anche se agganciato sia al costo sia alla scadenza.
create function public.riscontro_uscite(p_company uuid,p_ids uuid[])
returns table(costo uuid, protocollo text, netto numeric, movimenti bigint, contabile boolean,
  mancanti bigint, anomalie bigint, scritture text, cantiere text, saldo jsonb, allegati bigint, letta boolean, revisione text, ultimo_id bigint, autorizzato boolean, scadenze_pagato numeric)
language sql stable security invoker set search_path='' as $$
with accesso as (
 select coalesce(public.has_role(auth.uid(),'super_admin'::public.app_role)
   or public.user_can_read_accountant_company(p_company)
   or (p_company=public.get_my_company_id() and (public.e_amministratore_di(p_company)
     or public.has_permission(auth.uid(),'can_view_prima_nota'))),false) pn,
   public.contabilita_puo_leggere(p_company) cg
), costi as (
 select c.id,c.conto_generale_id,c.updated_at from public.company_costs c
 where c.company_id=p_company and c.id=any(p_ids) and c.senza_fattura and c.annullato_il is null
), mov as (
 select c.id costo_id,p.id,p.amount,p.direction,c.conto_generale_id,
   (p.cost_id is not null and d.cost_id is not null and p.cost_id<>d.cost_id) conflitto
 from public.prima_nota_entries p
 left join public.scadenze d on d.id=p.scadenza_id and d.company_id=p_company
 join costi c on c.id=p.cost_id
 where p.company_id=p_company
 union all
 select c.id,p.id,p.amount,p.direction,c.conto_generale_id,p.cost_id is not null
 from costi c
 join public.scadenze d on d.cost_id=c.id and d.company_id=p_company
 join public.prima_nota_entries p on p.scadenza_id=d.id and p.company_id=p_company
 where p.cost_id is distinct from c.id
), verifica as (
 select m.*,g.n,g.ok,g.numeri from mov m
 cross join lateral (
   select count(*) n,string_agg(s.esercizio::text||'/'||s.numero::text,', ' order by s.numero) numeri,
     bool_and(coalesce(r.dare=abs(m.amount) and r.avere=r.dare and r.classificato and r.coerente,false)) ok
   from public.contabilita_scritture s
   cross join lateral (
     select sum(l.dare) dare,sum(l.avere) avere,
       bool_and(coalesce(k.codice_standard,'')<>'13.90' and k.id is not null) classificato,
       (m.conto_generale_id is null or bool_or(l.conto_id=m.conto_generale_id and
          case when m.direction='uscita' then l.dare else l.avere end=abs(m.amount))) coerente
     from public.contabilita_righe l left join public.contabilita_conti k on k.id=l.conto_id and k.company_id=p_company
     where l.company_id=p_company and l.scrittura_id=s.id
   ) r
   where s.company_id=p_company and s.origine='prima_nota' and s.origine_id=m.id
    and s.storno_di is null and not exists(select from public.contabilita_scritture t where t.company_id=p_company and t.storno_di=s.id)
 ) g
), riepilogo as (
 select x.costo_id,sum(case when direction='uscita' then amount else -amount end) saldo,count(*) n,
 count(*) filter(where x.n=0) manca,count(*) filter(where conflitto or x.n>1 or not ok) errori,
 string_agg(x.numeri,', ' order by x.id) numeri
 from verifica x group by x.costo_id
)
select c.id,'USF-'||u.anno||'-'||lpad(u.progressivo::text,greatest(5,length(u.progressivo::text)),'0'),
 case when a.pn then coalesce(v.saldo,0) end,case when a.pn then v.n end,
 a.pn and a.cg,case when a.pn and a.cg then v.manca end,
 case when a.pn and a.cg then v.errori end,case when a.pn and a.cg then v.numeri end,
 (case when u.cartella='SG' then case when a.cg then public.company_sigla_spese_generali_leggi(p_company) else 'SG' end else coalesce(o.protocollo_sigla,o.order_code) end)||'-USF-'||u.numero_cartella,
 public.uscita_saldo(c.id),
 (select count(*) from public.fattura_allegati f where f.company_id=p_company and f.company_cost_id=c.id),
 exists(select from public.uscite_lette l where l.company_id=p_company and l.costo=c.id),
 case when h.versione=c.updated_at then h.evento end, coalesce(h.id,0), public.contabilita_puo_scrivere(p_company),
 case when a.pn then (select sum(d.paid_amount) from public.scadenze d where d.company_id=p_company and d.cost_id=c.id) end
from costi c cross join accesso a
left join public.uscite_protocolli u on u.company_id=p_company and u.costo=c.id
left join public.orders o on o.company_id=p_company and o.id=nullif(u.cartella,'SG')::uuid and o.deleted_at is null
left join riepilogo v on v.costo_id=c.id
left join lateral (select e.id,e.versione,e.evento from public.uscite_storico e where e.company_id=p_company and e.costo=c.id order by e.id desc limit 1) h on true
$$;
revoke all on function public.riscontro_uscite(uuid,uuid[]) from public,anon;
grant execute on function public.riscontro_uscite(uuid,uuid[]) to authenticated;

create function private.uscita_registra_modifica() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  campi text[] := '{}';
  tipo text := 'creata';
begin
  if tg_op='UPDATE' then
    select array_agg(k order by k) into campi from jsonb_object_keys(to_jsonb(new)) k
    where k<>'updated_at' and to_jsonb(new)->k is distinct from to_jsonb(old)->k;
    if campi is null then return new; end if;
    tipo:=case when new.annullato_il is not null then 'annullata'
      when not new.senza_fattura then 'collegata' else 'modificata' end;
  end if;
  insert into public.uscite_storico(company_id,costo,evento,versione,campi)
  values(new.company_id,new.id,tipo,new.updated_at,campi);
  return new;
end $$;
revoke all on function private.uscita_registra_modifica() from public,anon,authenticated;
create trigger uscita_storico_creata after insert on public.company_costs
for each row when(new.senza_fattura) execute function private.uscita_registra_modifica();
create trigger uscita_storico_modificata after update on public.company_costs
for each row when(old.senza_fattura or new.senza_fattura) execute function private.uscita_registra_modifica();

-- Evita che le modifiche dirette alterino importi già movimentati o imputazioni contabilizzate.
create function private.uscita_proteggi() returns trigger language plpgsql security definer set search_path='' as $$
declare
  ha_movimenti boolean;
  contabilizzata boolean;
begin
  if tg_op='UPDATE' and (new.amount,new.vat_rate,new.is_paid,new.paid_date,new.annullato_il,new.conto_generale_id,new.category,new.mese_competenza,new.documento_data,new.order_id,new.allocations)
    is not distinct from (old.amount,old.vat_rate,old.is_paid,old.paid_date,old.annullato_il,old.conto_generale_id,old.category,old.mese_competenza,old.documento_data,old.order_id,old.allocations)
    then return new; end if;
  select count(*)>0,coalesce(bool_or(exists(select from public.contabilita_scritture s
    where s.company_id=p.company_id and s.origine='prima_nota' and s.origine_id=p.id and s.storno_di is null
    and not exists(select from public.contabilita_scritture t where t.company_id=s.company_id and t.storno_di=s.id))),false)
    into ha_movimenti,contabilizzata
  from public.prima_nota_entries p where p.company_id=old.company_id and (p.cost_id=old.id or exists(
    select from public.scadenze d where d.id=p.scadenza_id and d.company_id=p.company_id and d.cost_id=old.id));
  if contabilizzata or (ha_movimenti and (tg_op='DELETE' or (new.amount,new.vat_rate,new.is_paid,new.paid_date,new.annullato_il) is distinct from (old.amount,old.vat_rate,old.is_paid,old.paid_date,old.annullato_il))) then
    raise exception 'Uscita già registrata. Verifica prima i movimenti e le scritture collegate.';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end $$;
revoke all on function private.uscita_proteggi() from public,anon,authenticated;
create trigger uscita_proteggi before update or delete on public.company_costs
for each row when (old.senza_fattura and current_user='authenticated') execute function private.uscita_proteggi();

create function public.uscita_verifica(p_company uuid,p_costo uuid,p_versione timestamptz,p_ultimo bigint,p_azione text)
returns void language plpgsql security definer set search_path='' as $$
declare
 c public.company_costs;
 r record;
 ultimo public.uscite_storico;
 attiva boolean;
 totale numeric;
begin
 if auth.uid() is null or public.utente_bloccato() or public.contabilita_puo_scrivere(p_company) is not true
    or p_azione is null or p_azione not in ('verificata','approvata','riaperta') then
   raise exception 'Operazione non consentita' using errcode='42501';
 end if;
 select * into c from public.company_costs where company_id=p_company and id=p_costo and senza_fattura and annullato_il is null for update;
 select * into ultimo from public.uscite_storico where company_id=p_company and costo=p_costo order by id desc limit 1;
 if c.id is null or c.updated_at is distinct from p_versione or coalesce(ultimo.id,0) is distinct from p_ultimo then
   raise exception 'Uscita modificata. Riapri e ricontrolla.';
 end if;
 if p_azione='approvata' and (ultimo.evento is distinct from 'verificata' or ultimo.versione is distinct from c.updated_at) then
   raise exception 'Verifica prima questa versione del costo.';
 end if;
 if p_azione<>'riaperta' then
   select * into r from public.riscontro_uscite(p_company,array[p_costo]);
   select contabilita_generale_attiva into attiva from public.companies where id=p_company;
   totale:=round(c.amount*(1+coalesce(c.vat_rate,0)/100),2);
   if r.protocollo is null or r.cantiere is null or r.netto is null or totale is null or r.netto<0 or r.netto>totale
     or (c.is_paid and (r.netto<>totale or r.movimenti=0)) or (not c.is_paid and r.netto=totale)
     or r.scadenze_pagato>r.netto or coalesce((r.saldo->>'verifica')::boolean,true)
     or (attiva and (r.contabile is not true or r.anomalie>0 or r.mancanti>0)) then
     raise exception 'Controlla prima il protocollo, i pagamenti e la contabilità.';
   end if;
 end if;
 insert into public.uscite_storico(company_id,costo,evento,versione) values(p_company,p_costo,p_azione,c.updated_at);
end $$;
revoke all on function public.uscita_verifica(uuid,uuid,timestamptz,bigint,text) from public,anon;
grant execute on function public.uscita_verifica(uuid,uuid,timestamptz,bigint,text) to authenticated;
