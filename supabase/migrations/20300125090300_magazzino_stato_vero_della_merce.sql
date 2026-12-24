-- Magazzino: gli articoli delle commesse con lo stato che dicono gli ordini d'acquisto e le bolle (23/12/2026).
--
-- La scheda «Materiali» della commessa calcola lo stato da ordini e arrivi (statoMateriale, e qui
-- _materiali_riconciliazione_righe). Il Magazzino invece leggeva order_items.status, che l'ordine e la bolla non
-- aggiornano: merce ordinata e arrivata restava «Da ordinare», e con lei le lavorazioni (demolizioni, massetti…), che
-- non si comprano. Chi seguiva «Da comprare» rischiava di ordinare due volte la stessa merce.
-- Inoltre, scelto un magazzino, elenco e riquadri erano vuoti: filtravano order_items.destination_warehouse_id, che
-- nessuno scrive. Il magazzino della merce sta sulla commessa (orders.destination_warehouse_id).
--
-- Da qui una fonte sola, magazzino_righe, per elenco, «Da comprare», riquadri e pastiglie. Solo letture: nessun dato toccato.
set local lock_timeout = '3s';

-- 1. La scala dei materiali contava solo gli ordini. Una bolla si carica anche senza ordine, e un articolo può essere
--    messo da parte dalla scorta: quella merce c'è, e restava «Da ordinare» con tutta la quantità da comprare. La stessa
--    regola è nell'app (copertoSenzaOrdine): le due vanno cambiate insieme, le tiene uguali riconciliazioneMateriali.test.
--    Il ricevuto sta sulla riga E sull'ordine quando l'ordine c'è: conta solo quello in più, per non contarlo due volte.
--    E diventa veloce. Dentro una funzione il database non sa quante righe arriveranno: ne prevedeva una e rifaceva il conto di
--    tutti gli ordini per ognuna (Demo, 1.210 materiali: 1,6 secondi). Ora ogni riga legge i suoi ordini dall'indice.
do $scala$
declare
  testo text := pg_get_functiondef('public._materiali_riconciliazione_righe(uuid, uuid)'::regprocedure);
  blocco constant text := E'  copertura as \\(\n    select poi\\.order_item_id,\n(.*?)\n       and poi\\.order_item_id in \\(select id from righe\\)\n     group by poi\\.order_item_id\n  \\),\n';
  unione constant text := 'left join copertura c on c.order_item_id = r.id';
  conto constant text := substring(testo from blocco);
  cambi text[] := array[
    $t$coalesce(oi.quantity, 0) as previsto, oi.data_fabbisogno,$t$,
    $t$coalesce(oi.quantity, 0) as previsto, oi.data_fabbisogno,
           round(coalesce(oi.quantity_received, 0)::numeric, 6) as ricevuto_riga,
           case when oi.stock_item_id is not null then greatest(round(coalesce(oi.warehouse_supply_quantity, 0)::numeric, 6), 0) else 0 end as da_scorta,$t$,
    $t$greatest(0, round(k.previsto - k.coperto, 6))$t$,
    $t$greatest(0, round(k.previsto - k.coperto - x.senza_ordine, 6))$t$,
    $t$or k.previsto - k.coperto > 0)$t$,
    $t$or k.previsto - k.coperto - x.senza_ordine > 0)$t$,
    $t$k.ricevuto >= k.previsto)$t$,
    $t$k.ricevuto + x.senza_ordine >= k.previsto)$t$,
    $t$k.status in ('in_magazzino', 'disponibile') then 'consegnato'$t$,
    $t$k.status in ('in_magazzino', 'disponibile', 'prenotato', 'in_cantiere') then 'consegnato'$t$,
    $t$from conti k;$t$,
    $t$from conti k
    -- arrivato senza un ordine (non si calcola se l'ordine usa un'altra unità) o messo da parte dalla scorta
    cross join lateral (select k.da_scorta + case when k.unita_grezza then 0 else greatest(0, k.ricevuto_riga - k.ricevuto) end as senza_ordine) x;$t$];
