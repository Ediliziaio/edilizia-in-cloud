-- La firma pubblica e il dispatcher commerciale conservano ACL e modalità di
-- esecuzione. La verifica del piano vive nei corpi che il dispatcher autorizza,
-- così vale anche per le chiamate dirette alla guardia pubblica storica.
do $migration$
declare
 ingresso record; corpo text;
 dichiarazione constant text := '  v_company uuid;';
 controllo constant text := $s$
  select coalesce(array_agg(p.order_id),'{}'::uuid[]),coalesce(bool_or(p.da_verificare),false)
    into v_piani_visibili,v_piano_incerto from public.cliente_rate_piani_da_verificare(p_order_id) p;
  if v_piano_incerto then
    raise exception 'Piano rate da verificare: aggiorna il portale o contatta l’azienda' using errcode='P0001';
  end if;
$s$;
 inizio constant text := '  for v_company in';
 filtro constant text := 'o.customer_id = v_uid and o.deleted_at is null';
begin
 for ingresso in select * from private.fattura_rpc_implementazioni('public.cliente_rate_commesse(uuid)'::regprocedure) loop
  corpo:=pg_get_functiondef(ingresso.funzione);
  if strpos(corpo,controllo)>0 and regexp_count(corpo,'o[.]id = any[(]v_piani_visibili[)]')=2 then continue;end if;
  if regexp_count(corpo,'  v_company uuid;')<>1 or regexp_count(corpo,inizio)<>1 or regexp_count(corpo,filtro)<>2 then
   raise exception 'Calcolo delle rate cliente diverso dalla versione attesa' using errcode='55000';
  end if;
  corpo:=replace(corpo,dichiarazione,dichiarazione||E'\n  v_piani_visibili uuid[];\n  v_piano_incerto boolean;');
  corpo:=replace(corpo,inizio,controllo||inizio);
  corpo:=replace(corpo,filtro,filtro||' and o.id = any(v_piani_visibili)');
  execute corpo;
 end loop;
end $migration$;

-- Quando tutte le commesse sono sane il calcolo usa una sola chiamata. Se ce
-- ne sono di incerte, interroga la stessa RPC solo per le commesse sane. Il
-- chiamante effettivo resta disponibile al dispatcher anche nel ramo RLS.
create or replace function public.cliente_rate_con_verifica(p_order_id uuid default null)
returns jsonb language sql stable security invoker set search_path='' as $$
 with piani as materialized (select * from public.cliente_rate_piani_da_verificare(p_order_id)),
 esito as (select coalesce(bool_or(da_verificare),false) as incerti,count(*) as numero from piani),
 richieste as (
  select p_order_id as ordine from esito where numero>0 and not incerti
  union all
  select p.order_id from piani p cross join esito e where e.incerti and not p.da_verificare
 ), rate as (
  select r.* from richieste q cross join lateral public.cliente_rate_commesse(q.ordine) r
  join piani p on p.order_id=r.order_id and p.company_id=r.company_id and not p.da_verificare
 )
 select jsonb_build_object(
  'rate',coalesce((select jsonb_agg(to_jsonb(r)) from rate r),'[]'::jsonb),
  'piani',coalesce((select jsonb_agg(to_jsonb(p)) from piani p),'[]'::jsonb)
 );
$$;
