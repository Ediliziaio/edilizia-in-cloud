-- Il testo in produzione il 29/12/2026, prima di 20300201190000: serve solo da confronto.
CREATE OR REPLACE FUNCTION public.scadenzario_fonti(p_company_id uuid)
 RETURNS SETOF scadenze
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- Saldi letti una volta (20290822170600): la vista costa circa 6 s su mille scadenze e prima si leggeva tre volte.
  v_saldi public.scadenze_saldi_operativi[];
  v_costi_con_scadenza uuid[]; v_da_rileggere uuid[]; v_costi_tutti boolean;
begin
  perform public.assert_company_access(p_company_id);
  if not public.ai_is_service_role() and not public.puo_vedere_scadenze(p_company_id) then
    raise exception 'Non hai il permesso di vedere le scadenze.' using errcode = '42501';
  end if;

  select coalesce(array_agg(s), array[]::public.scadenze_saldi_operativi[]) into v_saldi
    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;
  -- Il saldo può chiudere una scadenza con una nota di credito: per quelle, più sotto, conta lo stato scritto in tabella.
  select coalesce(array_agg(distinct s.cost_id) filter(where s.cost_id is not null),'{}'),
         coalesce(array_agg(s.id) filter(where s.status='annullata' and s.direction='entrata' and s.order_id is not null),'{}')
    into v_costi_con_scadenza,v_da_rileggere from unnest(v_saldi) s;
  v_costi_tutti:=private.costi_azienda_tutti_visibili(p_company_id);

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

  return query execute $costi$
  -- Il piano si prepara sull'azienda vera. Quello generico, che Postgres può scegliere dalla sesta chiamata sulla stessa
  -- connessione, si aspetta i costi di un'azienda media e può confrontare ogni costo con ogni quota.
  with permesso_fonti as materialized (
    select $1 company_id where not private.commercial_rpc_restricted($1,array[$1]::uuid[])
      or(coalesce(current_setting('role',true),'')='authenticated'and current_user='authenticated'and auth.uid()is not null)
  ), costi_base as materialized (
    select c.*
    from permesso_fonti permission join public.company_costs c on c.company_id=permission.company_id
    where not $3 and c.company_id=$1 and c.annullato_il is null and c.amount>0 and c.id<>all($2) and not private.spesa_banca_gia_addebitata(c.notes,c.category,c.name,c.is_paid,c.supplier_id)
    union all
    select c.* from permesso_fonti permission cross join lateral private.scadenzario_costi_aperti(permission.company_id,$2) c where $3 and not private.spesa_banca_gia_addebitata(c.notes,c.category,c.name,c.is_paid,c.supplier_id)
  ), fatture as (
    select f.company_cost_id, sum(case
      when f.tipo_documento in ('TD04','TD08','passive_credit_note')
        then -abs(f.totale_documento) else f.totale_documento end) as totale
    from public.fatture_ricevute f
    join costi_base c on c.id=f.company_cost_id
    where f.company_id=$1
      and coalesce(f.stato,'') not in ('annullata','scartata','rifiutata')
    group by f.company_cost_id
  ), pagamenti as (
    select p.cost_id, sum(case when p.direction='uscita' then p.amount else -p.amount end) as totale
    from public.prima_nota_entries p
    join costi_base c on c.id=p.cost_id
    where p.company_id=$1
    group by p.cost_id
  ), storni as (
    select s.company_cost_id, sum(s.importo) as totale
    from public.note_credito_storni s
    join costi_base c on c.id=s.company_cost_id
    join public.fatture_ricevute n on n.id=s.nota_id
    where n.company_cost_id is null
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
    from (select x.* from public.rate_fornitori x where not $3 and x.company_id=$1
          union all select x.* from private.scadenzario_rate_fornitori_aperte($1) x where $3) r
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
  where q.importo>0$costi$ using p_company_id,v_costi_con_scadenza,v_costi_tutti;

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
  from righe r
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
    ), scadenze_azienda as materialized (
      -- Le stesse scadenze lette sopra per i saldi, senza rileggere la tabella.
      select s.order_id, s.direction, coalesce(a.status,s.status) status, s.invoice_id, s.notes,
        coalesce(substring(s.notes from '\[DOC:([0-9a-f-]{36})\]'),s.invoice_id::text) documento,
        -- Di una fattura importata conta tutto: il residuo delle rate non toglie quello che ha già incassato.
        case when s.direction<>'entrata' or coalesce(a.status,s.status)='annullata' then 0
          when s.invoice_id is not null then greatest(0,coalesce(s.amount,0))
          when coalesce(a.status,s.status)='pagata' then 0
          else greatest(0,coalesce(s.amount,0)-coalesce(s.paid_amount,0)) end aperto,
        case when s.direction<>'entrata' or s.invoice_id is null or coalesce(a.status,s.status)='annullata' then 0
          when coalesce(a.status,s.status)='pagata' then greatest(0,coalesce(s.amount,0)) else greatest(0,coalesce(s.paid_amount,0)) end pagato_importato
      from unnest(v_saldi) s
      left join (select x.id,x.status from public.scadenze x where x.company_id=p_company_id and x.id=any(v_da_rileggere)) a on a.id=s.id
    ), rate_commesse as materialized (
      -- Calcolate una volta (20290822170600): dentro il giro riga per riga costavano 9 s.
      select r.* from permesso_commesse permission
      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r
      -- Subito: per queste commesse non serve caricare nient'altro.
      where r.amount is null or r.amount>0
    ), ordini as materialized (
      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null and o.id=any(array(select r.order_id from rate_commesse r))
    ), rate_ordini as materialized (
      -- Solo le rate delle commesse da incassare: confrontando gli id come testo si leggeva
      -- tutta la tabella, di ogni azienda, con le regole di accesso riga per riga.
      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.id=any(array(select r.id::uuid from rate_commesse r where r.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
    ), documenti_rate as materialized (
      -- Tutte le fatture già legate a una rata, anche pagata: la loro scadenza non scala le altre rate.
      select distinct coalesce(i.documento_fiscale_id,i.invoice_id)::text documento from public.order_installments i
      where i.order_id=any(array(select o.id from ordini o)) and coalesce(i.documento_fiscale_id,i.invoice_id) is not null
      union select r.id from rate_commesse r
    ), aperto_documento as materialized (
      select s.documento,sum(s.aperto) aperto from scadenze_azienda s where s.aperto>0 and s.documento is not null group by s.documento
    ), aperto_commessa as materialized (
      -- Una rata segnata incassata a mano può essere la stessa fattura importata: quel pagato non si toglie due volte.
      select s.order_id,sum(s.aperto)-least(sum(s.pagato_importato),coalesce((select sum(p.amount) from public.order_installments p
        where p.order_id=s.order_id and p.is_paid and p.documento_fiscale_id is null and p.invoice_id is null),0)) aperto from scadenze_azienda s
      where s.aperto>0 and s.order_id is not null and not exists(select 1 from documenti_rate d where d.documento=s.documento) group by s.order_id
    ), dopo_documento as (
      -- Prima la scadenza della sua fattura (anche divisa su più rate)…
      select r.id,r.order_id,r.expected_date,r.amount originale,greatest(0,r.amount-greatest(0,coalesce(ad.aperto,0)
          -coalesce(sum(r.amount) over(partition by coalesce(i.documento_fiscale_id::text,i.invoice_id::text,r.id)
             order by r.expected_date nulls last,r.id rows between unbounded preceding and 1 preceding),0))) amount,
        coalesce(ad.aperto,0)>0 con_scadenza
      from rate_commesse r left join rate_ordini i on i.id=r.id and i.order_id=r.order_id
      left join aperto_documento ad on ad.documento=coalesce(i.documento_fiscale_id::text,i.invoice_id::text,r.id)
    ), da_aggiungere as materialized (
      -- …poi le scadenze della commessa che nessuna rata riconosce, dalla rata più vicina.
      select d.id,d.order_id,d.expected_date,d.con_scadenza or coalesce(ac.aperto,0)>0 ridotta,d.originale,
        case when d.originale is not null then round(greatest(0,d.amount-greatest(0,coalesce(ac.aperto,0)
          -coalesce(sum(d.amount) over(partition by d.order_id order by d.expected_date nulls last,d.id rows between unbounded preceding and 1 preceding),0))),2) end amount
      from dopo_documento d left join aperto_commessa ac on ac.order_id=d.order_id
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
    where case when r.originale is null then not r.ridotta else r.amount>case when r.ridotta then 0.011 else 0 end end;
  end if;
end;
$function$
;
