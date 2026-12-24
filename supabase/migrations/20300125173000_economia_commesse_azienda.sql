-- Costi aziendali e Marginalità cantieri veloci anche con tante commesse: stesse righe, stessi numeri, stessi permessi.
--
-- Nei registri del 23/12/2026 le due pagine impiegavano da 4,6 a 5,2 secondi a leggere i margini, e una volta si sono
-- fermate agli 8 concessi, senza dati. Leggono v_ordine_marginalita filtrata per azienda; ma la vista passa da
-- private.office_order_economics_projection(), che non ha parametri: a ogni lettura controlla le commesse di tutte le
-- aziende e poi ne scarta la maggior parte.
--
-- economia_commesse_azienda() sceglie prima le commesse (una sola azienda, fuori dal cestino, ed eventualmente da una
-- certa data, senza le interne o solo alcune) e poi esegue quella stessa formula solo su di loro.
--
-- Perché non economia_commesse(ids), che c'è già: non controlla l'accesso ai documenti come fa la vista e rifiuta chi ha
-- regole commerciali sue, quindi non darebbe le stesse righe; e su centinaia di commesse è più lenta della vista.
--
-- Crea una funzione e basta: non tocca dati, tabelle, regole di accesso né funzioni esistenti. Rilanciarla non cambia niente.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.economia_commesse_azienda(
  p_company_id uuid,
  p_dal timestamptz default null,
  p_interne boolean default true,
  p_ids uuid[] default null
)
 returns setof private.office_order_economics_base
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare
  v_ids uuid[];
  v_testo text;
  v_da_sola boolean;
  v_riga private.office_order_economics_base;
  v_uscite integer := 0;
begin
  -- Chi può vedere che cosa lo decide più sotto la formula, commessa per commessa: qui si scelgono solo le candidate.
  select array_agg(o.id) into v_ids
    from public.orders o
   where o.company_id = p_company_id
     and o.deleted_at is null
     and (p_dal is null or o.created_at >= p_dal)
     and (p_interne is not false or o.order_type is distinct from 'interna')
     and (p_ids is null or o.id = any(p_ids));
  if v_ids is null then return; end if;

  -- Il testo si legge dal catalogo apposta: la formula e i suoi controlli restano scritti una volta sola, e chi li cambia
  -- là li cambia anche qui. Con il filtro dentro, Postgres parte dalle commesse chieste invece che da tutte.
  select case when l.lanname = 'sql' and p.prosqlbody is null then rtrim(p.prosrc, E' ;\n\r\t') end, p.prosecdef
    into v_testo, v_da_sola
    from pg_catalog.pg_proc p
    join pg_catalog.pg_language l on l.oid = p.prolang
   where p.oid = pg_catalog.to_regprocedure('private.office_order_economics_projection()');
  if v_da_sola is not true then
    -- Qui si legge da proprietario, come in quella. Se quella passasse alle regole di accesso di chi la chiama, qui quelle
    -- regole non varrebbero: meglio fermarsi che mostrare troppo.
    raise exception 'private.office_order_economics_projection() non controlla più da sola chi legge: rivedere public.economia_commesse_azienda()'
      using errcode = '42501';
  end if;
  if v_testo is not null then
    begin
      for v_riga in execute 'select c.* from (' || v_testo || E'\n) c where c.id = any($1)' using v_ids loop
        v_uscite := v_uscite + 1;
        return next v_riga;
      end loop;
      return;
    exception when syntax_error_or_access_rule_violation then
      -- Se un giorno quel testo non si potesse più eseguire così, risponde la funzione intera: più lenta ma giusta. Se però
      -- qualche commessa è già uscita l'errore resta: ricominciare da capo la conterebbe due volte.
      if v_uscite > 0 then raise; end if;
    end;
  end if;
  return query select c.* from private.office_order_economics_projection() c where c.id = any(v_ids);
end
$function$;

revoke all on function public.economia_commesse_azienda(uuid, timestamptz, boolean, uuid[]) from public, anon;
grant execute on function public.economia_commesse_azienda(uuid, timestamptz, boolean, uuid[]) to authenticated, service_role;

comment on function public.economia_commesse_azienda(uuid, timestamptz, boolean, uuid[]) is
  'v_ordine_marginalita per una sola azienda, cestino escluso: stessa formula e stessi permessi, senza passare dalle commesse di tutte le aziende. p_dal: create da quel giorno; p_interne false: senza le commesse interne; p_ids: solo queste.';
