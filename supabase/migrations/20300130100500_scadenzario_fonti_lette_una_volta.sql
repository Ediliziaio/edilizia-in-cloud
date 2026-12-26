-- Scadenzario: i totali costavano 1,3 s in Demo Azienda 2 e in Impresa Vulcano (24/12/2026, 2,1 s di media nei registri).
--
-- Tre letture ripetute, tolte senza cambiare cosa si vede:
--   1. le scadenze dell'azienda si rileggevano altre due volte (quali costi ne hanno una, quali commesse ne hanno una)
--      dopo averle già lette per i saldi;
--   2. costi e rate dei fornitori ripetevano le stesse regole a ogni riga, e ogni rata ricontrollava il proprio costo.
--      Le regole di company_costs dipendono solo da utente e azienda, tranne quella commerciale, che senza regole
--      commerciali in azienda è l'appartenenza: quando dicono sì per tutta l'azienda si chiedono una volta.
--      Chi non rientra in quel caso continua a leggere dalle tabelle, con le regole riga per riga;
--   3. si caricavano commessa e rate (3 ms l'una, con le regole) anche per gli incassi scartati subito dopo perché la
--      commessa ha già una scadenza esplicita.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100500_scadenzario_fonti_lette_una_volta.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100500',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.oid in ('public.scadenzario_fonti(uuid)'::regprocedure,'public.scadenzario_periodo(uuid,date,date)'::regprocedure)
     and to_regprocedure('private.costi_azienda_tutti_visibili(uuid)') is null
  on conflict do nothing;

-- Vero solo se ogni costo dell'azienda, e quindi ogni sua rata, è leggibile da chi chiede.
-- Ripete le regole di lettura di company_costs; private.ricevute_reader_policy_contract() si ferma se quelle cambiano.
create or replace function private.costi_azienda_tutti_visibili(p_company uuid)
returns boolean
language plpgsql stable security definer set search_path to ''
as $function$
declare v_uid uuid:=auth.uid();
begin
  if v_uid is null or p_company is null or coalesce(current_setting('role',true),'')<>'authenticated'
     or public.utente_bloccato() is not false
     or (p_company = any(private.commercial_aziende_senza_regole())) is not true then return false; end if;
  perform private.ricevute_reader_policy_contract();
  return coalesce(p_company = any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing')),false)
    or public.has_role(v_uid,'super_admin'::public.app_role)
    or coalesce(p_company=public.get_user_company_id(v_uid)
         and (public.has_role(v_uid,'company_admin'::public.app_role) or public.has_permission(v_uid,'can_view_forecast')),false)
    or public.user_can_read_accountant_company(p_company);
end $function$;

create or replace function private.scadenzario_costi_aperti(p_company uuid, p_con_scadenza uuid[])
returns setof public.company_costs
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if private.costi_azienda_tutti_visibili(p_company) is not true then return; end if;
  return query execute 'select c.* from public.company_costs c where c.company_id=$1 and c.annullato_il is null and c.amount>0 and c.id<>all($2)'
    using p_company,p_con_scadenza;
end $function$;

create or replace function private.scadenzario_rate_fornitori_aperte(p_company uuid)
returns setof public.rate_fornitori
language plpgsql stable security definer set search_path to ''
as $function$
begin
  if private.costi_azienda_tutti_visibili(p_company) is not true then return; end if;
  return query select r.* from public.rate_fornitori r where r.company_id=p_company and r.stato<>'stornata';
end $function$;

revoke all on function private.costi_azienda_tutti_visibili(uuid) from public,anon;
revoke all on function private.scadenzario_costi_aperti(uuid,uuid[]) from public,anon;
revoke all on function private.scadenzario_rate_fornitori_aperte(uuid) from public,anon;
grant execute on function private.costi_azienda_tutti_visibili(uuid) to authenticated,service_role;
grant execute on function private.scadenzario_costi_aperti(uuid,uuid[]) to authenticated,service_role;
grant execute on function private.scadenzario_rate_fornitori_aperte(uuid) to authenticated,service_role;

do $scadenzario$
declare
  v_testo text; v_nuovo text; v_prima text; v_dopo text; r record;
  -- `totali_azienda_protetti` tiene in elenco la rata di cui non si può vedere l'importo: se è già entrata si rispetta.
  c_senza_importo constant text:='(r.amount is null or r.amount>0)'; v_rata text:='r.amount>0';
begin
  v_testo:=pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);
  if strpos(v_testo,'private.scadenzario_costi_aperti')>0 then return; end if;
  select md5(prosrc),md5(replace(prosrc,c_senza_importo,v_rata)) into v_prima,v_dopo from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
  if v_prima<>v_dopo then v_rata:=c_senza_importo; end if;
  -- Le due versioni note differiscono solo nei commenti.
  if v_dopo not in ('2078802fc08394df106071f7ea47cc85','d03de11fc5d8794f0b0258240670cffb') then
    raise exception 'scadenzario_fonti è cambiata (%): rileggere prima di riscriverla',v_prima; end if;
  for r in select * from (values
    (1,$v$  v_saldi public.scadenze_saldi_operativi[];
$v$,$n$  v_saldi public.scadenze_saldi_operativi[];
  v_costi_con_scadenza uuid[]; v_da_rileggere uuid[]; v_costi_tutti boolean;
$n$),
    (2,$v$    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;
$v$,$n$    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;
  -- Il saldo può chiudere una scadenza con una nota di credito: per quelle, più sotto, conta lo stato scritto in tabella.
  select coalesce(array_agg(distinct s.cost_id) filter(where s.cost_id is not null),'{}'),
         coalesce(array_agg(s.id) filter(where s.status='annullata' and s.direction='entrata' and s.order_id is not null),'{}')
    into v_costi_con_scadenza,v_da_rileggere from unnest(v_saldi) s;
  v_costi_tutti:=private.costi_azienda_tutti_visibili(p_company_id);
$n$),
    (3,$v$    select c.*
    from permesso_fonti permission join public.company_costs c on c.company_id=permission.company_id
    where c.company_id=$1 and c.annullato_il is null and c.amount>0
      and not exists(select 1 from public.scadenze s
        where s.company_id=$1 and s.cost_id=c.id)
$v$,$n$    select c.*
    from permesso_fonti permission join public.company_costs c on c.company_id=permission.company_id
    where not $3 and c.company_id=$1 and c.annullato_il is null and c.amount>0 and c.id<>all($2)
    union all
    select c.* from permesso_fonti permission cross join lateral private.scadenzario_costi_aperti(permission.company_id,$2) c where $3
$n$),
    (4,$v$    from public.rate_fornitori r
    left join banca b on b.rata_id=r.id and b.costo_id=r.company_cost_id
$v$,$n$    from (select x.* from public.rate_fornitori x where not $3 and x.company_id=$1
          union all select x.* from private.scadenzario_rate_fornitori_aperte($1) x where $3) r
    left join banca b on b.rata_id=r.id and b.costo_id=r.company_cost_id
$n$),
    (5,$v$  where q.importo>0$costi$ using p_company_id;$v$,$n$  where q.importo>0$costi$ using p_company_id,v_costi_con_scadenza,v_costi_tutti;$n$),
    (6,$v$    ), rate_commesse as materialized ($v$,$n$    ), scadenze_azienda as materialized (
      -- Le stesse scadenze lette sopra per i saldi, senza rileggere la tabella.
      select s.order_id, s.direction, coalesce(a.status,s.status) status, s.invoice_id, s.notes
      from unnest(v_saldi) s
      left join (select x.id,x.status from public.scadenze x where x.company_id=p_company_id and x.id=any(v_da_rileggere)) a on a.id=s.id
    ), rate_commesse as materialized ($n$),
    (7,$v$      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r
$v$,$n$      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r
      -- Subito: per queste commesse non serve caricare nient'altro.
      where r.amount>0 and not exists(select 1 from scadenze_azienda s
        where s.order_id=r.order_id and s.direction='entrata' and s.status<>'annullata')
$n$),
    (8,$v$      from public.order_installments i where i.order_id=any(array(select r.order_id from rate_commesse r))
    ), scadenze_azienda as materialized (
      -- Lette una volta: il confronto per fattura o per nota rileggeva la tabella a ogni rata (3,6 s).
      select s.order_id, s.direction, s.status, s.invoice_id, s.notes from public.scadenze s where s.company_id=p_company_id
    )
$v$,$n$      from public.order_installments i where i.id=any(array(select r.id::uuid from rate_commesse r where r.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
    )
$n$),
    -- Già scartate in rate_commesse.
    (9,$v$      and not exists(select 1 from scadenze_azienda s
        where s.order_id=o.id and s.direction='entrata' and s.status<>'annullata')
$v$,'')) v(n,vecchio,nuovo) order by n loop
    if (length(v_testo)-length(replace(v_testo,r.vecchio,'')))<>length(r.vecchio) then
      raise exception 'scadenzario_fonti: frammento % non trovato una volta sola',r.n; end if;
    v_testo:=replace(v_testo,r.vecchio,case when r.n=7 then replace(r.nuovo,'r.amount>0',v_rata) else r.nuovo end);
  end loop;
  execute v_testo;
  -- scadenzario_periodo usa la lettura per intervallo finché le fonti sono quelle che conosce: gli si dice che sono le stesse.
  select md5(prosrc) into v_dopo from pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure;
  v_testo:=pg_get_functiondef('public.scadenzario_periodo(uuid,date,date)'::regprocedure);
  v_nuovo:=replace(v_testo,v_prima,v_dopo);
  if v_nuovo=v_testo then raise exception 'scadenzario_periodo non riconosce la versione % delle fonti',v_prima; end if;
  execute v_nuovo;
end $scadenzario$;
