-- Centro arretrati di Rapportini e Rendiconti (29/12/2026).
--
-- Arretrato = da controllare o da ricontrollare, con data di competenza in un mese prima di quello in corso. Il browser
-- contava prima del PERIODO aperto e leggeva tutte le correzioni a pagine di mille; qui decide il database, con le regole
-- di riga di chi guarda (security invoker): nessuno vede o conta un documento che non può leggere.
-- «Controllato» resta «approvato» per i rapportini e «confermato» per i rendiconti: nessuno stato nuovo, nessun dato toccato.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- La regola commerciale si ricalcolava per ogni rapportino (1,4 ms a riga: 13 secondi su 4.303). Stessa corsia rapida di
-- 20300130100300: vale solo dove la funzione di prima risponde sì per certo, ogni altra riga passa ancora da lì.
insert into private.definizioni_sostituite(versione, oggetto, definizione)
  select '20300201130000', p.polname || ' su public.campo_rapportini', format('alter policy %I on public.campo_rapportini using (%s)', p.polname, pg_get_expr(p.polqual, p.polrelid))
    from pg_policy p where p.polrelid = 'public.campo_rapportini'::regclass and ((p.polname = 'commercial_ancestor_select' and pg_get_expr(p.polqual, p.polrelid) not like '%commercial_aziende_senza_regole%')
       or (p.polname = 'mio_rapportino_da_incarico' and pg_get_expr(p.polqual, p.polrelid) like '%programmazione_mio_incarico%'))
  on conflict do nothing;
alter policy commercial_ancestor_select on public.campo_rapportini using (
  company_id = any ((select private.commercial_aziende_senza_regole())::uuid[])
  or public.commercial_ancestor_access(company_id, to_jsonb(campo_rapportini.*)));

-- I propri rapportini si leggono già con cr_select, che comincia con «user_id = io»: chiedere anche l'incarico, riga per riga,
-- non aggiungeva e non toglieva niente a nessuno. Il controllo dell'incarico resta dove conta, sull'inserimento.
do $c$ begin
  if (select pg_get_expr(polqual, polrelid) from pg_policy where polrelid = 'public.campo_rapportini'::regclass and polname = 'cr_select')
     not like '((user_id = ( SELECT auth.uid() AS uid)) OR %' then
    raise exception 'cr_select non comincia più con i propri rapportini: la regola degli incarichi non si può semplificare' using errcode = '55000';
  end if;
end $c$;
alter policy mio_rapportino_da_incarico on public.campo_rapportini using (user_id = (select auth.uid()));

create index if not exists campo_rapportini_azienda_giorno on public.campo_rapportini (company_id, data_lavoro);
create index if not exists campo_rapportini_da_approvare on public.campo_rapportini (company_id, data_lavoro) where stato = 'inviato' and annullato_at is null;
create index if not exists rendiconti_giornalieri_azienda_giorno on public.rendiconti_giornalieri (company_id, data);
create index if not exists rapportino_modifiche_azienda on public.rapportino_modifiche (company_id, fatta_il desc);

