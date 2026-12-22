-- Il registro delle distinte guarda i collegamenti veri (22/12/2026).
--
-- Fino a qui una rata apparteneva a un addebito perché la sua SCADENZA cadeva nei sette
-- giorni prima, anche quando la banca era già stata collegata a mano ad altre rate o
-- fatture. Ne venivano tre difetti:
--   1. una distinta riconciliata al centesimo restava «Con differenze» per sempre, se il
--      totale delle rate di quei giorni non era il suo;
--   2. una distinta collegata in parte riproponeva come «da scegliere» anche le rate già
--      collegate: la somma non poteva più tornare e non si chiudeva;
--   3. una rata mai addebitata finiva dentro una distinta già chiusa e spariva da quelle
--      «scadute e mai addebitate», che è l'unico posto dove la si sarebbe cercata.
--
-- Ora: se c'è un collegamento in banca, vale quello (importo collegato e movimento vero);
-- la finestra dei sette giorni serve solo a PROPORRE le rate libere agli addebiti ancora aperti.
-- Nessun dato cambia: sono solo letture.

create or replace function private.distinte_legami(p_company_id uuid)
returns table(transaction_id uuid, chiave text, cost_id uuid, rata_id uuid, importo numeric, data date)
language sql stable set search_path to ''
as $function$
  with mov as (
    select t.id, t.booking_date, abs(t.amount) as importo, t.linked_cost_id,
           coalesce(t.reconciliation_status, '') = 'reconciled' as riconciliata,
           case when t.description ilike '%RITIRO DISPOSIZIONE ELETTRONICA RIBA%'
                  then 'riba:' || to_char(t.booking_date, 'YYYY-MM-DD')
                when t.description ilike '%SDD%' then 'rid:' || t.id
           end as chiave
    from public.bank_transactions t
    where t.company_id = p_company_id and t.amount < 0 and t.booking_date is not null
  )
  select m.id, m.chiave, coalesce(r.company_cost_id, f.company_cost_id), b.rata_fornitore_id,
         round(b.matched_amount, 2), m.booking_date
  from public.bank_reconciliations b
  join mov m on m.id = b.transaction_id
  left join public.rate_fornitori r on r.id = b.rata_fornitore_id and r.company_id = p_company_id
  left join public.fatture_ricevute f on f.id = b.fattura_ricevuta_id and f.company_id = p_company_id
  where b.company_id = p_company_id and b.unmatched_at is null
  union all
  -- Collegato direttamente al costo, senza righe di riconciliazione.
  select m.id, m.chiave, m.linked_cost_id, null::uuid, round(m.importo, 2), m.booking_date
  from mov m
  where m.riconciliata and m.linked_cost_id is not null
    and not exists (select 1 from public.bank_reconciliations b
                     where b.transaction_id = m.id and b.unmatched_at is null);
$function$;
revoke all on function private.distinte_legami(uuid) from public, anon;
grant execute on function private.distinte_legami(uuid) to authenticated, service_role;

