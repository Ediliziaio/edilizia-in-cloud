-- Scadenzario per periodo: la lettura veloce coi conti del 28/12/2026 (1 di 2: la funzione, ancora spenta).
--
-- `20300131203000` ha cambiato il modo in cui le rate si scalano di quanto è già nello scadenzario. `scadenzario_periodo`
-- se n'è accorta dall'impronta delle fonti e da allora legge tutto e poi filtra: numeri giusti, 6 s invece di 4 sulla
-- Demo 2. Qui `private.scadenzario_intervallo` impara gli stessi conti e diventa più rapida di prima:
--   - per scalare le rate del periodo servono i saldi delle loro commesse e delle loro fatture, in qualunque data, non quelli
--     di tutta l'azienda;
--   - le regole di accesso costano qualche millisecondo a riga: prima si trovano gli id che servono, poi si leggono solo
--     quelle righe, con le stesse regole. Prima passavano dalle regole tutti i costi, tutte le rate e tutte le entrate.
-- Finché `scadenzario_periodo` non riconosce le fonti nuove nessuno chiama questa funzione: la accende 20300131215000.
--
-- Solo funzioni, si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Le due funzioni qui sotto restituiscono solo id: il contenuto lo legge chi chiama, con le proprie regole di riga.
create or replace function private.scadenzario_incassi_collegati(p_company uuid, p_commesse uuid[], p_documenti uuid[])
returns setof uuid language plpgsql stable security definer set search_path to '' as $$
begin
  if coalesce(cardinality(p_commesse),0)+coalesce(cardinality(p_documenti),0)=0
     or (not public.ai_is_service_role() and public.puo_vedere_scadenze(p_company) is not true) then return; end if;
  return query select s.id from public.scadenze s
   where s.company_id=p_company and s.direction='entrata'
     and (s.order_id=any(p_commesse) or s.invoice_id=any(p_documenti)
       or substring(s.notes from '\[DOC:([0-9a-f-]{36})\]')=any(p_documenti::text[]));
end $$;

create or replace function private.scadenzario_rate_dei_documenti(p_company uuid, p_documenti uuid[])
returns setof uuid language plpgsql stable security definer set search_path to '' as $$
begin
  if coalesce(cardinality(p_documenti),0)=0
     or (not public.ai_is_service_role() and public.puo_vedere_scadenze(p_company) is not true) then return; end if;
  return query select i.id from public.order_installments i join public.orders o on o.id=i.order_id
   where o.company_id=p_company and (i.documento_fiscale_id=any(p_documenti) or i.invoice_id=any(p_documenti))
     and coalesce(i.documento_fiscale_id,i.invoice_id)=any(p_documenti);
end $$;

revoke all on function private.scadenzario_incassi_collegati(uuid,uuid[],uuid[]) from public, anon;
revoke all on function private.scadenzario_rate_dei_documenti(uuid,uuid[]) from public, anon;
grant execute on function private.scadenzario_incassi_collegati(uuid,uuid[],uuid[]) to authenticated, service_role;
grant execute on function private.scadenzario_rate_dei_documenti(uuid,uuid[]) to authenticated, service_role;