-- I documenti del controllo, uno per riga. `motivo`: 'mai' controllato, 'ricontrollo' corretto da un altro dopo, null controllato.
-- Fuori: bozze dell'operaio, rifiutati, annullati e commesse nel cestino. Le regole sono quelle di lib/orders/ricontrollo.ts.
create or replace function public.controllo_documenti(p_company uuid, p_tipo text, p_da date, p_a date, p_solo_di uuid, p_solo_attesa boolean)
returns table(id uuid, order_id uuid, data date, motivo text, inserito_il timestamptz, controllato_il timestamptz, evento_il timestamptz, corretto_da text)
language sql stable security invoker set search_path to '' as $f$
  -- Si legge per chiave (= any(array(…))): con una join il piano rileggeva tutta la tabella, regole di riga comprese.
  with correzioni as materialized (
    select m.rapportino_id, m.fatta_da, m.fatta_da_nome, m.fatta_il from public.rapportino_modifiche m
     where p_tipo = 'rapportini' and m.company_id = p_company
       and m.dopo ?| array['data_lavoro','ore_lavorate','ore_straordinario','presenze','fasi_lavorate','materiali_usati','mezzi_usati','percentuale_avanzamento']
  ), corretti as materialized (
    select r.id, r.order_id, r.user_id, r.data_lavoro, r.created_at, r.approvato_at, r.approvato_da from public.campo_rapportini r
     where r.id = any (array(select c.rapportino_id from correzioni c)) and r.company_id = p_company and r.stato = 'approvato' and r.annullato_at is null
  ), ricontrolli as materialized (
    select r.id rapportino_id, r.order_id, r.user_id, r.data_lavoro, r.created_at, r.approvato_at, max(m.fatta_il) il, (array_agg(m.fatta_da_nome order by m.fatta_il desc))[1] da
      from correzioni m join corretti r on r.id = m.rapportino_id
     where m.fatta_il > r.approvato_at and (m.fatta_da is null or m.fatta_da is distinct from r.approvato_da)
     group by 1, 2, 3, 4, 5, 6
  ), docs as materialized (
    select r.id, r.order_id, r.data_lavoro as data, 'mai'::text motivo, r.created_at inserito_il, null::timestamptz controllato_il, r.created_at evento_il, null::text corretto_da
      from public.campo_rapportini r
     where p_tipo = 'rapportini' and r.company_id = p_company and r.stato = 'inviato' and r.annullato_at is null
       and (p_da is null or r.data_lavoro >= p_da) and (p_a is null or r.data_lavoro <= p_a) and (p_solo_di is null or r.user_id = p_solo_di)
    union all
    select r.rapportino_id, r.order_id, r.data_lavoro, 'ricontrollo', r.created_at, r.approvato_at, r.il, r.da
      from ricontrolli r
     where (p_da is null or r.data_lavoro >= p_da) and (p_a is null or r.data_lavoro <= p_a) and (p_solo_di is null or r.user_id = p_solo_di)
    union all
    select r.id, r.order_id, r.data_lavoro, null, r.created_at, r.approvato_at, null, null
      from public.campo_rapportini r
     where p_tipo = 'rapportini' and not p_solo_attesa and r.company_id = p_company and r.stato = 'approvato' and r.annullato_at is null
       and (p_da is null or r.data_lavoro >= p_da) and (p_a is null or r.data_lavoro <= p_a) and (p_solo_di is null or r.user_id = p_solo_di)
       and not exists (select 1 from ricontrolli c where c.rapportino_id = r.id)
    union all
    select g.id, g.order_id, g.data, case when g.stato = 'bozza' then 'mai' when g.corretto_il is not null then 'ricontrollo' end,
           g.created_at, g.confermato_at, case when g.stato = 'bozza' then g.created_at else g.corretto_il end,
           case when g.corretto_il is not null then (select nullif(concat_ws(' ', p.first_name, p.last_name), '') from public.profiles p where p.id = g.corretto_da) end
      from public.rendiconti_giornalieri g
     where p_tipo = 'rendiconti' and g.company_id = p_company and g.stato in ('bozza', 'confermato')
       and (not p_solo_attesa or g.stato = 'bozza' or g.corretto_il is not null)
       and (p_da is null or g.data >= p_da) and (p_a is null or g.data <= p_a)
  ), commesse as materialized (
    select o.id from public.orders o where o.id = any (array(select distinct d.order_id from docs d)) and o.deleted_at is null
  )
  select d.* from docs d join commesse c on c.id = d.order_id;
$f$;
revoke all on function public.controllo_documenti(uuid, text, date, date, uuid, boolean) from public, anon;
grant execute on function public.controllo_documenti(uuid, text, date, date, uuid, boolean) to authenticated, service_role;
comment on function public.controllo_documenti(uuid, text, date, date, uuid, boolean) is 'Rapportini o rendiconti che entrano nel controllo, con le regole di riga di chi chiama. Base di controllo_arretrati e controllo_conteggi.';