-- Cambia la forma del risultato (una colonna in più): va ricreata, non sostituita.
drop function if exists private.distinte_rate(uuid);
create function private.distinte_rate(p_company_id uuid)
returns table(strumento text, rata_id uuid, importo numeric, data date, riga text, chiave text, coperta boolean)
language sql stable set search_path to ''
as $function$
  with addebiti as materialized (
    select * from private.distinte_addebiti(p_company_id)
  ), ultimo as (
    select a.strumento, max(a.data_addebito) as ultima from addebiti a group by 1
  ), legami as materialized (
    select * from private.distinte_legami(p_company_id) l where l.cost_id is not null
  ), fondo as (
    select l.cost_id, sum(l.importo) filter (where l.rata_id is null) as importo from legami l group by 1
  ), dirette as (
    select l.rata_id, sum(l.importo) as importo from legami l where l.rata_id is not null group by 1
  ), tutte as (
    -- Quanto la banca ha già coperto si distribuisce sulle rate in ordine di scadenza,
    -- come fa private.rate_copertura_visibile.
    select r.id, r.metodo, r.stato, r.company_cost_id as cost_id, round(r.importo, 2) as importo,
           coalesce(r.scadenza, r.pagata_il) as data,
           coalesce(d.importo, 0) as diretta, coalesce(f.importo, 0) as fondo,
           f.cost_id is not null as ha_legami,
           count(*) over (partition by r.company_cost_id) as quante,
           coalesce(sum(greatest(r.importo - coalesce(d.importo, 0), 0)) over (
             partition by r.company_cost_id order by r.scadenza nulls last, r.numero, r.id
             rows between unbounded preceding and 1 preceding), 0) as prima
    from public.rate_fornitori r
    left join fondo f on f.cost_id = r.company_cost_id
    left join dirette d on d.rata_id = r.id
    where r.company_id = p_company_id and r.stato <> 'stornata'
  ), nostre as (
    select t.metodo as strumento, t.id, t.cost_id, t.importo, t.data,
           coalesce(t.ha_legami and (
             (t.stato = 'pagata' and t.quante = 1)
             or t.diretta >= t.importo - 0.01
             or t.fondo >= t.prima + greatest(t.importo - t.diretta, 0) - 0.01), false) as coperta
    from tutte t where t.metodo in ('riba', 'rid')
  ), collegate as (
    select n.id, l.chiave
    from nostre n
    left join lateral (
      select x.chiave from legami x
      where x.cost_id = n.cost_id and (x.rata_id is null or x.rata_id = n.id)
      order by (x.rata_id is not null) desc, (abs(x.importo - n.importo) < 0.01) desc,
               abs(x.data - n.data) nulls last, x.data, x.transaction_id
      limit 1) l on true
    where n.coperta
  ), addebiti_rid as (
    select a.chiave, a.data_addebito, round(a.importo_banca, 2) as importo
    from addebiti a where a.strumento = 'rid' and not a.riconciliati
  ), rate_rid as (
    select n.id, n.importo, n.data
    from nostre n where n.strumento = 'rid' and n.data is not null and not n.coperta
  ), coppie as (
    -- I RID si accoppiano per importo esatto dentro la finestra, e solo quando la
    -- scelta è unica da entrambi i lati.
    select r.id as rata_id, a.chiave
    from rate_rid r
    join addebiti_rid a on a.importo = r.importo
                       and a.data_addebito between r.data and r.data + 7
    where (select count(*) from addebiti_rid a2
            where a2.importo = r.importo
              and a2.data_addebito between r.data and r.data + 7) = 1
      and (select count(*) from rate_rid r2
            where r2.importo = a.importo
              and a.data_addebito between r2.data and r2.data + 7) = 1
  )
  select n.strumento, n.id, n.importo, n.data,
         case when k.chiave is not null then 'distinta'
              when n.data is null then 'senza_data'
              when n.data > coalesce(u.ultima, (now() at time zone 'Europe/Rome')::date) then 'futura'
              else 'senza_distinta' end,
         k.chiave, n.coperta
  from nostre n
  left join ultimo u on u.strumento = n.strumento
  left join collegate c on c.id = n.id
  left join lateral (
    select case
             when n.coperta then c.chiave
             when n.strumento = 'rid' then (select x.chiave from coppie x where x.rata_id = n.id)
             else (select a.chiave from addebiti a
                    where a.strumento = n.strumento and n.data is not null and not a.riconciliati
                      and a.data_addebito between n.data and n.data + 7
                    order by a.data_addebito limit 1)
           end as chiave
  ) k on true
  -- Pagata con un movimento che non è una distinta (un bonifico): qui non c'entra.
  where not (n.coperta and k.chiave is null);
$function$;
revoke all on function private.distinte_rate(uuid) from public, anon;
grant execute on function private.distinte_rate(uuid) to authenticated, service_role;