begin
  if position('x.senza_ordine' in testo) > 0 then return; end if;
  if conto is null or position(unione in testo) = 0 then
    raise exception 'La scala dei materiali non è quella attesa: manca il conto degli ordini';
  end if;
  testo := replace(regexp_replace(testo, blocco, ''), unione,
    E'left join lateral (\n    select\n' || conto || E'\n       and poi.order_item_id = r.id) c on true');
  for i in 1 .. array_length(cambi, 1) / 2 loop
    if position(cambi[2 * i - 1] in testo) = 0 then
      raise exception 'La scala dei materiali non è quella attesa: manca «%»', cambi[2 * i - 1];
    end if;
    testo := replace(testo, cambi[2 * i - 1], cambi[2 * i]);
  end loop;
  execute testo;
end $scala$;

-- 2. Dove sta la merce. Cambiano le colonne restituite: prima si tolgono.
drop function if exists public.magazzino_righe(uuid);
drop function if exists private.magazzino_stati_merce(uuid);

create function private.magazzino_stati_merce(p_company uuid)
returns table(order_item_id uuid, stato text, supplier_id uuid, da_comprare numeric)
language sql stable security definer
set search_path = ''
as $function$
  with righe as (
    select r.order_item_id, r.order_id, coalesce(r.status, 'da_ordinare') as scritto, r.stato, r.supplier_id, r.residuo,
           -- una bozza non è ancora un ordine: quello che contiene è ancora da comprare. Con un ordine in un'altra unità
           -- la differenza non si calcola, e non si inventa.
           case when r.unita_diversa and r.stato = 'ordinato' then 0 else least(r.previsto, r.residuo + r.in_bozza) end as mancante
      from public._materiali_riconciliazione_righe(p_company, null) r
     where (select auth.uid()) is null or (select public.user_can_access_company(p_company))
  ),
  -- Tutta ordinata a un fornitore solo: vale quello dell'ordine, come nella scheda Materiali (fornitoreDellaRiga).
  -- La riga può portarne un altro, o nessuno, se la richiesta d'offerta l'ha vinta qualcun altro.
  ordinate as (
    select poi.order_item_id, (array_agg(po.supplier_id))[1] as supplier_id
      from public.purchase_order_items poi
      join public.purchase_orders po on po.id = poi.purchase_order_id
      join righe r on r.order_item_id = poi.order_item_id and r.residuo <= 0
     where po.status <> 'annullato' and po.supplier_id is not null
     group by 1
    having count(distinct po.supplier_id) = 1
  ),
  -- Arrivata, ma la riga non dice dove: lo dicono carichi e uscite.
  arrivate as (
    select r.order_item_id, r.order_id from righe r
     where r.stato = 'consegnato' and r.scritto not in ('in_magazzino', 'disponibile', 'in_cantiere', 'prenotato')
  ),
  -- In quale articolo di magazzino è entrata, e quanta. Il carico può non portare la riga, e un arrivo registrato
  -- dall'ordine senza bolla lo sa solo la riga dell'ordine.
  entrate as (
    select c.order_item_id, c.stock_item_id, sum(case when c.tipo = 'reso' then -c.quantita else c.quantita end) as quantita, 0::numeric as scorta
      from arrivate a
      join public.ddt_consegne c on c.order_item_id = a.order_item_id
     where c.destinazione = 'magazzino' and c.stock_item_id is not null and c.tipo in ('ingresso', 'reso')
     group by 1, 2
    union all
    select poi.order_item_id, poi.stock_item_id, sum(poi.quantity_received), 0
      from arrivate a
      join public.purchase_order_items poi on poi.order_item_id = a.order_item_id
      join public.purchase_orders po on po.id = poi.purchase_order_id
     where po.status in ('inviato', 'confermato', 'parziale', 'ricevuto')
       and poi.quantity_received > 0 and poi.stock_item_id is not null
       and not exists (select 1 from public.ddt_consegne c where c.purchase_order_item_id = poi.id)
     group by 1, 2
    union all
    select m.order_item_id, m.stock_item_id, 0, 0
      from arrivate a
      join public.warehouse_movements m on m.order_item_id = a.order_item_id
     where m.movement_type = 'carico' and not coalesce(m.rientro_commessa, false)
     group by 1, 2
    union all
    select oi.id, oi.stock_item_id, 0, oi.warehouse_supply_quantity
      from arrivate a
      join public.order_items oi on oi.id = a.order_item_id
     where oi.stock_item_id is not null and oi.warehouse_supply_quantity > 0
  ),
  attese as (
    select a.order_id, e.stock_item_id, sum(e.quantita) as quantita, sum(e.scorta) as scorta
      from entrate e join arrivate a on a.order_item_id = e.order_item_id
     group by 1, 2
  ),
  -- Per commessa e articolo di magazzino, quello che è entrato e quello che è uscito e non è rientrato.
  movimenti as (
    select coalesce(oi.order_id, m.order_id) as order_id, m.stock_item_id,
           sum(case when m.movement_type = 'carico' and not coalesce(m.rientro_commessa, false) then m.quantity else 0 end) as entrata,
           sum(case when m.movement_type = 'scarico' then m.quantity when m.rientro_commessa then -m.quantity else 0 end) as uscita
      from public.warehouse_movements m
      left join public.ddt_consegne c on c.movimento_id = m.id
      left join public.order_items oi on oi.id = coalesce(c.order_item_id, m.order_item_id)
     where m.company_id = p_company
       and m.movement_type in ('carico', 'scarico')
       and coalesce(oi.order_id, m.order_id) is not null
     group by 1, 2
  ),
  luogo as (
    select e.order_item_id,
           bool_or(greatest(t.quantita, coalesce(m.entrata, 0)) + t.scorta > coalesce(m.uscita, 0)) as in_magazzino
      from entrate e
      join arrivate a on a.order_item_id = e.order_item_id
      join attese t on t.order_id = a.order_id and t.stock_item_id = e.stock_item_id
      left join movimenti m on m.order_id = a.order_id and m.stock_item_id = e.stock_item_id
     group by 1
  ),
  stati as (
    select r.*,
           case
             when r.stato = 'installato' then 'installato'
             when r.scritto in ('in_cantiere', 'prenotato') then r.scritto
             when r.scritto in ('in_magazzino', 'disponibile') then 'in_magazzino'
             when r.stato = 'ordinato' then case when r.scritto = 'in_arrivo' then 'in_arrivo' else 'ordinato' end
             when r.stato <> 'consegnato' then 'da_ordinare'
             when l.in_magazzino then 'in_magazzino'
             -- entrata e uscita tutta, o consegnata in cantiere
             when l.order_item_id is not null
               or exists (select 1 from public.ddt_consegne c where c.order_item_id = r.order_item_id and c.tipo = 'ingresso')
               or oi.fulfillment_status in ('shipped', 'delivered', 'installed') then 'in_cantiere'
             -- arrivata senza bolla: lo dice la ricezione a mano, o il magazzino di consegna dell'ordine
             when oi.fulfillment_status = 'received' or exists (
               select 1 from public.purchase_order_items poi join public.purchase_orders po on po.id = poi.purchase_order_id
                where poi.order_item_id = r.order_item_id and poi.quantity_received > 0 and po.status <> 'annullato'
                  and po.delivery_warehouse_id is not null) then 'in_magazzino'
             else 'in_cantiere'
           end as nuovo
      from righe r
      join public.order_items oi on oi.id = r.order_item_id
      left join luogo l on l.order_item_id = r.order_item_id
  )
  select s.order_item_id, s.nuovo, coalesce(f.supplier_id, s.supplier_id),
         case when s.nuovo in ('da_ordinare', 'ordinato', 'in_arrivo') then s.mancante else 0 end
    from stati s
    left join ordinate f on f.order_item_id = s.order_item_id