-- Tutti gli arretrati in una risposta sola: indicatori, filtri e raggruppamenti si ricavano dallo stesso elenco, quindi non
-- possono dire numeri diversi. Un jsonb e non righe: l'API taglierebbe a mille senza dirlo.
create or replace function public.controllo_arretrati(p_company uuid, p_tipo text, p_oggi date default null, p_solo_di uuid default null)
returns jsonb language sql stable security invoker set search_path to '' as $f$
  with confine as (select date_trunc('month', coalesce(p_oggi, (now() at time zone 'Europe/Rome')::date))::date primo),
  docs as materialized (
    select d.* from confine c, public.controllo_documenti(p_company, p_tipo, null, c.primo - 1, p_solo_di, true) d
  ), testate_rapportini as materialized (
    select r.id, r.updated_at, r.user_id, r.ufficio_employee_id, r.ufficio_created_by, r.approvato_da, r.presenze, r.ore_lavorate, r.ore_straordinario
      from public.campo_rapportini r where p_tipo = 'rapportini' and r.id = any (array(select d.id from docs d))
  ), testate_rendiconti as materialized (
    select g.id, g.updated_at, g.created_by, g.confermato_da, g.stato, g.numero
      from public.rendiconti_giornalieri g where p_tipo = 'rendiconti' and g.id = any (array(select d.id from docs d))
  ), rapportini as (
    select d.id, jsonb_build_object('id', d.id, 'order_id', d.order_id, 'data', d.data, 'motivo', d.motivo, 'inserito_il', d.inserito_il,
        'controllato_il', d.controllato_il, 'evento_il', d.evento_il, 'corretto_da', d.corretto_da, 'aggiornato_il', r.updated_at,
        'user_id', r.user_id, 'ufficio_employee_id', r.ufficio_employee_id, 'inserito_da', coalesce(r.ufficio_created_by, r.user_id), 'controllato_da', r.approvato_da,
        'presenze', r.presenze, 'ore_lavorate', r.ore_lavorate, 'ore_straordinario', r.ore_straordinario) v
      from docs d join testate_rapportini r on r.id = d.id where p_tipo = 'rapportini'
  ), rendiconti as (
    select d.id, jsonb_build_object('id', d.id, 'order_id', d.order_id, 'data', d.data, 'motivo', d.motivo, 'inserito_il', d.inserito_il,
        'controllato_il', d.controllato_il, 'evento_il', d.evento_il, 'corretto_da', d.corretto_da, 'aggiornato_il', g.updated_at,
        'inserito_da', g.created_by, 'controllato_da', g.confermato_da, 'stato', g.stato, 'numero', g.numero,
        'righe', coalesce(x.righe, 0), 'totale', coalesce(x.totale, 0), 'senza_prezzo', coalesce(x.senza_prezzo, 0),
        'manodopera', coalesce(x.manodopera, 0), 'materiali', coalesce(x.materiali, 0), 'mezzi', coalesce(x.mezzi, 0),
        'ore', coalesce(x.ore, 0), 'dipendenti', coalesce(x.dipendenti, '[]'::jsonb)) v
      from docs d join testate_rendiconti g on g.id = d.id
      left join lateral (
        select count(*) righe, sum(a.importo) totale, count(*) filter (where a.prezzo_unitario = 0 and not a.prezzo_a_mano) senza_prezzo,
               sum(a.importo) filter (where a.categoria = 'manodopera') manodopera, sum(a.importo) filter (where a.categoria = 'materiale') materiali,
               sum(a.importo) filter (where a.categoria in ('mezzo', 'trasporto')) mezzi,
               sum(a.quantita) filter (where a.categoria = 'manodopera' and lower(a.unita_misura) in ('h', 'ora', 'ore')) ore,
               jsonb_agg(distinct a.employee_id) filter (where a.employee_id is not null) dipendenti
          from public.appalto_rendiconto_righe a where a.rendiconto_giornaliero_id = d.id) x on true
     where p_tipo = 'rendiconti'
  ), voci as materialized (select * from rapportini union all select * from rendiconti),
  commesse as materialized (
    select o.id, o.order_code, o.customer_id, o.client_name, o.client_company, o.description, o.assigned_to
      from public.orders o where o.id = any (array(select distinct d.order_id from docs d))
  ), dipendenti as materialized (
    select distinct e.id from (
      select (v->>'ufficio_employee_id') id from voci
      union select p->>'employee_id' from voci, jsonb_array_elements(case when jsonb_typeof(v->'presenze') = 'array' then v->'presenze' else '[]'::jsonb end) p where jsonb_typeof(p) = 'object'
      union select e from voci, jsonb_array_elements_text(coalesce(v->'dipendenti', '[]'::jsonb)) e) e where e.id is not null
  )
  select jsonb_build_object(
    'primo_del_mese', (select primo from confine),
    'voci', coalesce((select jsonb_agg(v order by v->>'data', id) from voci), '[]'::jsonb),
    'commesse', coalesce((select jsonb_object_agg(c.id, to_jsonb(c) - 'id') from commesse c), '{}'::jsonb),
    'persone', coalesce((select jsonb_object_agg(p.id, jsonb_build_object('first_name', p.first_name, 'last_name', p.last_name, 'business_name', p.business_name))
        from public.profiles p where p.id = any (array(
          select c.customer_id from commesse c union select c.assigned_to from commesse c
          union select (v->>'user_id')::uuid from voci union select (v->>'inserito_da')::uuid from voci union select (v->>'controllato_da')::uuid from voci))), '{}'::jsonb),
    'dipendenti', coalesce((select jsonb_object_agg(e.id, nullif(concat_ws(' ', e.first_name, e.last_name), ''))
        from public.employees e where e.id::text in (select id from dipendenti)), '{}'::jsonb),
    -- Un dipendente può stare in più squadre.
    'squadre', coalesce((select jsonb_object_agg(x.employee_id, x.squadre) from (
        select h.employee_id, jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.name) order by s.name) squadre
          from public.squadre_componenti q join public.hr_profili h on h.id = q.hr_profilo_id join public.external_teams s on s.id = q.squadra_id
         where q.company_id = p_company and h.employee_id::text in (select id from dipendenti) group by h.employee_id) x), '{}'::jsonb));