create or replace function public.riba_quadratura_distinte(p_company_id uuid)
returns table(riga text, strumento text, data_distinta date, movimento_id uuid, importo_banca numeric, riconciliata boolean, riba_nostre integer, importo_nostro numeric, scarto numeric, scarto_pct numeric, causale text)
language sql stable security definer set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), addebiti as (
    select a.* from private.distinte_addebiti(p_company_id) a cross join permesso where permesso.puo
  ), rate as (
    select r.* from private.distinte_rate(p_company_id) r cross join permesso where permesso.puo
  ), legati as (
    select l.chiave, sum(l.importo) as importo, count(*)::int as quante
    from private.distinte_legami(p_company_id) l cross join permesso
    where permesso.puo and l.chiave is not null group by 1
  ), aperte as (
    select r.chiave, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga = 'distinta' and not r.coperta group by 1
  ), per_gruppo as (
    -- Quello che è già collegato vale per quanto è collegato; le rate libere sono la proposta.
    select a.chiave,
           case when a.riconciliati and l.chiave is null then a.importo_banca
                else coalesce(l.importo, 0) + coalesce(p.importo, 0) end as importo,
           case when a.riconciliati then greatest(coalesce(l.quante, 0), 1)
                else coalesce(l.quante, 0) + coalesce(p.quante, 0) end as quante
    from addebiti a
    left join legati l on l.chiave = a.chiave
    left join aperte p on p.chiave = a.chiave
  ), resto as (
    select r.strumento, r.riga, sum(r.importo) as importo, count(*)::int as quante
    from rate r where r.riga <> 'distinta' group by 1, 2
  )
  select 'distinta', a.strumento, a.data_addebito, a.movimento_id, a.importo_banca, a.riconciliati,
         g.quante, g.importo,
         round(g.importo - a.importo_banca, 2),
         case when a.importo_banca > 0
              then round((g.importo - a.importo_banca) / a.importo_banca * 100, 1) end,
         a.causale
  from addebiti a join per_gruppo g on g.chiave = a.chiave
  union all
  select r.riga, r.strumento, null::date, null::uuid, null::numeric, null::boolean,
         r.quante, r.importo, null::numeric, null::numeric, null::text
  from resto r
  order by 2, 1, 3;
$function$;

-- La proposta e il confronto vivono in copie dal nome generato (commercial_…_rpc_<oid>),
-- che cambia da un database all'altro: si cercano per contenuto.
do $patch$
declare
  f record;
  v text;
  n integer := 0;
  m integer := 0;
begin
  for f in
    select p.oid, pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname in ('public', 'private')
       and p.prosrc like '%private.distinte_rate(t.company_id) d%'
       and p.prosrc like '%altri_addebiti_quel_giorno%'
  loop
    if f.def like '%d.coperta%' then n := n + 1; continue; end if;
    v := regexp_replace(f.def,
      '(select case)(\s+when r\.stato = ''pagata'' then\s+case when r\.fattura_ricevuta_id is not null)',
      E'\\1\n               when d.coperta then null\\2');
    v := regexp_replace(v,
      '(end as via,\s+case)(\s+when r\.stato = ''pagata'')',
      E'\\1\n               when d.coperta then ''Già collegata a questo addebito''\\2');
    v := replace(v, '''fattura_ricevuta_id'', r.fattura_ricevuta_id) as riga',
      '''fattura_ricevuta_id'', r.fattura_ricevuta_id, ''collegata'', d.coperta) as riga');
    if (length(v) - length(replace(v, 'd.coperta', ''))) / length('d.coperta') <> 3 then
      raise exception 'Proposta della distinta: forma inattesa in %', f.oid::regprocedure;
    end if;
    execute v;
    n := n + 1;
  end loop;
  if n = 0 then raise exception 'Proposta della distinta non trovata'; end if;

  -- Il confronto con i documenti guarda l'addebito intero: la proposta e il PDF della banca
  -- elencano anche gli effetti già collegati, quindi il termine di paragone non è il residuo.
  for f in
    select p.oid, pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace s on s.oid = p.pronamespace
     where s.nspname in ('public', 'private')
       and p.prosrc like '%''scarto_documenti''%' and p.prosrc like '%v_nostro%'
  loop
    v := replace(f.def, 'round((p->>''residuo'')::numeric - v_nostro, 2)', 'round((p->>''importo_banca'')::numeric - v_nostro, 2)');
    v := replace(v, 'round((p->>''residuo'')::numeric - v_loro, 2)', 'round((p->>''importo_banca'')::numeric - v_loro, 2)');
    if v not like '%(p->>''importo_banca'')::numeric - v_nostro%' or v not like '%(p->>''importo_banca'')::numeric - v_loro%' then
      raise exception 'Confronto della distinta: forma inattesa in %', f.oid::regprocedure;
    end if;
    execute v;
    m := m + 1;
  end loop;
  if m = 0 then raise exception 'Confronto della distinta non trovato'; end if;
end
$patch$;