$function$;

revoke all on function private.magazzino_stati_merce(uuid) from public, anon;
grant execute on function private.magazzino_stati_merce(uuid) to authenticated, service_role;

-- 3. Le righe di commessa che riguardano il magazzino (solo materiali, non quelli che fornisce il subappaltatore), con lo
-- stato vero al posto di quello scritto e quanto ne manca da comprare. Quali righe si vedono lo decidono le regole di
-- lettura di order_items e orders.
-- Le colonne sono scelte una per una: la regola che nasconde i costi (costi_solo_con_permesso) si apre quando si legge da
-- una funzione, quindi il prezzo d'acquisto lo toglie lei a chi non ha «Costi», e nessun altro costo esce da qui.
-- I dati della commessa su cui si filtra sono colonne della riga: PostgREST 14 rifiuta un filtro sulla tabella collegata
-- quando la lettura parte da una funzione («column pgrst_call.company_id does not exist»).
create function public.magazzino_righe(p_company uuid)
returns table(
  id uuid, order_id uuid, name text, description text, product_code text, quantity numeric, unita_misura text, status text,
  supplier_id uuid, purchase_price numeric, notes text, created_at timestamptz, updated_at timestamptz, section_id uuid,
  destination_warehouse_id uuid, fulfillment_status text, stock_item_id uuid, warehouse_reserved_quantity numeric,
  da_comprare numeric, current_status_id uuid, expected_date date, work_start_date date, warehouse_arrival_date date, commessa jsonb)
