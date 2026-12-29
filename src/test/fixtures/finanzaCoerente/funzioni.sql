-- Corpi com'erano in produzione il 28/12/2026, prima delle correzioni. Letti dal catalogo, non scritti a mano.
set check_function_bodies = off;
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
    where not $3 and c.company_id=$1 and c.annullato_il is null and c.amount>0 and c.id<>all($2)
    union all
    select c.* from permesso_fonti permission cross join lateral private.scadenzario_costi_aperti(permission.company_id,$2) c where $3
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
      select s.order_id, s.direction, coalesce(a.status,s.status) status, s.invoice_id, s.notes
      from unnest(v_saldi) s
      left join (select x.id,x.status from public.scadenze x where x.company_id=p_company_id and x.id=any(v_da_rileggere)) a on a.id=s.id
    ), rate_commesse as materialized (
      -- Calcolate una volta (20290822170600): dentro il giro riga per riga costavano 9 s.
      select r.* from permesso_commesse permission
      cross join lateral public.cruscotto_rate_da_incassare(permission.company_id) r
      -- Subito: per queste commesse non serve caricare nient'altro.
      where (r.amount is null or r.amount>0) and not exists(select 1 from scadenze_azienda s
        where s.order_id=r.order_id and s.direction='entrata' and s.status<>'annullata')
    ), ordini as materialized (
      select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null and o.id=any(array(select r.order_id from rate_commesse r))
    ), rate_ordini as materialized (
      -- Solo le rate delle commesse da incassare: confrontando gli id come testo si leggeva
      -- tutta la tabella, di ogni azienda, con le regole di accesso riga per riga.
      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.id=any(array(select r.id::uuid from rate_commesse r where r.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
    )
    select costruita.*
    from rate_commesse r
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
    where (r.amount is null or r.amount>0)
      and not exists(select 1 from scadenze_azienda s where s.invoice_id=i.invoice_id)
      and not exists(select 1 from scadenze_azienda s where s.notes like '%[DOC:'||coalesce(i.documento_fiscale_id::text,r.id)||']%');
  end if;
end;
$function$;

CREATE OR REPLACE FUNCTION public.rate_da_incassare(p_company uuid)
 RETURNS TABLE(order_id uuid, installment_id uuid, expected_date date, residuo numeric, finanziamento boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with crediti_misura as materialized (
    select * from private.scadenzario_crediti_a_misura(p_company)
  ), o as (
    select o.id,
           case when o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura'
             then coalesce((select sum(c.credito_lordo) from crediti_misura c where c.order_id=o.id),0)
             else round((coalesce(o.total_amount, 0)
                  + coalesce((select sum(coalesce(v.impatto_economico, 0)) from public.ordini_variazione v
                               where v.order_id = o.id and v.status = 'approvato'), 0))
                 * (1 + coalesce(o.vat_rate, 22) / 100), 2)
           - case when o.payment_type = 'financing' and o.financing_cost_mode is distinct from 'separato' then coalesce(o.financing_cost, 0) else 0 end - round(coalesce((select sum(um.importo) from public.unita_movimenti um join public.unita_immobiliari ui on ui.id=um.unita_id where ui.order_id=o.id and ui.company_id=o.company_id and um.tipo='permuta' and um.stornato_at is null),0)*(1+coalesce(o.vat_rate,22)/100),2) end as totale
      from public.orders o
     where o.company_id = p_company and o.deleted_at is null
  ),
  -- Le unità che nessuno ha ancora comprato: il loro totale è il listino.
  vendita as (
    select ui.order_id
      from public.unita_immobiliari ui
     where ui.company_id = p_company and ui.stato_vendita::text in ('libera','prenotata')
  ),
  -- Le stesse righe di rate_importi e rate_incassi, ma i crediti a misura si
  -- leggono da crediti_misura: chiamandole si ricalcolavano altre tre volte.
  r as (
    select p.* from private.rate_importi_del_piano(p_company) p
    union all
    select coalesce(c.documento_id,c.invoice_id),c.order_id,'balance'::text,
           case when c.documento_id is not null then c.da_pagare_originale else c.credito_lordo end,
           c.pagato_lordo>=c.credito_lordo,c.pagato_il,c.scadenza,c.documento_id,c.invoice_id
      from crediti_misura c join public.orders oo on oo.id=c.order_id
     where oo.order_type='appaltatore_lavoro' and oo.valorizzazione='a_misura'
  ),
  incassato as (
    select x.order_id, sum(x.importo) as i from (
      select p.order_id,p.importo from private.rate_incassi_del_piano(p_company) p
      union all
      select c.order_id,c.pagato_lordo from crediti_misura c join public.orders oo on oo.id=c.order_id
       where oo.order_type='appaltatore_lavoro' and oo.valorizzazione='a_misura' and c.pagato_lordo>0
    ) x group by x.order_id
  ),
  righe as (
    select r.order_id, r.installment_id, r.expected_date,
           greatest(0, r.importo - coalesce((select q.incassato+q.non_esigibile from private.quote_fattura_rate(d.id) q where q.rata_id=r.installment_id and q.order_id=r.order_id),d.importo_pagato,0)
                     - case when d.id is null or exists(select 1 from private.quote_fattura_rate(d.id) q where q.rata_id=r.installment_id and q.order_id=r.order_id and round(q.quota_lorda,2)=round(r.importo,2)) and not exists(select 1 from public.order_installments qi left join r eff on eff.installment_id=qi.id and eff.order_id=qi.order_id where qi.order_id=r.order_id and qi.documento_quota_lorda is not null and (eff.importo is null or round(qi.documento_quota_lorda,2) is distinct from round(qi.amount,2) or round(qi.documento_quota_lorda,2) is distinct from round(eff.importo,2))) then 0 else public.documento_stornato_totale(d.id) end) as residuo,
           r.type = 'financing' as finanziamento
      from r left join public.documenti_fiscali d on d.id = r.documento_fiscale_id
     where not r.is_paid and not exists(select 1 from public.orders oo where oo.id=r.order_id and oo.order_type='appaltatore_lavoro' and oo.valorizzazione='a_misura')
       -- Unità ancora in vendita: solo le rate scritte a mano, non quelle
       -- ricostruite dalle colonne-riassunto (sarebbero il listino).
       and (not exists(select 1 from vendita v where v.order_id = r.order_id)
            or exists(select 1 from public.order_installments i2 where i2.id = r.installment_id))
    union all
    select c.order_id,coalesce(c.documento_id,c.invoice_id),c.scadenza,greatest(0,c.credito_lordo-c.pagato_lordo),false
      from crediti_misura c join public.orders oo on oo.id=c.order_id
     where oo.order_type='appaltatore_lavoro' and oo.valorizzazione='a_misura'
    union all
    -- La parte del totale che nessuna rata copre: piano senza saldo, variante dopo il saldo pagato,
    -- o commessa senza alcun piano (deve tutto il suo totale).
    -- Mai per un'unità ancora in vendita: il suo totale è il listino, non un credito.
    select s.order_id, null::uuid, null::date, s.scoperto, false
      from (select o.id as order_id, round(o.totale - coalesce(sum(r.importo), 0), 2) as scoperto
              from o left join r on r.order_id = o.id
             group by o.id, o.totale) s
     where s.scoperto > 0
       and not exists(select 1 from vendita v where v.order_id = s.order_id)
  ),
  ordinate as (
    select righe.*,
           sum(righe.residuo) over (partition by righe.order_id
                                    order by righe.expected_date nulls last, righe.installment_id nulls last
                                    rows unbounded preceding) as cumulato
      from righe
  )
  -- Mai oltre il totale meno l'incassato: l'eccedenza del piano si toglie dalle rate più lontane.
  select ord.order_id, ord.installment_id, ord.expected_date,
         greatest(0, least(ord.residuo, greatest(0, o.totale - coalesce(inc.i, 0)) - (ord.cumulato - ord.residuo))),
         ord.finanziamento
    from ordinate ord
    join o on o.id = ord.order_id
    left join incassato inc on inc.order_id = ord.order_id
$function$;

CREATE OR REPLACE FUNCTION private.rate_importi_del_piano(p_company uuid)
 RETURNS TABLE(installment_id uuid, order_id uuid, type text, importo numeric, is_paid boolean, paid_date date, expected_date date, documento_fiscale_id uuid, invoice_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
begin
  if auth.uid() is not null and not coalesce(public.user_can_access_company(p_company), false) then
    raise exception 'Accesso non autorizzato a questa azienda.' using errcode = '42501';
  end if;
  return query
  with o as (
    select o.id, coalesce(o.total_amount, 0) tot, coalesce(o.vat_rate, 22) iva,
           case when o.payment_type = 'financing' and o.financing_cost_mode is null then coalesce(o.financing_cost, 0) else 0 end fc,
           case when o.payment_type = 'financing' and o.financing_cost_mode = 'trattenuto' then coalesce(o.financing_cost, 0) else 0 end trattenuta
      from public.orders o
     where o.company_id = p_company and o.deleted_at is null
       and not (o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura')
  ),
  var as (
    select v.order_id, coalesce(v.impatto_economico, 0) imp,
           coalesce(v.offline_signed_on::date, v.firmato_il::date, v.approval_recorded_at::date,
                    v.richiesto_il::date, v.created_at::date) as il
      from public.ordini_variazione v join o on o.id = v.order_id
     where v.status = 'approvato'
  ),
  src as (
    select i.id, i.order_id, i.type::text as type, i.position, i.amount, i.is_paid, i.paid_date, i.expected_date,
           i.documento_fiscale_id, i.invoice_id
      from public.order_installments i join o on o.id = i.order_id
    union all
    select md5(oo.id::text || ':' || l.tipo || ':' || l.pos)::uuid, oo.id, l.tipo, l.pos, l.importo, l.pagata,
           l.pagata_il, l.attesa_il, null::uuid, null::uuid
      from public.orders oo join o on o.id = oo.id
      cross join lateral (values
        ('deposit', 0, coalesce(oo.deposit_amount, 0), coalesce(oo.deposit_paid, false), oo.deposit_paid_date, oo.deposit_expected_date),
        ('deposit', 1, coalesce(oo.deposit_2_amount, 0), coalesce(oo.deposit_2_paid, false), oo.deposit_2_paid_date, oo.deposit_2_expected_date),
        ('financing', 2, coalesce(oo.financing_amount, 0), coalesce(oo.financing_paid, false), oo.financing_paid_date, oo.financing_expected_date),
        ('balance', 3, coalesce(oo.balance_amount, 0), coalesce(oo.balance_paid, false), oo.balance_paid_date, oo.balance_expected_date)
      ) l(tipo, pos, importo, pagata, pagata_il, attesa_il)
     where not exists (select 1 from public.order_installments x where x.order_id = oo.id)
       and (l.importo > 0 or l.tipo = 'balance')
       and case when coalesce(oo.payment_type, 'standard') = 'standard' then l.tipo <> 'financing'
                else l.pos <> 1 end
       and (coalesce(oo.deposit_amount, 0) + coalesce(oo.deposit_2_amount, 0) + coalesce(oo.financing_amount, 0)
            + coalesce(oo.balance_amount, 0)) > 0
  ),
  r0 as (
    select s.*, row_number() over (partition by s.order_id
                                   order by (s.type = 'balance') desc, s.position desc nulls last, s.id desc) as rn
      from src s
  ),
  r1 as (
    select r0.*, (r0.type = 'balance' and r0.rn = 1) as finale,
           sum(case when r0.type = 'balance' and r0.rn = 1 then 0 else coalesce(r0.amount, 0) end)
             over (partition by r0.order_id) as altre
      from r0
  ),
  r2 as (
    select r1.*, o.fc, o.trattenuta,
           round(round((o.tot + coalesce((select sum(var.imp) from var
                                          where var.order_id = r1.order_id
                                            and (not (r1.finale and coalesce(r1.is_paid, false) and r1.paid_date is not null)
                                                 or var.il <= r1.paid_date)), 0)) * (1 + o.iva / 100), 2)
                 - r1.altre - o.fc, 2) as saldo_grezzo
      from r1 join o on o.id = r1.order_id
  ),
  r3 as (
    select r2.*,
           case when r2.trattenuta > 0 then r2.trattenuta else least(greatest(0, -max(case when r2.finale then r2.saldo_grezzo end) over (partition by r2.order_id)), r2.fc) end as avanzo
      from r2
  )
  select r3.id, r3.order_id, r3.type::text,
         case when r3.finale then greatest(0, r3.saldo_grezzo)
              when r3.type = 'financing' then greatest(0, coalesce(r3.amount, 0) - r3.avanzo)
              else coalesce(r3.amount, 0) end,
         coalesce(r3.is_paid, false), r3.paid_date, r3.expected_date, r3.documento_fiscale_id, r3.invoice_id
    from r3;
end $function$;

CREATE OR REPLACE FUNCTION private.rate_incassi_del_piano(p_company uuid)
 RETURNS TABLE(order_id uuid, installment_id uuid, data date, importo numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with r as (select x.* from private.rate_importi_del_piano(p_company) x join public.orders o on o.id=x.order_id where not exists(select 1 from public.order_installments qi where qi.id=x.installment_id and qi.documento_quota_lorda is not null) and not (o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura') and not exists(select 1 from public.unita_immobiliari u where u.order_id=o.id)),
  mv as (
    select m.documento_id, m.data_movimento, m.importo
      from public.movimenti_cassa_native m
     where m.company_id = p_company and m.tipo = 'incasso' and m.documento_id is not null
  ),
  tot as (select mv.documento_id, sum(mv.importo) as t, max(mv.data_movimento) as ultima from mv group by mv.documento_id)
  select r.order_id, r.installment_id, coalesce(r.paid_date, r.expected_date), r.importo
    from r where r.is_paid and r.documento_fiscale_id is null
  union all
  select r.order_id, r.installment_id, mv.data_movimento, mv.importo
    from r join mv on mv.documento_id = r.documento_fiscale_id
  union all
  select r.order_id, r.installment_id, coalesce(r.paid_date, t.ultima), r.importo - t.t
    from r join tot t on t.documento_id = r.documento_fiscale_id
   where r.is_paid and r.importo <> t.t and abs(r.importo - t.t) <= 0.011
  union all
  select q.order_id,q.rata_id,m.data_movimento,
    greatest(0,least(q.fine,m.cumulato)-greatest(q.inizio,m.cumulato-m.importo))
  from (select mm.*,sum(mm.importo) over(partition by mm.documento_id order by mm.data_movimento,mm.created_at,mm.id) as cumulato
    from public.movimenti_cassa_native mm where mm.company_id=p_company and mm.tipo='incasso') m
  cross join lateral private.quote_fattura_rate(m.documento_id) q
  where greatest(0,least(q.fine,m.cumulato)-greatest(q.inizio,m.cumulato-m.importo))>0
  union all
  select o.id,m.documento_id,m.data_movimento,m.importo-coalesce((select sum(greatest(0,least(q.fine,m.cumulato)-greatest(q.inizio,m.cumulato-m.importo))) from private.quote_fattura_rate(m.documento_id) q),0)
  from (select mm.*,sum(mm.importo) over(partition by mm.documento_id order by mm.data_movimento,mm.created_at,mm.id) as cumulato
    from public.movimenti_cassa_native mm where mm.company_id=p_company and mm.tipo='incasso') m
  join public.documenti_fiscali df on df.id=m.documento_id join public.orders o on o.id=df.ordine_id
  where o.company_id=p_company and o.deleted_at is null and not (o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura')
    and not exists(select 1 from public.unita_immobiliari u where u.order_id=o.id)
    and not exists(select 1 from public.order_installments i where i.documento_fiscale_id=df.id and i.documento_quota_lorda is null)
  union all
  select pn.order_id,pn.id,pn.entry_date,pn.amount
    from public.prima_nota_entries pn join public.unita_immobiliari u on u.order_id=pn.order_id and u.company_id=pn.company_id
    join public.orders o on o.id=u.order_id and o.deleted_at is null
   where pn.company_id=p_company and pn.direction='entrata' and pn.reversal_of is null
     and not exists(select 1 from public.prima_nota_entries r where r.reversal_of=pn.id)
$function$;

CREATE OR REPLACE FUNCTION private.quote_fattura_rate(p_documento uuid)
 RETURNS TABLE(rata_id uuid, order_id uuid, documento_id uuid, quota_lorda numeric, quota_esigibile numeric, incassato numeric, residuo numeric, non_esigibile numeric, inizio numeric, fine numeric, incassata_il date)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 WITH b AS (
  SELECT i.id,i.order_id,d.id AS doc,i.documento_quota_lorda AS quota,
   round(i.documento_quota_offset * greatest(0,d.totale_da_pagare-public.documento_stornato_totale(d.id))/nullif(d.totale_documento,0),2) AS a,
   round((i.documento_quota_offset+i.documento_quota_lorda) * greatest(0,d.totale_da_pagare-public.documento_stornato_totale(d.id))/nullif(d.totale_documento,0),2) AS z,
   CASE WHEN d.stato IN ('bozza','annullata','stornata') OR d.deleted_at IS NOT NULL THEN 0 ELSE greatest(0,coalesce(d.importo_pagato,0)) END AS pagato
  FROM public.order_installments i JOIN public.documenti_fiscali d ON d.id=i.documento_fiscale_id
  WHERE d.id=p_documento AND i.documento_quota_lorda IS NOT NULL
 ) SELECT id,order_id,doc,quota,z-a,least(z-a,greatest(0,pagato-a)),
 greatest(0,(z-a)-least(z-a,greatest(0,pagato-a))),greatest(0,quota-(z-a)),a,z,
 CASE WHEN pagato>=z AND z>a THEN (SELECT min(m.data_movimento) FROM (
 SELECT mm.data_movimento,sum(mm.importo) OVER(ORDER BY mm.data_movimento,mm.created_at,mm.id) AS cumulato
 FROM public.movimenti_cassa_native mm WHERE mm.documento_id=doc AND mm.tipo='incasso') m WHERE m.cumulato>=z) END FROM b;
$function$;

CREATE OR REPLACE FUNCTION public.documento_stornato_totale(p_documento_id uuid)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(sum(abs(coalesce(nc.totale_da_pagare, nc.totale_documento, 0))), 0)
  from public.documenti_fiscali nc
  where nc.documento_correlato_id=p_documento_id
    and nc.tipo='nota_credito'
    and nc.stato not in ('bozza','annullata','rifiutata')
    and upper(btrim(coalesce(nc.sdi_stato,'')))<>'NS'
    and nc.deleted_at is null
$function$;

CREATE OR REPLACE FUNCTION public.allinea_rata_da_fattura()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  r record;
  v_saldata boolean;
  v_era_saldata boolean;
  v_emessa_ora boolean := OLD.stato = 'bozza' AND NEW.stato NOT IN ('bozza', 'annullata');
  v_quante integer;
  v_candidata uuid;
BEGIN
  IF EXISTS(SELECT 1 FROM public.order_installments i WHERE i.documento_fiscale_id=NEW.id AND i.documento_quota_lorda IS NOT NULL) THEN
    IF NEW.stato IN ('annullata','stornata') OR NEW.deleted_at IS NOT NULL THEN
      UPDATE public.order_installments SET documento_fiscale_id=NULL,documento_quota_lorda=NULL,documento_quota_offset=NULL,is_paid=false,paid_date=NULL WHERE documento_fiscale_id=NEW.id;
    ELSE PERFORM private.sincronizza_quote_fattura(NEW.id); END IF;
    RETURN NEW;
  END IF;
  -- Annullata o cancellata: la rata torna libera per un'altra fattura.
  IF NEW.stato IN ('annullata', 'stornata') OR NEW.deleted_at IS NOT NULL THEN
    UPDATE public.order_installments SET documento_fiscale_id = NULL WHERE documento_fiscale_id = NEW.id;
    RETURN NEW;
  END IF;

  v_saldata := NEW.stato = 'pagata'
    OR (coalesce(NEW.totale_da_pagare, 0) > 0 AND coalesce(NEW.importo_pagato, 0) >= NEW.totale_da_pagare - 0.01);
  v_era_saldata := OLD.stato = 'pagata'
    OR (coalesce(OLD.totale_da_pagare, 0) > 0 AND coalesce(OLD.importo_pagato, 0) >= OLD.totale_da_pagare - 0.01);

  -- Emessa per una commessa ma senza rata: si lega alla rata con lo stesso
  -- importo, se è una sola (a pari merito non si indovina).
  IF v_emessa_ora AND NEW.ordine_id IS NOT NULL
     AND NEW.tipo IN ('fattura', 'fattura_pa', 'parcella', 'fattura_accompagnatoria',
                      'acconto_fattura', 'acconto_parcella', 'fattura_differita_b', 'fattura_riepilogativa')
     AND NOT EXISTS (SELECT 1 FROM public.order_installments WHERE documento_fiscale_id = NEW.id) THEN
    SELECT count(*), (array_agg(oi.id))[1] INTO v_quante, v_candidata
      FROM public.order_installments oi
     WHERE oi.order_id = NEW.ordine_id
       AND oi.documento_fiscale_id IS NULL
       AND oi.invoice_id IS NULL
       AND oi.type <> 'financing'
       AND (abs(oi.amount - coalesce(NEW.totale_documento, 0)) <= 0.01
            OR abs(oi.amount - coalesce(NEW.totale_da_pagare, 0)) <= 0.01);
    IF v_quante = 1 THEN
      -- Il trigger della rata allinea i due stati.
      UPDATE public.order_installments SET documento_fiscale_id = NEW.id WHERE id = v_candidata;
      RETURN NEW;
    END IF;
  END IF;

  SELECT id, is_paid, amount INTO r FROM public.order_installments WHERE documento_fiscale_id = NEW.id;
  IF NOT FOUND THEN RETURN NEW; END IF;

  -- la rata è incassata quando i soldi arrivati sulla fattura coprono la rata (una fattura più
  -- piccola lascia da incassare la differenza)
  IF v_saldata AND NOT r.is_paid AND coalesce(NEW.importo_pagato, 0) >= coalesce(r.amount, 0) - 0.01 THEN
    UPDATE public.order_installments
       SET is_paid = true,
           paid_date = coalesce(
             (SELECT max(m.data_movimento) FROM public.movimenti_cassa_native m
               WHERE m.documento_id = NEW.id AND m.tipo = 'incasso'),
             (now() AT TIME ZONE 'Europe/Rome')::date)
     WHERE id = r.id AND is_paid = false;
  ELSIF NOT v_saldata AND v_era_saldata AND r.is_paid THEN
    UPDATE public.order_installments SET is_paid = false, paid_date = NULL
     WHERE id = r.id AND is_paid = true;
  ELSIF v_emessa_ora AND r.is_paid AND NOT v_saldata THEN
    -- Incassata prima che la fattura esistesse: l'incasso va sulla fattura ora.
    PERFORM public.incassa_fattura_da_rata(r.id);
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.cg_crediti_clienti_al(p_company uuid, p_rif date)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with emesse as (
    select f.*,
           i.payment_date as data_incasso_fattura,
           coalesce(i.total, 0) as totale_fattura,
           coalesce(i.paid_amount, 0) as incassato_fattura,
           d.pagato_at::date as data_incasso_documento,
           coalesce(d.totale_da_pagare, d.totale_documento, 0) as totale_documento
      from private.cg_fatture_emesse_fonti f
      left join public.invoices i on f.origine = 'invoices' and i.id = f.id
      left join public.documenti_fiscali d on f.origine = 'documenti_fiscali' and d.id = f.id
     where f.company_id = p_company and f.data <= p_rif
  ), righe as (
    select p.invoice_id,
           sum(p.amount) as tutte,
           sum(p.amount) filter (where p.payment_date <= p_rif) as entro
      from public.invoice_payments p
     where p.company_id = p_company
     group by p.invoice_id
  ), rimborsi as (
    -- Note di credito con scadenze di rimborso: quanto resta da rimborsare alla data.
    -- Una nota con le sole scadenze annullate resta col suo residuo, come prima.
    select s.invoice_id,
           sum(greatest(coalesce(s.amount, 0) - case
                 when s.paid_date is not null and s.paid_date > p_rif then 0
                 when s.status = 'pagata' then coalesce(s.amount, 0)
                 else coalesce(s.paid_amount, 0) end, 0)) as da_rimborsare
      from public.scadenze s
     where s.company_id = p_company and s.direction = 'uscita' and s.invoice_id is not null
       and s.status not in ('annullata', 'cancelled')
     group by s.invoice_id
  )
  select coalesce(sum(
    case
      when e.origine = 'invoices' and e.document_type = 'credit_note' and rb.invoice_id is not null
        then -rb.da_rimborsare
      when e.origine = 'invoices' then e.segno * greatest(e.totale_fattura - case
          -- Il più alto tra gli incassi registrati nell'app fino alla data e l'incassato
          -- della fattura (meno gli incassi registrati dopo la data).
          when r.invoice_id is not null then greatest(coalesce(r.entro, 0),
            case when e.data_incasso_fattura is null or e.data_incasso_fattura <= p_rif
                 then greatest(e.incassato_fattura - (r.tutte - coalesce(r.entro, 0)), 0) else 0 end)
          when e.data_incasso_fattura is null or e.data_incasso_fattura <= p_rif then e.incassato_fattura
          else 0 end, 0)
      when e.origine = 'documenti_fiscali' and e.data_incasso_documento > p_rif
        then e.segno * e.totale_documento
      else e.segno * e.residuo
    end), 0)
    from emesse e
    left join righe r on r.invoice_id = e.id
    left join rimborsi rb on rb.invoice_id = e.id
$function$;

CREATE OR REPLACE FUNCTION public.genera_numero_documento_native(p_company_id uuid, p_tipo text, p_anno integer DEFAULT (EXTRACT(year FROM now()))::integer)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_prefisso text; v_contatore integer; v_ana public.anagrafica_azienda%rowtype; v_condivisa boolean; v_formato text;
begin
  select * into v_ana from public.anagrafica_azienda where company_id = p_company_id for update;
  if not found then raise exception 'Anagrafica azienda non trovata per company_id: %', p_company_id; end if;
  v_condivisa := (p_tipo = 'nota_credito' and coalesce(v_ana.nc_serie_condivisa, false));
  case p_tipo
    when 'fattura', 'fattura_pa', 'autofattura', 'nota_debito', 'fattura_riepilogativa',
         'reverse_charge_interno','integrazione_servizi_estero', 'integrazione_beni_ue', 'integrazione_beni_extra_ue' then
      v_prefisso := coalesce(v_ana.prefisso_fattura, 'FT');
      if coalesce(v_ana.anno_corrente_fattura, 0) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_fattura = 1, anno_corrente_fattura = p_anno where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_fattura = ultimo_numero_fattura + 1 where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
      end if;
    when 'nota_credito' then
      if v_condivisa then
        v_prefisso := coalesce(v_ana.prefisso_fattura, 'FT');
        if coalesce(v_ana.anno_corrente_fattura, 0) < p_anno then
          update public.anagrafica_azienda set ultimo_numero_fattura = 1, anno_corrente_fattura = p_anno where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
        else
          update public.anagrafica_azienda set ultimo_numero_fattura = ultimo_numero_fattura + 1 where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
        end if;
      else
        v_prefisso := coalesce(v_ana.prefisso_nc, 'NC');
        -- come le fatture: a inizio anno la serie delle note riparte da 1
        if p_anno < coalesce(v_ana.anno_corrente_nc, p_anno) then
          -- Datata a un anno già chiuso: il numero seguente di quell'anno, senza toccare il contatore.
          select coalesce(max(d.numero_progressivo), 0) + 1 into v_contatore from public.documenti_fiscali d
           where d.company_id = p_company_id and d.tipo = 'nota_credito' and d.anno = p_anno and d.numero not like 'Bozza %';
        elsif coalesce(v_ana.anno_corrente_nc, 0) < p_anno then
          update public.anagrafica_azienda set ultimo_numero_nc = 1, anno_corrente_nc = p_anno where company_id = p_company_id returning ultimo_numero_nc into v_contatore;
        else
          update public.anagrafica_azienda set ultimo_numero_nc = coalesce(ultimo_numero_nc, 0) + 1 where company_id = p_company_id returning ultimo_numero_nc into v_contatore;
        end if;
      end if;
    when 'ddt' then
      v_prefisso := coalesce(v_ana.prefisso_ddt, 'DDT');
      -- Come le altre serie: a inizio anno riparte da 1. Senza anno della serie si prosegue, per non ripetere numeri.
      if p_anno < coalesce(v_ana.anno_corrente_ddt, p_anno) then
        select coalesce(max(d.numero_progressivo), 0) + 1 into v_contatore from public.documenti_fiscali d
         where d.company_id = p_company_id and d.tipo = 'ddt' and d.anno = p_anno;
      elsif coalesce(v_ana.anno_corrente_ddt, p_anno) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_ddt = 1, anno_corrente_ddt = p_anno where company_id = p_company_id returning ultimo_numero_ddt into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_ddt = coalesce(ultimo_numero_ddt, 0) + 1, anno_corrente_ddt = p_anno where company_id = p_company_id returning ultimo_numero_ddt into v_contatore;
      end if;
    when 'preventivo' then
      v_prefisso := coalesce(v_ana.prefisso_preventivo, 'PRV');
      if coalesce(v_ana.anno_corrente_preventivo, 0) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_preventivo = 1, anno_corrente_preventivo = p_anno where company_id = p_company_id returning ultimo_numero_preventivo into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_preventivo = ultimo_numero_preventivo + 1 where company_id = p_company_id returning ultimo_numero_preventivo into v_contatore;
      end if;
    when 'proforma' then
      v_prefisso := coalesce(v_ana.prefisso_proforma, 'PF');
      if coalesce(v_ana.anno_corrente_proforma, 0) < p_anno then
        update public.anagrafica_azienda set ultimo_numero_proforma = 1, anno_corrente_proforma = p_anno where company_id = p_company_id returning ultimo_numero_proforma into v_contatore;
      else
        update public.anagrafica_azienda set ultimo_numero_proforma = ultimo_numero_proforma + 1 where company_id = p_company_id returning ultimo_numero_proforma into v_contatore;
      end if;
    else
      v_prefisso := 'DOC';
      update public.anagrafica_azienda set ultimo_numero_fattura = ultimo_numero_fattura + 1 where company_id = p_company_id returning ultimo_numero_fattura into v_contatore;
  end case;
  -- Il modello vale per la serie delle fatture E per quella delle note di credito
  -- (sia condivisa sia propria). DDT, preventivi e proforma restano al predefinito.
  if p_tipo in ('fattura','fattura_pa','autofattura','nota_debito','fattura_riepilogativa',
                'reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue',
                'nota_credito') then
    v_formato := v_ana.formato_numero;
  end if;
  return public.formatta_numero_documento(v_formato, v_prefisso, v_contatore, p_anno);
end;
$function$;

CREATE OR REPLACE FUNCTION public.documento_numero_nella_serie(p_company_id uuid, p_tipo text, p_anno integer, p_numero_progressivo integer DEFAULT NULL::integer, p_escludi_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(numero text, numero_progressivo integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  c_serie_ft constant text[] := array['fattura','fattura_pa','nota_debito','autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'];
  v_ana        public.anagrafica_azienda%rowtype;
  v_condivisa  boolean;
  v_fatture    boolean;
  v_serie      text[];
  v_prefisso   text;
  v_formato    text;
  v_prog       integer;
  v_giri       integer := 0;
begin
  select * into v_ana from public.anagrafica_azienda a where a.company_id = p_company_id for update;
  if not found then
    raise exception 'Anagrafica azienda non configurata: completala in Impostazioni → Fatturazione.'
      using errcode = 'P0002';
  end if;
  v_condivisa := coalesce(v_ana.nc_serie_condivisa, false);
  v_fatture   := p_tipo <> 'nota_credito' or v_condivisa;
  if v_fatture then
    v_serie    := c_serie_ft || case when v_condivisa then array['nota_credito'] else array[]::text[] end;
    v_prefisso := coalesce(v_ana.prefisso_fattura, 'FT');
    v_formato  := v_ana.formato_numero;
  else
    v_serie    := array['nota_credito'];
    v_prefisso := coalesce(v_ana.prefisso_nc, 'NC');
    v_formato  := v_ana.formato_numero;
  end if;
  if p_numero_progressivo is not null then
    if p_numero_progressivo < 1 then
      raise exception 'Il numero della fattura parte da 1.' using errcode = '22023';
    end if;
    v_prog := p_numero_progressivo;
  elsif v_fatture and p_anno < coalesce(v_ana.anno_corrente_fattura, p_anno) then
    select coalesce(max(d.numero_progressivo), 0) + 1 into v_prog
      from public.documenti_fiscali d
     where d.company_id = p_company_id and d.tipo = any (v_serie) and d.anno = p_anno
       and d.numero not like 'Bozza %';
  else
    perform public.genera_numero_documento_native(p_company_id, p_tipo, p_anno);
    select case when v_fatture then a.ultimo_numero_fattura else a.ultimo_numero_nc end
      into v_prog
      from public.anagrafica_azienda a where a.company_id = p_company_id;
    while exists (
      select 1 from public.documenti_fiscali d
       where d.company_id = p_company_id and d.tipo = any (v_serie) and d.anno = p_anno
         and d.numero_progressivo = v_prog and d.numero not like 'Bozza %'
         and (p_escludi_id is null or d.id <> p_escludi_id)
    ) loop
      v_prog := v_prog + 1;
      v_giri := v_giri + 1;
      if v_giri > 10000 then
        raise exception 'Numerazione bloccata: controlla i numeratori in Impostazioni → Fatturazione.'
          using errcode = '22023';
      end if;
    end loop;
  end if;
  if exists (
    select 1 from public.documenti_fiscali d
     where d.company_id = p_company_id and d.tipo = any (v_serie) and d.anno = p_anno
       and d.numero_progressivo = v_prog and d.numero not like 'Bozza %'
       and (p_escludi_id is null or d.id <> p_escludi_id)
  ) then
    raise exception 'Il numero % è già usato da un altro documento della stessa serie: scegline un altro.',
      public.formatta_numero_documento(v_formato, v_prefisso, v_prog, p_anno)
      using errcode = '23505';
  end if;
  if v_fatture then
    if coalesce(v_ana.anno_corrente_fattura, 0) < p_anno then
      update public.anagrafica_azienda
         set anno_corrente_fattura = p_anno, ultimo_numero_fattura = v_prog
       where company_id = p_company_id;
    elsif v_ana.anno_corrente_fattura = p_anno then
      update public.anagrafica_azienda
         set ultimo_numero_fattura = greatest(coalesce(ultimo_numero_fattura, 0), v_prog)
       where company_id = p_company_id;
    end if;
  else
    update public.anagrafica_azienda
       set ultimo_numero_nc = greatest(coalesce(ultimo_numero_nc, 0), v_prog)
     where company_id = p_company_id;
  end if;
  return query select public.formatta_numero_documento(v_formato, v_prefisso, v_prog, p_anno), v_prog;
end;
$function$;

CREATE OR REPLACE FUNCTION private.authorization_billing_number_native(p_company_id uuid, p_tipo text, p_anno integer, p_numero_progressivo integer DEFAULT NULL::integer, p_escludi_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(numero text, numero_progressivo integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
#variable_conflict use_column
declare
  c_serie_ft constant text[] := array['fattura','fattura_pa','nota_debito','autofattura','fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero','integrazione_beni_ue','integrazione_beni_extra_ue'];
  v_ana        public.anagrafica_azienda%rowtype;
  v_condivisa  boolean;
  v_fatture    boolean;
  v_serie      text[];
  v_prefisso   text;
  v_formato    text;
  v_prog       integer;
  v_giri       integer := 0;
begin
  select * into v_ana from public.anagrafica_azienda a where a.company_id = p_company_id for update;
  if not found then
    raise exception 'Anagrafica azienda non configurata: completala in Impostazioni → Fatturazione.'
      using errcode = 'P0002';
  end if;
  v_condivisa := coalesce(v_ana.nc_serie_condivisa, false);
  v_fatture   := p_tipo <> 'nota_credito' or v_condivisa;
  if v_fatture then
    v_serie    := c_serie_ft || case when v_condivisa then array['nota_credito'] else array[]::text[] end;
    v_prefisso := coalesce(v_ana.prefisso_fattura, 'FT');
    v_formato  := v_ana.formato_numero;
  else
    v_serie    := array['nota_credito'];
    v_prefisso := coalesce(v_ana.prefisso_nc, 'NC');
    v_formato  := v_ana.formato_numero;
  end if;
  if p_numero_progressivo is not null then
    if p_numero_progressivo < 1 then
      raise exception 'Il numero della fattura parte da 1.' using errcode = '22023';
    end if;
    v_prog := p_numero_progressivo;
  elsif v_fatture and p_anno < coalesce(v_ana.anno_corrente_fattura, p_anno) then
    select coalesce(max(d.numero_progressivo), 0) + 1 into v_prog
      from public.documenti_fiscali d
     where d.company_id = p_company_id and d.tipo = any (v_serie) and d.anno = p_anno
       and d.numero not like 'Bozza %';
  else
    perform public.genera_numero_documento_native(p_company_id, p_tipo, p_anno);
    select case when v_fatture then a.ultimo_numero_fattura else a.ultimo_numero_nc end
      into v_prog
      from public.anagrafica_azienda a where a.company_id = p_company_id;
    while exists (
      select 1 from public.documenti_fiscali d
       where d.company_id = p_company_id and d.tipo = any (v_serie) and d.anno = p_anno
         and d.numero_progressivo = v_prog and d.numero not like 'Bozza %'
         and (p_escludi_id is null or d.id <> p_escludi_id)
    ) loop
      v_prog := v_prog + 1;
      v_giri := v_giri + 1;
      if v_giri > 10000 then
        raise exception 'Numerazione bloccata: controlla i numeratori in Impostazioni → Fatturazione.'
          using errcode = '22023';
      end if;
    end loop;
  end if;
  if exists (
    select 1 from public.documenti_fiscali d
     where d.company_id = p_company_id and d.tipo = any (v_serie) and d.anno = p_anno
       and d.numero_progressivo = v_prog and d.numero not like 'Bozza %'
       and (p_escludi_id is null or d.id <> p_escludi_id)
  ) then
    raise exception 'Il numero % è già usato da un altro documento della stessa serie: scegline un altro.',
      public.formatta_numero_documento(v_formato, v_prefisso, v_prog, p_anno)
      using errcode = '23505';
  end if;
  if v_fatture then
    if coalesce(v_ana.anno_corrente_fattura, 0) < p_anno then
      update public.anagrafica_azienda
         set anno_corrente_fattura = p_anno, ultimo_numero_fattura = v_prog
       where company_id = p_company_id;
    elsif v_ana.anno_corrente_fattura = p_anno then
      update public.anagrafica_azienda
         set ultimo_numero_fattura = greatest(coalesce(ultimo_numero_fattura, 0), v_prog)
       where company_id = p_company_id;
    end if;
  else
    update public.anagrafica_azienda
       set ultimo_numero_nc = greatest(coalesce(ultimo_numero_nc, 0), v_prog)
     where company_id = p_company_id;
  end if;
  return query select public.formatta_numero_documento(v_formato, v_prefisso, v_prog, p_anno), v_prog;
end;
$function$;

CREATE OR REPLACE FUNCTION public.formatta_numero_documento(p_formato text, p_prefisso text, p_prog integer, p_anno integer)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  -- quattro cifre come minimo, mai tagliate: 10000 resta 10000
  select replace(replace(replace(replace(replace(
           coalesce(p_formato, '{prefisso}-{yyyy}-{nnnn}'),
           '{prefisso}', p_prefisso), '{yyyy}', p_anno::text), '{yy}', right(p_anno::text, 2)),
           '{nnnn}', case when p_prog >= 10000 then p_prog::text else lpad(p_prog::text, 4, '0') end),
           '{n}', p_prog::text);
$function$;

CREATE OR REPLACE FUNCTION public.update_fattura_stato_on_movimento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE v_doc_id UUID; v_totale NUMERIC; v_incassato NUMERIC; v_nuovo TEXT;
  v_sdi_stato TEXT; v_sdi_id TEXT;
BEGIN
  v_doc_id := COALESCE(NEW.documento_id, OLD.documento_id);
  IF v_doc_id IS NULL THEN RETURN COALESCE(NEW, OLD); END IF;
  SELECT totale_da_pagare, sdi_stato, sdi_id_trasmissione INTO v_totale, v_sdi_stato, v_sdi_id
    FROM public.documenti_fiscali WHERE id=v_doc_id;
  IF NOT FOUND THEN RETURN COALESCE(NEW, OLD); END IF;
  SELECT COALESCE(SUM(importo),0) INTO v_incassato FROM public.movimenti_cassa_native
    WHERE documento_id=v_doc_id AND tipo='incasso';
  v_totale := coalesce(v_totale, 0) - public.documento_stornato_totale(v_doc_id);
  IF v_incassato >= v_totale THEN v_nuovo := 'pagata';
  ELSIF v_incassato > 0 THEN v_nuovo := 'parzialmente_pagata';
  -- Niente incassato: lo stato è quello dell'invio allo SDI, non «emessa».
  ELSE v_nuovo := public.stato_documento_da_sdi(v_sdi_stato, v_sdi_id); END IF;
  UPDATE public.documenti_fiscali SET stato=v_nuovo, importo_pagato=v_incassato,
    pagato_at=CASE WHEN v_incassato >= v_totale THEN NOW() ELSE NULL END, updated_at=NOW()
  -- in_invio: la trasmissione in corso lo rimette a posto da sola.
  WHERE id=v_doc_id AND stato NOT IN ('annullata','rifiutata','bozza','in_invio','stornata');
  RETURN COALESCE(NEW, OLD);
END; $function$;

CREATE OR REPLACE FUNCTION public.stato_documento_da_sdi(p_sdi_stato text, p_sdi_id text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT CASE
    WHEN upper(coalesce(p_sdi_stato, '')) = 'RC' THEN 'consegnata'
    WHEN upper(coalesce(p_sdi_stato, '')) IN ('EC01', 'DT') THEN 'accettata'
    WHEN upper(coalesce(p_sdi_stato, '')) IN ('NS', 'EC02') THEN 'rifiutata'
    WHEN coalesce(p_sdi_id, '') <> '' THEN 'inviata_sdi'
    ELSE 'emessa'
  END;
$function$;

CREATE OR REPLACE FUNCTION public.crea_rate_fornitore(p_cost uuid, p_fattura uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  c        public.company_costs%rowtype;
  f        public.fatture_ricevute%rowtype;
  v_rate   jsonb := '[]'::jsonb;
  v_r      record;
  v_creati integer := 0;
  v_pagata boolean;
  v_metodo_accordo text;
begin
  select * into c from public.company_costs where id = p_cost;
  if not found then return 0; end if;
  if p_fattura is not null then
    select * into f from public.fatture_ricevute where id = p_fattura;
    if not found then return 0; end if;
    if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento) then
      return 0;
    end if;
  end if;

  if exists (
    select 1 from public.rate_fornitori r
     where r.company_cost_id = p_cost
       and r.fattura_ricevuta_id is not distinct from p_fattura
  ) then
    return 0;
  end if;

  v_pagata := coalesce(c.is_paid, false);
  select case when s.payment_method in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro')
              then s.payment_method end
    into v_metodo_accordo
    from public.suppliers s where s.id = c.supplier_id;

  if p_fattura is not null then
    if f.xml_raw is not null then
      v_rate := public.rate_pagamento_da_xml(f.xml_raw, f.indice_corpo);
    end if;
    if jsonb_array_length(v_rate) = 0 and jsonb_typeof(f.piano_pagamento) = 'array' then
      v_rate := f.piano_pagamento;
    end if;
  end if;

  if jsonb_array_length(v_rate) > 0 then
    for v_r in
      select e, ordinale::int as n
        from jsonb_array_elements(v_rate) with ordinality as x(e, ordinale)
    loop
      insert into public.rate_fornitori
        (company_id, company_cost_id, fattura_ricevuta_id, numero, scadenza, importo,
         metodo, iban, stato, pagata_il, origine, nota)
      values
        (c.company_id, p_cost, p_fattura, v_r.n,
         coalesce((v_r.e->>'scadenza')::date,
                  case when jsonb_typeof(f.piano_pagamento) = 'array'
                        and jsonb_array_length(f.piano_pagamento) = jsonb_array_length(v_rate)
                       then (f.piano_pagamento -> (v_r.n - 1) ->> 'scadenza')::date end,
                  case when jsonb_array_length(v_rate) = 1
                       then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end,
                  f.data_fattura),
         coalesce((v_r.e->>'importo')::numeric,
                  case when jsonb_array_length(v_rate) = 1 then coalesce(f.netto_a_pagare, f.totale_documento) end),
         coalesce(
                  -- Una parola nel piano («riba») l'ha scelta una persona: vince sull'XML,
                  -- dove la modalità è sempre un codice MP.
                  case when jsonb_typeof(f.piano_pagamento) = 'array'
                        and jsonb_array_length(f.piano_pagamento) = jsonb_array_length(v_rate)
                        and f.piano_pagamento -> (v_r.n - 1) ->> 'modalita'
                            in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro')
                       then f.piano_pagamento -> (v_r.n - 1) ->> 'modalita' end,
                  public.metodo_da_codice_mp(v_r.e->>'modalita'), c.payment_method, v_metodo_accordo),
         v_r.e->>'iban',
         case when v_pagata then 'pagata' else 'da_pagare' end,
         case when v_pagata then c.paid_date end,
         case when f.xml_raw is not null then 'xml' else 'fattura' end,
         nullif(v_r.e->>'nota', ''));
      v_creati := v_creati + 1;
    end loop;
  else
    insert into public.rate_fornitori
      (company_id, company_cost_id, fattura_ricevuta_id, numero, scadenza, importo,
       metodo, stato, pagata_il, origine)
    values
      (c.company_id, p_cost, p_fattura, 1,
       coalesce(nullif(c.due_date, date '9999-12-31'),
                case when p_fattura is not null
                     then public.scadenza_accordo_fornitore(c.supplier_id, f.data_fattura) end,
                case when p_fattura is not null then f.data_fattura end),
       coalesce(case when p_fattura is not null then coalesce(f.netto_a_pagare, f.totale_documento) end,
                round(c.amount * (1 + coalesce(c.vat_rate, 0) / 100.0), 2)),
       coalesce(c.payment_method, v_metodo_accordo),
       case when v_pagata then 'pagata' else 'da_pagare' end,
       case when v_pagata then c.paid_date end,
       case when p_fattura is not null then 'fattura' else 'costo' end);
    v_creati := 1;
  end if;

  return v_creati;
end
$function$;

CREATE OR REPLACE FUNCTION public.fattura_xml_diventa_costo(p_fattura uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  f            record;
  v_imponibile numeric;
  v_nome       text;
  v_esito      jsonb;
  v_costo      uuid;
  v_motivo     constant text := 'fattura caricata da XML';
begin
  select * into f from public.fatture_ricevute where id = p_fattura for update;
  if not found then return jsonb_build_object('esito', 'saltata', 'motivo', 'fattura non trovata'); end if;
  if f.company_cost_id is not null or f.stato in ('contabilizzata', 'rifiutata') then
    return jsonb_build_object('esito', 'saltata', 'motivo', 'già registrata o rifiutata');
  end if;

  -- Documenti con una strada loro: la nota di credito riduce il debito della fattura che storna,
  -- l'autofattura integra l'IVA, il subappalto passa dal contratto e dal SAL.
  if public.e_nota_credito_ricevuta(f.tipo_documento) or public.e_autofattura_ricevuta(f.tipo_documento)
     or f.contratto_subappalto_id is not null or f.sal_subappaltatore_id is not null then
    return jsonb_build_object('esito', 'a_mano', 'motivo', 'documento con una strada sua');
  end if;
  v_imponibile := coalesce(f.imponibile_totale, f.totale_documento - f.iva_totale);
  if coalesce(v_imponibile, 0) <= 0 or coalesce(f.note, '') like 'Dati incompleti%' then
    return jsonb_build_object('esito', 'a_mano', 'motivo', 'importi mancanti o dati incompleti');
  end if;
  -- Una persona l'aveva disfatta: non si rifà da sola.
  if exists (select 1 from public.acquisti_collegamenti x
              where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
                and x.regola = 'registrazione_automatica' and x.stato in ('annullato', 'rifiutato')) then
    return jsonb_build_object('esito', 'a_mano', 'motivo', 'registrazione disfatta da una persona');
  end if;

  -- Il costo c'è già, scritto a mano o nato dall'arrivo della merce: crearne un altro lo conterebbe
  -- due volte. Se la fattura ha il suo ordine, ci pensa contabilizza ad aggiornare quel costo.
  if f.purchase_order_id is null then
    v_nome := left(regexp_replace(lower(coalesce(f.cedente_ragione_sociale, '')), '[^a-z0-9]', '', 'g'), 6);
    select c.id into v_costo
      from public.company_costs c
     where c.company_id = f.company_id and c.annullato_il is null
       and (c.supplier_id = f.fornitore_id
            or (c.supplier_id is null and length(v_nome) = 6
                and left(regexp_replace(lower(coalesce(c.name, '')), '[^a-z0-9]', '', 'g'), 6) = v_nome))
       and (c.purchase_order_id is not null or c.amount in (v_imponibile, f.totale_documento))
       and (coalesce(c.recurrence, 'once') <> 'once'
            or abs(coalesce(c.documento_data, nullif(c.due_date, date '9999-12-31'), c.created_at::date) - f.data_fattura) <= 120)
       and not exists (select 1 from public.fatture_ricevute x where x.company_cost_id = c.id)
     limit 1;
    if v_costo is not null then
      return jsonb_build_object('esito', 'a_mano', 'motivo', 'c''è già un costo di questo fornitore senza fattura',
                                'costo_esistente', v_costo);
    end if;
  end if;

  -- La copia interna: l'involucro pubblico rifiuta chi non è una persona nelle aziende con regole
  -- commerciali proprie, e qui chiama il servizio.
  v_esito := private.commercial_raw_rpc_578032(f.id);
  v_costo := (v_esito ->> 'company_cost_id')::uuid;
  if v_costo is null then return jsonb_build_object('esito', 'saltata', 'motivo', 'nessun costo restituito'); end if;

  update public.company_costs
     set registrata_dal_sistema = registrata_dal_sistema or (v_esito ->> 'esito') = 'costo_creato',
         registrazione_motivo = v_motivo, updated_at = now()
   where id = v_costo and company_id = f.company_id;

  -- La stessa traccia della registrazione automatica: «Disfa registrazione» la ritrova.
  insert into public.acquisti_collegamenti (company_id, da_tipo, da_id, a_tipo, a_id, regola, versione_regola,
                                            esito, prove, stato, autore_tipo, autore_processo, importo, chiave)
  values (f.company_id, 'fattura_ricevuta', f.id, 'costo', v_costo, 'registrazione_automatica', 1, 'automatico',
          jsonb_build_array(jsonb_build_object('campo', 'motivo', 'ruolo', 'conferma', 'esito', 'uguale', 'testo', v_motivo)),
          'collegato', 'processo', 'fattura_xml_diventa_costo', v_imponibile,
          f.company_id || '|fattura_ricevuta:' || f.id || '|costo:' || v_costo || '|registrazione_automatica')
  on conflict (company_id, chiave) do nothing;

  return jsonb_build_object('esito', 'registrata', 'company_cost_id', v_costo, 'contabilizza', v_esito ->> 'esito');
end $function$;

CREATE OR REPLACE FUNCTION public.sync_scadenza_da_documento_fiscale()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_scad_id uuid;
  v_scad_amount numeric;
  v_scad_paid numeric;
  v_due date;
  v_amount numeric;
  v_tag text;
  v_pn_id uuid;
  v_residuo numeric;
  v_pn_amount numeric;
  v_rate jsonb;
  v_quante integer;
  v_resto numeric;
  v_quota numeric;
  v_i integer := 0;
  v_rata jsonb;
  v_descrizione text;
BEGIN
  -- Solo fatture: la nota di credito non genera un credito da incassare
  -- (e scadenze vieta gli importi negativi).
  IF NEW.tipo NOT IN ('fattura', 'fattura_pa') THEN
    RETURN NEW;
  END IF;

  v_tag := '[DOC:' || NEW.id::text || ']';

  -- ── Documento tornato bozza o annullato: si smonta tutto ────────────────
  IF NEW.stato IN ('bozza', 'annullata') THEN
    IF (SELECT count(*) FROM public.prima_nota_entries WHERE company_id=NEW.company_id AND documento_fiscale_id=NEW.id AND is_auto=true AND auto_source='documento_fiscale') > 1 THEN
      RAISE EXCEPTION 'Registrazioni automatiche duplicate: verifica la prima nota';
    END IF;
    SELECT amount, id INTO v_pn_amount, v_pn_id FROM public.prima_nota_entries
    WHERE company_id = NEW.company_id AND documento_fiscale_id = NEW.id
      AND is_auto = true AND auto_source = 'documento_fiscale'
    FOR UPDATE;

    IF v_pn_amount IS NOT NULL THEN
      PERFORM public.scadenze_documento_storna(NEW.company_id, NEW.id, v_pn_amount, NULL, v_pn_id);
      DELETE FROM public.prima_nota_entries WHERE id = v_pn_id AND company_id = NEW.company_id;
    END IF;

    DELETE FROM public.scadenze
    WHERE company_id = NEW.company_id
      AND notes LIKE '%' || v_tag || '%'
      AND COALESCE(paid_amount, 0) = 0;
    RETURN NEW;
  END IF;

  v_due := COALESCE(
    NEW.data_scadenza,
    (SELECT min((r ->> 'data_scadenza')::date)
       FROM jsonb_array_elements(COALESCE(NEW.scadenze_pagamento, '[]'::jsonb)) r
      WHERE r ->> 'data_scadenza' ~ '^\d{4}-\d{2}-\d{2}$'
        AND COALESCE((r ->> 'pagato')::boolean, false) = false),
    NEW.data_emissione + 30, (now() at time zone 'Europe/Rome')::date + 30);
  v_amount := COALESCE(NEW.totale_da_pagare, NEW.totale_documento, 0)
               - public.documento_stornato_totale(NEW.id);

  IF v_amount <= 0.005 THEN
    -- stornata per intero: niente più da incassare
    DELETE FROM public.scadenze
    WHERE company_id = NEW.company_id
      AND notes LIKE '%' || v_tag || '%'
      AND COALESCE(paid_amount, 0) = 0;
    RETURN NEW;
  END IF;

  v_descrizione := NEW.numero || ' — ' || COALESCE(NEW.cliente_snapshot->>'ragione_sociale', 'Cliente');

  SELECT coalesce(jsonb_agg(r ORDER BY (r ->> 'data_scadenza')), '[]'::jsonb) INTO v_rate
    FROM jsonb_array_elements(COALESCE(NEW.scadenze_pagamento, '[]'::jsonb)) r
   WHERE r ->> 'data_scadenza' ~ '^\d{4}-\d{2}-\d{2}$'
     AND coalesce(public.num_da_json(r ->> 'importo'), 0) > 0;
  v_quante := jsonb_array_length(v_rate);

  IF v_quante >= 2 THEN
    -- Una riga per rata. Quello che uno storno toglie sparisce dalle ultime; l'ultima
    -- assorbe i centesimi perché il totale torni sempre.
    UPDATE public.scadenze SET rata_numero = 1
     WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%' AND rata_numero IS NULL;

    v_resto := v_amount;
    FOR v_rata IN SELECT value FROM jsonb_array_elements(v_rate) LOOP
      v_i := v_i + 1;
      v_quota := CASE WHEN v_i = v_quante THEN v_resto
                      ELSE least(public.num_da_json(v_rata ->> 'importo'), v_resto) END;
      IF v_quota <= 0.005 THEN
        DELETE FROM public.scadenze
         WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%'
           AND rata_numero = v_i AND COALESCE(paid_amount, 0) = 0;
        CONTINUE;
      END IF;

      UPDATE public.scadenze
         SET amount = GREATEST(v_quota, COALESCE(paid_amount, 0)),
             due_date = (v_rata ->> 'data_scadenza')::date,
             description = v_descrizione || ' (rata ' || v_i || '/' || v_quante || ')',
             updated_at = now()
       WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%' AND rata_numero = v_i;
      IF NOT FOUND THEN
        INSERT INTO public.scadenze (company_id, tipo, description, amount, due_date,
               status, order_id, is_auto_generated, auto_source, notes, rata_numero, created_at, payment_method)
        VALUES (NEW.company_id, 'incasso_cliente', v_descrizione || ' (rata ' || v_i || '/' || v_quante || ')',
               v_quota, (v_rata ->> 'data_scadenza')::date, 'da_pagare',
               NEW.ordine_id, true, 'documento_fiscale', v_tag, v_i, now(), nullif(NEW.metodo_pagamento_codice, ''));
      END IF;
      v_resto := v_resto - v_quota;
    END LOOP;

    DELETE FROM public.scadenze
     WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%'
       AND rata_numero > v_quante AND COALESCE(paid_amount, 0) = 0;
  ELSE
    SELECT id INTO v_scad_id
    FROM public.scadenze
    WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%'
    ORDER BY COALESCE(rata_numero, 0)
    LIMIT 1;

    IF v_scad_id IS NULL THEN
      INSERT INTO public.scadenze (company_id, tipo, description, amount, due_date,
             status, order_id, is_auto_generated, auto_source, notes, created_at, payment_method)
      VALUES (NEW.company_id, 'incasso_cliente', v_descrizione, v_amount, v_due, 'da_pagare',
             NEW.ordine_id, true, 'documento_fiscale', v_tag, now(), nullif(NEW.metodo_pagamento_codice, ''));
    ELSE
      UPDATE public.scadenze
      SET amount = GREATEST(v_amount, COALESCE(paid_amount, 0)), due_date = v_due, updated_at = now()
      WHERE id = v_scad_id;
      DELETE FROM public.scadenze
       WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%'
         AND id <> v_scad_id AND COALESCE(paid_amount, 0) = 0;
    END IF;
  END IF;

  SELECT (array_agg(id ORDER BY COALESCE(rata_numero, 0)))[1], COALESCE(sum(amount), 0), COALESCE(sum(paid_amount), 0)
    INTO v_scad_id, v_scad_amount, v_scad_paid
  FROM public.scadenze
  WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%' AND status <> 'annullata';

  IF NEW.stato = 'pagata' THEN
    v_residuo := v_scad_amount - v_scad_paid;

    -- Niente da fare se è già tutto incassato o se una registrazione
    -- automatica per questo documento esiste già: fino al 20/09/2026 qui si
    -- guardava solo auto_source = 'documento_fiscale', e l'incasso scritto da
    -- registra_incasso_atomico ('incasso_fattura') veniva contato due volte.
    IF v_residuo > 0 AND NOT EXISTS (
      SELECT 1 FROM public.prima_nota_entries
      WHERE documento_fiscale_id = NEW.id AND is_auto = true
    ) THEN
      INSERT INTO public.prima_nota_entries (
        company_id, direction, category, description, amount, entry_date,
        account_label, order_id, scadenza_id, documento_fiscale_id,
        is_auto, auto_source, created_by
      ) VALUES (
        NEW.company_id, 'entrata', 'incasso',
        'Incasso ' || NEW.numero || ' — ' ||
          COALESCE(NEW.cliente_snapshot->>'ragione_sociale', 'Cliente'),
        v_residuo, COALESCE((NEW.pagato_at at time zone 'Europe/Rome')::date, (now() at time zone 'Europe/Rome')::date),
        'banca', NEW.ordine_id, v_scad_id, NEW.id,
        true, 'documento_fiscale', (SELECT auth.uid())
      )
      RETURNING id INTO v_pn_id;

      PERFORM public.scadenze_documento_incassa(NEW.company_id, NEW.id, v_residuo, COALESCE((NEW.pagato_at at time zone 'Europe/Rome')::date, (now() at time zone 'Europe/Rome')::date), v_pn_id);
    END IF;

  ELSE
    -- Non è più pagata: si annulla SOLO la registrazione automatica del trigger.
    IF (SELECT count(*) FROM public.prima_nota_entries WHERE company_id=NEW.company_id AND documento_fiscale_id=NEW.id AND is_auto=true AND auto_source='documento_fiscale') > 1 THEN
      RAISE EXCEPTION 'Registrazioni automatiche duplicate: verifica la prima nota';
    END IF;
    SELECT amount, id INTO v_pn_amount, v_pn_id FROM public.prima_nota_entries
    WHERE company_id = NEW.company_id AND documento_fiscale_id = NEW.id
      AND is_auto = true AND auto_source = 'documento_fiscale'
    FOR UPDATE;

    IF v_pn_amount IS NOT NULL THEN
      PERFORM public.scadenze_documento_storna(NEW.company_id, NEW.id, v_pn_amount, NULL, v_pn_id);
      DELETE FROM public.prima_nota_entries WHERE id = v_pn_id AND company_id = NEW.company_id;
    ELSIF v_scad_paid = 0 THEN
      UPDATE public.scadenze SET status = 'da_pagare', updated_at = now()
      WHERE company_id = NEW.company_id AND notes LIKE '%' || v_tag || '%' AND status NOT IN ('da_pagare', 'annullata');
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION private.automazioni_fattura_nativa_evento()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_prima text := case when tg_op = 'UPDATE' then old.stato end;
  v_pagato_prima numeric := case when tg_op = 'UPDATE' then coalesce(old.importo_pagato, 0) else 0 end;
  v_sdi_prima text := case when tg_op = 'UPDATE' then old.sdi_stato end;
  v_dati jsonb;
begin
  if new.tipo not in ('fattura', 'fattura_pa') or new.deleted_at is not null then
    return new;
  end if;
  v_dati := private.automazioni_fattura_nativa_dati(new);

  if new.stato in ('emessa', 'inviata_sdi', 'consegnata', 'accettata')
     and coalesce(v_prima, 'bozza') in ('bozza', 'in_invio') then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_issued', new.id::text,
      'documento_fiscale', v_dati, 'emessa');
  end if;

  if new.stato = 'pagata' and v_prima is distinct from 'pagata' then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_paid', new.id::text,
      'documento_fiscale', v_dati, 'pagata|' || coalesce(new.pagato_at::text, now()::text));
  elsif coalesce(new.importo_pagato, 0) > v_pagato_prima and new.stato <> 'pagata' then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_partially_paid', new.id::text,
      'documento_fiscale', v_dati || jsonb_build_object('incasso', coalesce(new.importo_pagato, 0) - v_pagato_prima),
      'parziale|' || coalesce(new.importo_pagato, 0)::text);
  end if;

  if (new.stato = 'rifiutata' and v_prima is distinct from 'rifiutata')
     or (new.sdi_stato = 'NS' and v_sdi_prima is distinct from 'NS') then
    perform private.automazioni_evento_emetti(new.company_id, 'fiscal_document_rejected', new.id::text,
      'documento_fiscale', v_dati || jsonb_build_object('sdi_stato', new.sdi_stato, 'sdi_errori', new.sdi_errori),
      'scarto|' || coalesce(new.sdi_identificativo, new.sdi_id_trasmissione, 'unico'));
  end if;
  return new;
exception when others then
  raise log 'automazioni_fattura_nativa_evento: %', sqlerrm;
  return new;
end $function$;