CREATE OR REPLACE FUNCTION private.scadenzario_intervallo(p_company_id uuid, p_dal date, p_al date)
 RETURNS SETOF scadenze
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- Saldi letti una volta (20290822170600): la vista costa circa 6 s su mille scadenze e prima si leggeva tre volte.
  v_saldi public.scadenze_saldi_operativi[];
  v_costi uuid[];
  v_costi_tutti boolean;
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role() and not public.puo_vedere_scadenze(p_company_id) then
    raise exception 'Non hai il permesso di vedere le scadenze.' using errcode = '42501';
  end if;

  with visible as materialized (
 select raw as r,row_number() over(order by raw.id) rn from public.scadenze raw
 left join public.scadenze_date_concordate dc on dc.company_id=raw.company_id and dc.scadenza_id=raw.id
 where raw.company_id=p_company_id and coalesce(dc.data_concordata,nullif(raw.due_date,date '9999-12-31')) between p_dal and p_al
), chunks as materialized (
 select array_agg((r).id order by (r).id) ids from visible group by (rn-1)/5000
), economic as materialized (
 select d.* from chunks c cross join lateral private.scadenze_saldi_autorizzati(p_company_id,c.ids) d
)
select coalesce(array_agg(jsonb_populate_record(null::public.scadenze_saldi_operativi,to_jsonb(v.r)||to_jsonb(e))),array[]::public.scadenze_saldi_operativi[])
into v_saldi from visible v join economic e on e.id=(v.r).id;

  return query select r.*
    from unnest(v_saldi) s
    cross join lateral jsonb_populate_record(null::public.scadenze,
      to_jsonb(s) || jsonb_build_object('due_date', coalesce((select dc.data_concordata from public.scadenze_date_concordate dc where dc.scadenza_id=s.id and dc.company_id=s.company_id),nullif(s.due_date, date '9999-12-31')))) r
    where s.company_id = p_company_id and not s.piano_nc_da_verificare;

  -- Native Scadenzario permission is sufficient for the finite financial hints.
  -- No raw invoice SELECT or invoice header is needed for this review source.
  if exists(select 1 from unnest(v_saldi) s where s.company_id=p_company_id and s.piano_nc_da_verificare
    group by s.invoice_id having s.invoice_id is null or count(s.fattura_netto_canonico)<>count(*)or count(s.fattura_incassato_canonico)<>count(*)
      or min(s.fattura_netto_canonico)<>max(s.fattura_netto_canonico)or min(s.fattura_incassato_canonico)<>max(s.fattura_incassato_canonico)
      or min(s.fattura_netto_canonico)<0 or min(s.fattura_incassato_canonico)<0)then
    raise exception 'Saldo scadenze non disponibile'using errcode='42501';end if;
  return query
  with source as materialized(
    select s.company_id,s.invoice_id,min(s.description)description,
      max(s.fattura_netto_canonico)netto,max(s.fattura_incassato_canonico)incassato,
      min(s.created_at)created_at,max(s.updated_at)updated_at
    from unnest(v_saldi) s
    where s.company_id=p_company_id and s.piano_nc_da_verificare and s.invoice_id is not null
      and s.fattura_netto_canonico is not null and s.fattura_incassato_canonico is not null
    group by s.company_id,s.invoice_id
    having min(s.fattura_netto_canonico)=max(s.fattura_netto_canonico)
      and min(s.fattura_incassato_canonico)=max(s.fattura_incassato_canonico)
  )
  select built.* from source s
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:fattura_importata:verificare:'||s.company_id::text||':'||s.invoice_id::text)::uuid,
    'company_id',s.company_id,'invoice_id',s.invoice_id,'tipo','incasso_cliente','direction','entrata',
    'description',coalesce(s.description,'Fattura')||' – piano scadenze da verificare',
    'amount',s.netto,'paid_amount',s.incassato,
    'status',case when s.incassato>=s.netto then 'pagata'when s.incassato>0 then 'parziale'else 'da_pagare'end,
    'due_date',null,'is_auto_generated',true,'auto_source','fonte_fattura_importata',
    'created_at',s.created_at,'updated_at',s.updated_at))built;

  -- Solo gli identificativi: le regole di accesso, che costano millisecondi a riga, si applicano a ciò che entra nel periodo.
  -- Stanno in una variabile perché così il piano sa quanti sono: senza, ne prevede uno solo e rifà somme e confronti per
  -- ogni costo (sei mesi di un'azienda con 2.400 costi: 33 s).
  -- A chi vede tutti i costi dell'azienda si leggono in blocco, come fa scadenzario_fonti.
  v_costi_tutti:=coalesce(private.costi_azienda_tutti_visibili(p_company_id),false);
  if v_costi_tutti then
    v_costi:=array(select c.id from private.scadenzario_costi_aperti(p_company_id,'{}') c where c.due_date between p_dal and p_al
        and c.due_date<>date '9999-12-31'
      union select rf.company_cost_id from private.scadenzario_rate_fornitori_aperte(p_company_id) rf where rf.scadenza between p_dal and p_al
        and rf.scadenza<>date '9999-12-31' and rf.company_cost_id is not null);
  else
    v_costi:=array(select c.id from public.company_costs c where c.company_id=p_company_id and c.due_date between p_dal and p_al
        and c.due_date<>date '9999-12-31'
      union select rf.company_cost_id from public.rate_fornitori rf where rf.company_id=p_company_id and rf.scadenza between p_dal and p_al
        and rf.scadenza<>date '9999-12-31' and rf.stato<>'stornata' and rf.company_cost_id is not null);
  end if;

  return query execute $costi$
  -- Il piano si prepara sull'azienda vera. Quello generico, che Postgres può scegliere dalla sesta chiamata sulla stessa
  -- connessione, si aspetta i costi di un'azienda media e può confrontare ogni costo con ogni quota.
  with permesso_fonti as materialized (
    select $1 company_id where not private.commercial_rpc_restricted($1,array[$1]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null)
  ), costi_base as materialized (
    select c.* from (
      select x.* from permesso_fonti permission join public.company_costs x on x.company_id=permission.company_id
        where not $3 and x.company_id=$1 and x.id=any($2) and x.annullato_il is null and x.amount>0
      union all
      select x.* from permesso_fonti permission cross join lateral private.scadenzario_costi_aperti(permission.company_id,'{}') x
        where $3 and x.id=any($2)) c
    where not exists(select 1 from public.scadenze s
        where s.company_id=$1 and s.cost_id=c.id and s.cost_id=any($2))
  ), fatture as materialized (
    select f.company_cost_id, sum(case
      when f.tipo_documento in ('TD04','TD08','passive_credit_note')
        then -abs(f.totale_documento) else f.totale_documento end) as totale
    from public.fatture_ricevute f
    join costi_base c on c.id=f.company_cost_id
    where f.company_id=$1 and f.company_cost_id=any(array(select b.id from costi_base b))
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')
    group by f.company_cost_id
  ), pagamenti as materialized (
    select p.cost_id, sum(case when p.direction='uscita' then p.amount else -p.amount end) as totale
    from public.prima_nota_entries p
    join costi_base c on c.id=p.cost_id
    where p.company_id=$1 and p.cost_id=any(array(select b.id from costi_base b))
    group by p.cost_id
  ), storni as materialized (
    select s.company_cost_id, sum(s.importo) as totale
    from public.note_credito_storni s
    join costi_base c on c.id=s.company_cost_id
    join public.fatture_ricevute n on n.id=s.nota_id
    where n.company_cost_id is null and s.company_cost_id=any(array(select b.id from costi_base b))
    group by s.company_cost_id
  ), compensazioni as materialized (
    select a.cost_id, sum(a.amount) as totale
    from public.previsionale_compensazioni_anticipi($1,(now() at time zone 'Europe/Rome')::date) a
    group by a.cost_id
  ), costi as materialized (
    select c.*,
      round(coalesce(f.totale,c.amount*(1+coalesce(c.vat_rate,0)/100))
        -coalesce(s.totale,0),2) as lordo,
      coalesce(p.totale,0)+coalesce(a.totale,0) as versato
    from costi_base c
    left join fatture f on f.company_cost_id=c.id
    left join pagamenti p on p.cost_id=c.id
    left join storni s on s.company_cost_id=c.id
    left join compensazioni a on a.cost_id=c.id
  ), banca as materialized (
    select quote.* from permesso_fonti permission
    cross join lateral public.fornitore_quote_per_scadenze(permission.company_id)quote
  ), rate as materialized (
    select r.*,coalesce(b.importo,0) quota_banca
    from (select x.* from public.rate_fornitori x where not $3 and x.company_id=$1 and x.company_cost_id=any($2)
          union all select x.* from private.scadenzario_rate_fornitori_aperte($1) x where $3 and x.company_cost_id=any($2)) r
    left join banca b on b.rata_id=r.id and b.costo_id=r.company_cost_id
    join costi_base c on c.id=r.company_cost_id
    where r.company_id=$1 and r.stato<>'stornata'
  ), quote as (
    select c.id as costo, r.id::text as chiave, r.importo as importo,
      nullif(r.scadenza,date '9999-12-31') as data, r.metodo as metodo,
      r.stato='pagata' as pagata,r.quota_banca,
      coalesce(sum(greatest(0,r.importo-r.quota_banca)) filter(where r.stato='pagata') over(partition by c.id),0) as chiuse,
      coalesce(sum(greatest(0,r.importo-r.quota_banca)) filter(where r.stato<>'pagata') over(partition by c.id order by r.scadenza nulls last,r.numero,r.id
        rows between unbounded preceding and 1 preceding),0) as precedente
    from costi c join rate r on r.company_cost_id=c.id
    where r.importo>0
    union all
    select c.id,'totale',c.lordo+coalesce(b.rettifica_totale,0),nullif(c.due_date,date '9999-12-31'),c.payment_method,false,
      coalesce(b.importo,0),0,0
    from costi c left join banca b on b.costo_id=c.id and b.rata_id is null where not exists(select 1 from rate r where r.company_cost_id=c.id)
  )
  select costruita.*
  from costi c join quote q on q.costo=c.id
  cross join lateral (select case when c.is_paid or q.pagata then q.importo
    else least(q.importo,q.quota_banca+greatest(0,c.versato-q.chiuse-q.precedente)) end as importo) p
  cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
    'id',md5('scadenzario:costo:'||c.id::text||':'||q.chiave)::uuid,'company_id',c.company_id,
    'tipo',case when c.supplier_id is null then 'costo_aziendale' else 'pagamento_fornitore' end,
    'direction','uscita','description',c.name,'amount',q.importo,'due_date',q.data,
    'paid_amount',p.importo,
    'status',case when p.importo>=q.importo then 'pagata' when p.importo>0 then 'parziale' else 'da_pagare' end,
    'paid_date',c.paid_date,'payment_method',q.metodo,'cost_id',c.id,'order_id',c.order_id,
    'supplier_id',c.supplier_id,'is_auto_generated',true,'auto_source','fonte_costo',
    'created_at',c.created_at,'updated_at',c.updated_at)) costruita
  where q.importo>0$costi$ using p_company_id,v_costi,v_costi_tutti;

  -- Fatture ricevute non ancora registrate a costo: il pagamento lo dice già la
  -- fattura. Una riga per rata; se il piano non ha importi utili, una riga sola
  -- per il netto a pagare. Senza scadenza la riga entra con la data vuota.
  return query
  with f as (
    select fr.id, fr.company_id, fr.numero_fattura, fr.cedente_ragione_sociale, fr.fornitore_id,
           fr.pagata_il, fr.created_at, fr.updated_at,
           coalesce(fr.netto_a_pagare, fr.totale_documento) as netto,
           case when jsonb_typeof(fr.piano_pagamento) = 'array' then fr.piano_pagamento else '[]'::jsonb end as piano
    from public.fatture_ricevute fr
    where fr.company_id = p_company_id
      and fr.company_cost_id is null
      and coalesce(fr.tipo_documento,'') not in ('TD04','TD08','passive_credit_note')
      and not public.e_autofattura_ricevuta(fr.tipo_documento)
      and coalesce(fr.stato,'') not in ('annullata','scartata','rifiutata','eliminata')
      and coalesce(fr.netto_a_pagare, fr.totale_documento, 0) > 0
      and exists (
        select 1 from public.company_acquisti_impostazioni i
         where i.company_id = p_company_id
           and i.scadenzario_fatture_non_registrate)
  ), righe as (
    select f.*, x.ord,
           nullif((x.e->>'scadenza'), '')::date as data,
           (x.e->>'importo')::numeric as importo,
           public.metodo_da_codice_mp(x.e->>'modalita') as metodo
    from f
    cross join lateral jsonb_array_elements(f.piano) with ordinality as x(e, ord)
    where (x.e->>'importo') ~ '^-?[0-9]+(\.[0-9]+)?$' and (x.e->>'importo')::numeric > 0
    union all
    select f.*, 1 as ord,
           (select nullif((e->>'scadenza'), '')::date from jsonb_array_elements(f.piano) e
             where (e->>'scadenza') is not null order by (e->>'scadenza')::date limit 1) as data,
           f.netto as importo,
           (select public.metodo_da_codice_mp(e->>'modalita') from jsonb_array_elements(f.piano) e
             where (e->>'modalita') is not null limit 1) as metodo
    from f
    where not exists (
      select 1 from jsonb_array_elements(f.piano) e
       where (e->>'importo') ~ '^-?[0-9]+(\.[0-9]+)?$' and (e->>'importo')::numeric > 0)
  )
  select costruita.*
  from (select * from righe where data between p_dal and p_al) r
  cross join lateral jsonb_populate_record(null::public.scadenze, jsonb_build_object(
    'id', md5('scadenzario:fattura:'||r.id::text||':'||r.ord::text)::uuid,
    'company_id', r.company_id,
    'tipo', 'pagamento_fornitore',
    'direction', 'uscita',
    'description', 'Fattura ' || coalesce(nullif(r.numero_fattura,''), 's/n')
                   || ' - ' || coalesce(nullif(r.cedente_ragione_sociale,''), 'Fornitore'),
    'amount', r.importo,
    'due_date', r.data,
    'paid_amount', case when r.pagata_il is not null then r.importo else 0 end,
    'status', case when r.pagata_il is not null then 'pagata' else 'da_pagare' end,
    'paid_date', r.pagata_il,
    'payment_method', r.metodo,
    'supplier_id', r.fornitore_id,
    'fattura_ricevuta_id', r.id,
    'rata_numero', r.ord,
    'is_auto_generated', true,
    'auto_source', 'fonte_fattura',
    'created_at', r.created_at,
    'updated_at', r.updated_at)) costruita;

  if public.ai_is_service_role() or public.user_can_read_accountant_company(p_company_id)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company_id),false)
     or coalesce(public.has_permission_for_company(auth.uid(),'can_view_cruscotto',p_company_id),false) then
    return query
    with permesso_commesse as materialized (
      select p_company_id company_id where
       (public.ai_is_service_role()or public.user_can_read_accountant_company(p_company_id)
        or coalesce(public.has_permission_for_company(auth.uid(),'can_view_orders',p_company_id),false)
        or coalesce(public.has_permission_for_company(auth.uid(),'can_view_cruscotto',p_company_id),false))
       and(not private.commercial_rpc_restricted(p_company_id,array[p_company_id]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null))
    ), rate_tutte as materialized (
      -- Le rate di tutta l'azienda si calcolano comunque insieme: più sotto si tengono le commesse che servono.
      select r.* from permesso_commesse permission
      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r
      where r.amount is null or r.amount>0
    ), commesse_periodo as materialized (
      -- Per una rata del periodo contano tutte le rate della sua commessa: si scalano dalla più vicina.
      select distinct r.order_id from rate_tutte r where nullif(r.expected_date,date '9999-12-31') between p_dal and p_al
    ), rate_uuid as materialized (
      select r.id::uuid id,r.order_id in (select c.order_id from commesse_periodo c) del_periodo
      from rate_tutte r where r.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    ), rate_periodo as materialized (
      select i.id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.id=any(array(select u.id from rate_uuid u where u.del_periodo))
    ), documenti_periodo as materialized (
      select array(select coalesce(p.documento_fiscale_id,p.invoice_id) from rate_periodo p where coalesce(p.documento_fiscale_id,p.invoice_id) is not null
        union select u.id from rate_uuid u where u.del_periodo) ids
    ), rate_ordini as materialized (
      select p.id::text id,p.order_id,p.label,p.invoice_id,p.documento_fiscale_id from rate_periodo p
      union all
      -- Le rate delle altre commesse servono solo se dividono una fattura con una rata del periodo.
      select i.id::text,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id from public.order_installments i
      where i.id=any(array(select x.id from private.scadenzario_rate_dei_documenti(p_company_id,(select d.ids from documenti_periodo d)) x(id)
        join rate_uuid u on u.id=x.id and not u.del_periodo))
    ), rate_documento as materialized (
      select r.id,r.order_id,r.expected_date,r.amount,coalesce(i.documento_fiscale_id::text,i.invoice_id::text,r.id) documento
      from rate_tutte r left join rate_ordini i on i.id=r.id and i.order_id=r.order_id
    ), scadenze_utili as materialized (
      -- Solo gli incassi di quelle commesse o delle loro fatture, in qualunque data: gli altri non spostano le rate del periodo.
      select s,coalesce(substring(s.notes from '\[DOC:([0-9a-f-]{36})\]'),s.invoice_id::text) documento,row_number() over(order by s.id) rn
      from public.scadenze s where s.company_id=p_company_id and s.direction='entrata'
        and s.id=any(array(select x.id from private.scadenzario_incassi_collegati(p_company_id,
          array(select c.order_id from commesse_periodo c),(select d.ids from documenti_periodo d)) x(id)))
    ), saldi_utili as materialized (
      select e.* from (select array_agg((u.s).id order by u.rn) ids from scadenze_utili u group by (u.rn-1)/5000) c
      cross join lateral private.scadenze_saldi_autorizzati(p_company_id,c.ids) e
    ), scadenze_azienda as materialized (
      -- Il saldo può chiudere una scadenza con una nota di credito: per quelle con una commessa conta lo stato scritto in tabella.
      select x.order_id,x.documento,
        -- Di una fattura importata conta tutto: il residuo delle rate non toglie quello che ha già incassato.
        case when x.status='annullata' then 0
          when x.invoice_id is not null then greatest(0,coalesce(x.amount,0))
          when x.status='pagata' then 0
          else greatest(0,coalesce(x.amount,0)-coalesce(x.paid_amount,0)) end aperto,
        case when x.invoice_id is null or x.status='annullata' then 0
          when x.status='pagata' then greatest(0,coalesce(x.amount,0)) else greatest(0,coalesce(x.paid_amount,0)) end pagato_importato
      from (select v.order_id,v.invoice_id,u.documento,v.amount,v.paid_amount,
          case when v.status='annullata' and v.order_id is not null then coalesce((u.s).status,v.status) else v.status end status
        from scadenze_utili u join saldi_utili e on e.id=(u.s).id
        cross join lateral jsonb_populate_record(null::public.scadenze_saldi_operativi,to_jsonb(u.s)||to_jsonb(e)) v) x
    ), collegate as materialized (
      -- Le rate, anche pagate e anche di altre commesse, che portano la fattura di una di queste scadenze.
      select i.order_id,coalesce(i.documento_fiscale_id,i.invoice_id)::text documento from public.order_installments i
      where i.id=any(array(select x.id from private.scadenzario_rate_dei_documenti(p_company_id,array(select distinct s.documento::uuid from scadenze_azienda s
          where s.aperto>0 and s.documento ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')) x(id)))
        and i.order_id in (select r.order_id from rate_tutte r)
    ), ordini as materialized (
      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null
        and o.id=any(array(select c.order_id from commesse_periodo c union select c.order_id from collegate c))
    ), documenti_rate as materialized (
      -- Tutte le fatture già legate a una rata, anche pagata: la loro scadenza non scala le altre rate.
      select c.documento from collegate c where c.order_id in (select o.id from ordini o)
      union select r.id from rate_tutte r
    ), aperto_documento as materialized (
      select s.documento,sum(s.aperto) aperto from scadenze_azienda s where s.aperto>0 and s.documento is not null group by s.documento
    ), aperto_commessa as materialized (
      -- Una rata segnata incassata a mano può essere la stessa fattura importata: quel pagato non si toglie due volte.
      select s.order_id,sum(s.aperto)-least(sum(s.pagato_importato),coalesce((select sum(p.amount) from public.order_installments p
        where p.order_id=s.order_id and p.is_paid and p.documento_fiscale_id is null and p.invoice_id is null),0)) aperto from scadenze_azienda s
      where s.aperto>0 and s.order_id in (select c.order_id from commesse_periodo c)
        and not exists(select 1 from documenti_rate d where d.documento=s.documento) group by s.order_id
    ), dopo_documento as (
      -- Prima la scadenza della sua fattura (anche divisa su più rate, anche di altre commesse)…
      select r.id,r.order_id,r.expected_date,r.amount originale,greatest(0,r.amount-greatest(0,coalesce(ad.aperto,0)
          -coalesce(sum(r.amount) over(partition by r.documento
             order by r.expected_date nulls last,r.id rows between unbounded preceding and 1 preceding),0))) amount,
        coalesce(ad.aperto,0)>0 con_scadenza
      from rate_documento r left join aperto_documento ad on ad.documento=r.documento
    ), da_aggiungere as materialized (
      -- …poi le scadenze della commessa che nessuna rata riconosce, dalla rata più vicina.
      select d.id,d.order_id,d.expected_date,d.con_scadenza or coalesce(ac.aperto,0)>0 ridotta,d.originale,
        case when d.originale is not null then round(greatest(0,d.amount-greatest(0,coalesce(ac.aperto,0)
          -coalesce(sum(d.amount) over(partition by d.order_id order by d.expected_date nulls last,d.id rows between unbounded preceding and 1 preceding),0))),2) end amount
      from dopo_documento d left join aperto_commessa ac on ac.order_id=d.order_id
      where d.order_id in (select c.order_id from commesse_periodo c)
    )
    select costruita.*
    from da_aggiungere r
    join ordini o on o.id=r.order_id
    left join rate_ordini i on i.id=r.id and i.order_id=o.id
    cross join lateral jsonb_populate_record(null::public.scadenze,jsonb_build_object(
      'id',md5('scadenzario:rata:'||r.id)::uuid,'company_id',o.company_id,
      'tipo','incasso_cliente','direction','entrata',
      'description',concat_ws(' — ',coalesce(i.label,'Importo da pianificare'),o.order_code,
        coalesce(o.client_company,o.client_name)),
      'amount',r.amount,'due_date',nullif(r.expected_date,date '9999-12-31'),
      'paid_amount',0,'status','da_pagare','order_id',o.id,'payment_method',o.payment_type,
      'is_auto_generated',true,'auto_source','fonte_commessa',
      'created_at',o.created_at,'updated_at',o.updated_at)) costruita
    where nullif(r.expected_date,date '9999-12-31') between p_dal and p_al
      and case when r.originale is null then not r.ridotta else r.amount>case when r.ridotta then 0.011 else 0 end end;
  end if;
end;
$function$;