language sql stable
set search_path = ''
as $function$
  select oi.id, oi.order_id, oi.name, oi.description, oi.product_code, oi.quantity, oi.unita_misura, s.stato,
         s.supplier_id, case when (select public.utente_senza_costi_ufficio()) then null else oi.purchase_price end,
         oi.notes, oi.created_at, oi.updated_at, oi.section_id,
         -- il magazzino della merce è quello della commessa, salvo che la riga ne abbia uno suo
         coalesce(oi.destination_warehouse_id, o.destination_warehouse_id), oi.fulfillment_status, oi.stock_item_id,
         oi.warehouse_reserved_quantity, s.da_comprare, o.current_status_id, o.expected_date, o.work_start_date, o.warehouse_arrival_date,
         jsonb_build_object('id', o.id, 'order_code', o.order_code, 'company_id', o.company_id,
           'current_status_id', o.current_status_id, 'expected_date', o.expected_date, 'work_start_date', o.work_start_date,
           'work_end_date', o.work_end_date, 'warehouse_arrival_date', o.warehouse_arrival_date,
           'client_name', coalesce(nullif(btrim(o.client_company), ''), nullif(btrim(o.client_name), '')),
           'customer', case when p.id is not null then jsonb_build_object(
             'first_name', p.first_name, 'last_name', p.last_name, 'business_name', p.business_name) end)
    from private.magazzino_stati_merce(p_company) s
    join public.order_items oi on oi.id = s.order_item_id
    join public.orders o on o.id = oi.order_id
    left join public.profiles p on p.id = o.customer_id
$function$;

revoke all on function public.magazzino_righe(uuid) from public, anon;
grant execute on function public.magazzino_righe(uuid) to authenticated, service_role;