$f$;
revoke all on function public.controllo_arretrati(uuid, text, date, uuid) from public, anon;
grant execute on function public.controllo_arretrati(uuid, text, date, uuid) to authenticated, service_role;
comment on function public.controllo_arretrati(uuid, text, date, uuid) is 'Rapportini o rendiconti da controllare dei mesi prima di quello in corso, con nomi e importi che chi chiama può vedere.';

-- Il riepilogo: per mese oppure per commessa. `riaperto`: tutto ciò che c'era era già controllato PRIMA che, a mese finito,
-- arrivasse un documento nuovo o una correzione. Se i dati non lo dimostrano resta falso.
create or replace function public.controllo_conteggi(p_company uuid, p_tipo text, p_da date, p_a date, p_per text default 'mese', p_solo_di uuid default null)
returns jsonb language sql stable security invoker set search_path to '' as $f$
  with docs as materialized (
    select case when p_per = 'commessa' then d.order_id::text else to_char(d.data, 'YYYY-MM') end chiave, d.*
      from public.controllo_documenti(p_company, p_tipo, p_da, p_a, p_solo_di, false) d
  ), gruppi as (
    select chiave, count(*) totali, count(*) filter (where motivo is null) controllati, count(*) filter (where motivo is not null) da_controllare,
           count(*) filter (where motivo = 'ricontrollo') da_ricontrollare,
           coalesce(min(evento_il) filter (where motivo is not null) >= max(controllato_il)
             and (min(evento_il) filter (where motivo is not null) at time zone 'Europe/Rome')::date >= (date_trunc('month', max(data)) + interval '1 month')::date, false) riaperto
      from docs group by chiave
  ), commesse as materialized (
    select o.id, o.order_code, o.client_name, o.client_company, o.description, o.customer_id
      from public.orders o where p_per = 'commessa' and o.id = any (array(select distinct d.order_id from docs d))
  )
  select coalesce(jsonb_agg(to_jsonb(g) || case when p_per = 'commessa' then coalesce((
      select jsonb_build_object('order_code', o.order_code, 'client_name', o.client_name, 'client_company', o.client_company, 'description', o.description, 'customer_id', o.customer_id,
          'scheda', (select jsonb_build_object('first_name', p.first_name, 'last_name', p.last_name, 'business_name', p.business_name) from public.profiles p where p.id = o.customer_id))
        from commesse o where o.id::text = g.chiave), '{}'::jsonb) else '{}'::jsonb end order by g.chiave desc), '[]'::jsonb)
    from gruppi g;
$f$;
revoke all on function public.controllo_conteggi(uuid, text, date, date, text, uuid) from public, anon;
grant execute on function public.controllo_conteggi(uuid, text, date, date, text, uuid) to authenticated, service_role;
comment on function public.controllo_conteggi(uuid, text, date, date, text, uuid) is 'Quanti documenti controllati e da controllare, per mese o per commessa, contando solo quelli che chi chiama può vedere.';

notify pgrst, 'reload schema';