-- 4. I riquadri e le pastiglie di «Da preparare»: la definizione di 20291231180100, ma dalle stesse righe dell'elenco.
CREATE OR REPLACE FUNCTION public.magazzino_riepilogo(p_company_id uuid, p_warehouse_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with righe as (
    select r.status, r.order_id, case when (select public.utente_senza_costi_ufficio()) then 0
           else coalesce(r.purchase_price, 0) * coalesce(case when r.status = 'da_ordinare' then r.da_comprare else r.quantity end, 0) end valore,
           coalesce(r.expected_date, r.work_start_date) posa, r.expected_date, r.current_status_id
      from public.magazzino_righe(p_company_id) r
     where p_warehouse_id is null or r.destination_warehouse_id = p_warehouse_id
  ),
  articoli as (
    select ws.*
      from public.warehouse_stock ws
     where ws.company_id = p_company_id
       and (p_warehouse_id is null or ws.warehouse_id = p_warehouse_id)
  ),
  arrivo as (
    select sum(greatest(coalesce(poi.quantity, 0) - coalesce(poi.quantity_received, 0), 0)) residuo,
           count(distinct poi.stock_item_id) articoli
      from public.purchase_order_items poi
      join public.purchase_orders po on po.id = poi.purchase_order_id
      join articoli a on a.id = poi.stock_item_id
     where po.status in ('inviato', 'confermato', 'parziale')
       and coalesce(poi.quantity, 0) > coalesce(poi.quantity_received, 0)
  )
  select jsonb_build_object(
    'righe', jsonb_build_object(
      'in_ritardo',   (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id)) from righe
                        where status not in ('in_magazzino', 'in_cantiere', 'installato') and posa < (now() at time zone 'Europe/Rome')::date),
      'in_magazzino', (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id), 'valore', coalesce(sum(valore), 0)) from righe where status = 'in_magazzino'),
      'ordinato',     (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id), 'valore', coalesce(sum(valore), 0)) from righe where status = 'ordinato'),
      'da_ordinare',  (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id), 'valore', coalesce(sum(valore), 0)) from righe where status = 'da_ordinare'),
      -- le pastiglie «Da lavorare» e «Urgenti»: stesse condizioni dell'elenco che si apre cliccandole
      'da_lavorare',  (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id)) from righe
                        where status <> 'installato' and current_status_id is distinct from
                          (select os.id from public.order_statuses os where os.company_id = p_company_id order by os.position desc limit 1)),
      'urgenti',      (select jsonb_build_object('n', count(*), 'commesse', count(distinct order_id)) from righe
                        where status not in ('in_magazzino', 'in_cantiere', 'installato')
                          and expected_date between (now() at time zone 'Europe/Rome')::date and (now() at time zone 'Europe/Rome')::date + 7)
    ),
    'articoli', (select jsonb_build_object(
      'n', count(*),
      'con_giacenza', count(*) filter (where quantity > 0),
      -- valore: solo giacenze positive; un negativo è un errore da correggere, non merce che vale meno
      'valore', case when (select public.utente_senza_costi_ufficio()) then 0
        else coalesce(sum(quantity * coalesce(unit_cost, 0)) filter (where quantity > 0), 0) end,
      'senza_costo', count(*) filter (where quantity > 0 and coalesce(unit_cost, 0) = 0),
      'negativi', count(*) filter (where quantity < 0),
      -- stessa regola di get_low_stock_alerts: il disponibile (giacenza meno impegnato) sotto il minimo
      'sotto_scorta', count(*) filter (where min_stock_level > 0 and quantity_available < min_stock_level),
      'impegnato', coalesce(sum(quantity_reserved), 0)
    ) from articoli),
    'in_arrivo', (select jsonb_build_object('quantita', coalesce(residuo, 0), 'articoli', coalesce(articoli, 0)) from arrivo)
  );
$function$;

-- 5. Commesse › Acquisti legge i materiali da acquisti_materiali_da_ordinare, che non dice quanto è arrivato senza un ordine
--    né quanto viene dalla scorta: lì gli stessi articoli restavano «Da ordinare». Chi ha solo «Ufficio acquisti» non legge
--    order_items: le due quantità gliele dà questa funzione, per le sole righe che quella già gli mostra. Nessun importo.
create or replace function private.materiali_quantita_arrivate(p_company uuid, p_righe uuid[])
returns table(id uuid, quantity_received numeric, warehouse_supply_quantity numeric)
language sql stable security definer
set search_path = ''
as $function$
  select oi.id, oi.quantity_received::numeric, oi.warehouse_supply_quantity::numeric
    from public.order_items oi
    join public.orders o on o.id = oi.order_id
   where oi.id = any(p_righe) and o.company_id = p_company
     and (select public.user_can_access_company(p_company))
     and (oi.quantity_received > 0 or oi.warehouse_supply_quantity > 0)
$function$;

revoke all on function private.materiali_quantita_arrivate(uuid, uuid[]) from public, anon;
grant execute on function private.materiali_quantita_arrivate(uuid, uuid[]) to authenticated, service_role;

create or replace function public.acquisti_materiali_arrivati(p_company uuid)
returns table(id uuid, quantity_received numeric, warehouse_supply_quantity numeric)
language sql stable
set search_path = ''
as $function$
  select a.id, a.quantity_received, a.warehouse_supply_quantity
    from private.materiali_quantita_arrivate(p_company, array(
      select m.id from public.acquisti_materiali_da_ordinare(p_company) m)) a
$function$;

revoke all on function public.acquisti_materiali_arrivati(uuid) from public, anon;
grant execute on function public.acquisti_materiali_arrivati(uuid) to authenticated, service_role;
