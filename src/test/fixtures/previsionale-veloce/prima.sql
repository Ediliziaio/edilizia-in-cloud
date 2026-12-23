-- Le funzioni come erano prima di 20300118163700_previsionale_scadenzario_veloci, nello schema «prima».
-- Solo per i test: le versioni nuove devono restituire le stesse righe. Non è una migrazione.
create schema if not exists prima;

CREATE OR REPLACE FUNCTION prima.fattura_riga_commerciale_visibile(p_company uuid, p_riga jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if auth.uid() is null then return true;end if;
 if to_regprocedure('private.commercial_ancestor_allowed(uuid,uuid,jsonb,text,integer,text[])') is null then
  if to_regclass('private.commercial_rpc_versions') is not null then
   raise exception 'Controllo di accesso commerciale non disponibile' using errcode='42501';
  end if;
  return true;
 end if;
 return coalesce(private.commercial_ancestor_allowed(auth.uid(),p_company,p_riga,'view'),false)
    and coalesce(private.commercial_ancestor_allowed(auth.uid(),p_company,p_riga,'view_values'),false);
end$function$;

CREATE OR REPLACE FUNCTION prima.fattura_crediti_per_commessa_scope(p_company uuid, p_ordini uuid[], p_documento uuid)
 RETURNS TABLE(order_id uuid, documento_id uuid, invoice_id uuid, numero text, da_pagare_originale numeric, credito_lordo numeric, pagato_lordo numeric, pagato_il date, scadenza date)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
begin
  if p_ordini is not null and cardinality(p_ordini)=0 then return;end if;
  -- I chiamanti storici non hanno un campo per rappresentare somme incerte.
  -- Fermare la proiezione è preferibile a esporre come definitivo uno zero.
  if exists (
    select 1 from public.documenti_fiscali d
    cross join lateral (
      select d.ordine_id as id where d.ordine_id is not null
      union select f.ordine_id from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
      union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id
    ) o
    cross join lateral private.fattura_quota_stato(d.company_id,d.id,o.id) s
    where d.company_id=p_company and d.deleted_at is null and d.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','invoice','debit_note','TD01','TD02','TD03','TD05','TD06','TD07','TD09','TD24','TD25')
      and (d.stato not in ('bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','stornata','rifiutata','in_invio','errore')
        or (d.stato='rifiutata' and upper(btrim(coalesce(d.sdi_stato,'')))='NS'))
      and s.stato='da_verificare'
      and (p_ordini is null or o.id=any(p_ordini)) and (p_documento is null or d.id=p_documento)
      and private.fattura_commessa_commerciale_visibile(p_company,o.id)
      and (auth.uid() is null or (private.office_visible_order(o.id) and (coalesce((private.office_order_rights(o.id)->>'amounts')::boolean,false) or public.puo_gestire_documento_fiscale(p_company,'fattura'))))
  ) then
    raise exception 'Le quote di una fattura tra commesse richiedono verifica' using errcode='P0001';
  end if;
  return query
  with native as (
    select d.*,greatest(0,d.totale_da_pagare-public.documento_stornato_totale(d.id)) credito
    from public.documenti_fiscali d
    where d.company_id=p_company and d.deleted_at is null and d.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','invoice','debit_note','TD01','TD02','TD03','TD05','TD06','TD07','TD09','TD24','TD25')
      -- Una fattura scartata può conservare incassi anche se lo SdI l'ha
      -- riportata nello stato rifiutata. Si applicano gli stessi controlli quote.
      and (d.stato not in ('bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','stornata','rifiutata','in_invio','errore')
        or (d.stato='rifiutata' and upper(btrim(coalesce(d.sdi_stato,'')))='NS'))
      -- Filtra le fatture, non le loro quote: ogni ripartizione deve comunque
      -- includere tutte le commesse per conservare correttamente i centesimi.
      and (p_documento is null or d.id=p_documento) and (p_ordini is null or d.ordine_id=any(p_ordini)
        or exists(select 1 from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id and f.ordine_id=any(p_ordini))
        or exists(select 1 from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id and q.ordine_id=any(p_ordini)))
      and (auth.uid() is null or exists (
        select 1 from (select d.ordine_id id where d.ordine_id is not null
          union select f.ordine_id from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
          union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id) vis
        where private.office_visible_order(vis.id) and private.fattura_commessa_commerciale_visibile(p_company,vis.id)
          and (coalesce((private.office_order_rights(vis.id)->>'amounts')::boolean,false) or public.puo_gestire_documento_fiscale(p_company,'fattura'))
      ))
  ), native_verificate as materialized (
    select d.* from native d
    where fatture_verifica_accesso.collisione_riga(d.company_id,'documenti_fiscali',d.id)
  ), links_base as (
    select d.id fattura_id,x.id ordine_id,
      case when s.stato='intera' then 1::numeric
        else least(1,greatest(0,s.importo/nullif(abs(d.totale_documento),0))) end quota
    from native_verificate d
    cross join lateral (
      select d.ordine_id as id where d.ordine_id is not null
      union select f.ordine_id from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
      union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id
    ) x
    cross join lateral private.fattura_quota_stato(d.company_id,d.id,x.id) s
    where s.stato in ('quota','intera')
  ), quote_complete as (
    select b.fattura_id,b.ordine_id,b.quota from links_base b
    union all
    select d.id,null::uuid,greatest(0,1-coalesce(sum(b.quota),0))
      from native_verificate d left join links_base b on b.fattura_id=d.id group by d.id
      having coalesce(sum(b.quota),0)<1
  ), quote_cumulative as (
    select b.*,sum(b.quota) over(partition by b.fattura_id order by b.ordine_id nulls last) cumulata from quote_complete b
  ), quote_debito as (
    select q.*,round(greatest(0,coalesce(d.totale_da_pagare,0))*q.cumulata,2)
      -round(greatest(0,coalesce(d.totale_da_pagare,0))*(q.cumulata-q.quota),2) debito
    from quote_cumulative q join native d on d.id=q.fattura_id
  ), quote_debito_cumulative as (
    select q.*,sum(q.debito) over(partition by q.fattura_id order by q.ordine_id nulls last) debito_cumulato
    from quote_debito q
  ), quote_credito as (
    select q.*,q.debito-coalesce(n.importo,0) credito_quota
    from quote_debito_cumulative q join native d on d.id=q.fattura_id
    left join lateral (
      select f.importo from private.fattura_note_per_commessa(p_company,d.id) f
      where f.ordine_id=q.ordine_id and public.documento_stornato_totale(d.id)>0
    ) n on true
  ), links as (
    select q.*,
      array_agg(round(q.credito_quota*100)) over(partition by q.fattura_id order by q.ordine_id nulls last rows between unbounded preceding and unbounded following) pesi,
      count(*) filter (where q.credito_quota > 0) over(partition by q.fattura_id) bucket_positivi,
      row_number() over(partition by q.fattura_id order by q.ordine_id nulls last)::integer posizione
    from quote_credito q
  ), importate_visibili as materialized (
    select i.* from public.invoices i join public.orders o on o.id=i.order_id
    where i.company_id=p_company and o.company_id=p_company and o.deleted_at is null and i.deleted_at is null
      and prima.fattura_riga_commerciale_visibile(p_company,to_jsonb(i))
      and private.fattura_commessa_commerciale_visibile(p_company,o.id)
      and private.office_visible_order(o.id)
      and (coalesce((private.office_order_rights(o.id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))
      and p_documento is null and (p_ordini is null or i.order_id=any(p_ordini))
      and i.document_type in ('invoice','fattura','fattura_accompagnatoria','parcella')
      and i.status not in ('draft','bozza','cancelled','canceled','annullata','credited')
  ), importate_nette as materialized (
    select i.*,greatest(0,i.total-private.fattura_nc_importate_importo(p_company,i.id)) credito
      from importate_visibili i
      where fatture_verifica_accesso.collisione_riga(i.company_id,'invoices',i.id)
  )
  select l.ordine_id,d.id,null::uuid,d.numero,l.debito,l.credito_quota,
    private.fattura_incasso_da_ledger(p_company,d.id,l.ordine_id,d.credito,least(d.credito,greatest(0,coalesce(d.importo_pagato,0))),l.bucket_positivi,
      round((private.fattura_riparto_monotono(l.pesi,round(least(d.credito,greatest(0,coalesce(d.importo_pagato,0)))*100)))[l.posizione]/100,2)),
    coalesce((select max(m.data_movimento) from public.movimenti_cassa_native m where m.documento_id=d.id and m.tipo='incasso'),d.pagato_at::date),d.data_scadenza
    from native_verificate d join links l on l.fattura_id=d.id join public.orders o on o.id=l.ordine_id
    where o.company_id=p_company and o.deleted_at is null and (p_ordini is null or o.id=any(p_ordini)) and (p_documento is null or d.id=p_documento)
      and private.fattura_commessa_commerciale_visibile(p_company,o.id)
  union all
  select i.order_id,null::uuid,i.id,i.invoice_number,i.credito,i.credito,
    case when i.status in ('paid','pagata') then i.credito
      else least(i.credito,greatest(0,coalesce(i.paid_amount,0))) end,i.payment_date,i.due_date
    from importate_nette i;
end $function$;

CREATE OR REPLACE FUNCTION prima.rate_importi(p_company uuid)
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
    from r3
  union all
  select coalesce(d.documento_id,d.invoice_id),d.order_id,'balance'::text,
         case when d.documento_id is not null then d.da_pagare_originale else d.credito_lordo end,
         d.pagato_lordo>=d.credito_lordo,d.pagato_il,d.scadenza,d.documento_id,d.invoice_id
    from private.scadenzario_crediti_a_misura(p_company) d
    join public.orders oo on oo.id=d.order_id
   where oo.order_type='appaltatore_lavoro' and oo.valorizzazione='a_misura';
end $function$;

CREATE OR REPLACE FUNCTION prima.rate_incassi(p_company uuid)
 RETURNS TABLE(order_id uuid, installment_id uuid, data date, importo numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with r as (select x.* from prima.rate_importi(p_company) x join public.orders o on o.id=x.order_id where not exists(select 1 from public.order_installments qi where qi.id=x.installment_id and qi.documento_quota_lorda is not null) and not (o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura') and not exists(select 1 from public.unita_immobiliari u where u.order_id=o.id)),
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
  select d.order_id,coalesce(d.documento_id,d.invoice_id),coalesce(d.pagato_il,d.scadenza),d.pagato_lordo
    from private.scadenzario_crediti_a_misura(p_company) d join public.orders o on o.id=d.order_id
   where o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura' and d.pagato_lordo>0
  union all
  select pn.order_id,pn.id,pn.entry_date,pn.amount
    from public.prima_nota_entries pn join public.unita_immobiliari u on u.order_id=pn.order_id and u.company_id=pn.company_id
    join public.orders o on o.id=u.order_id and o.deleted_at is null
   where pn.company_id=p_company and pn.direction='entrata' and pn.reversal_of is null
     and not exists(select 1 from public.prima_nota_entries r where r.reversal_of=pn.id)
$function$;

CREATE OR REPLACE FUNCTION prima.rate_da_incassare(p_company uuid)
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
  r as (select * from prima.rate_importi(p_company)),
  incassato as (select x.order_id, sum(x.importo) as i from prima.rate_incassi(p_company) x group by x.order_id),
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

CREATE OR REPLACE FUNCTION prima.scadenzario_rate_fornitori(p_company_id uuid)
 RETURNS TABLE(id uuid, numero integer, scadenza date, importo numeric, metodo text, stato text, pagata_il date, updated_at timestamp with time zone, residuo numeric, fattura_id uuid, numero_fattura text, fornitore text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
with permesso as (
  select public.ai_is_service_role()
    or public.user_can_read_accountant_company(p_company_id)
    or public.has_role(auth.uid(),'super_admin'::public.app_role)
    or (p_company_id=public.get_my_company_id() and (
      public.e_amministratore_di(p_company_id) or public.has_permission(auth.uid(),'can_view_prima_nota')
    )) as legge
), banca as materialized (
  select * from public.fornitore_quote_per_scadenze(p_company_id)
), rate as materialized (
  select r.*,c.supplier_id,c.is_paid, greatest(0,r.importo-coalesce(b.importo,0)) bisogno
  from public.rate_fornitori r
  join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id
  left join banca b on b.rata_id=r.id and b.costo_id=c.id
  where r.company_id=p_company_id and r.stato<>'stornata' and c.annullato_il is null
), costi as (
  select company_cost_id, count(distinct fattura_ricevuta_id) documenti,
         coalesce(sum(bisogno) filter(where stato='pagata'),0) chiuso
    from rate group by 1
), quote_collegate as materialized (
  select distinct r.company_cost_id cost_id,b.transaction_id,b.prima_nota_id,b.matched_amount,b.id
  from public.bank_reconciliations b join rate r on r.company_id=b.company_id and
    (r.id=b.rata_fornitore_id or (b.rata_fornitore_id is null and r.fattura_ricevuta_id=b.fattura_ricevuta_id))
  where b.company_id=p_company_id and b.unmatched_at is null
    and b.payment_source->>'tipo' in ('quota_fornitore','rata_fornitore')
), per_transazione as (
  select cost_id,transaction_id,sum(matched_amount) banca
  from quote_collegate group by 1,2
), per_nota as (
  select cost_id,prima_nota_id,min(transaction_id::text)::uuid transaction_id
  from quote_collegate where prima_nota_id is not null group by 1,2
), movimenti as (
  select p.cost_id,coalesce(l.transaction_id,p.bank_transaction_id) tx,p.direction,p.amount,p.entry_date
  from public.prima_nota_entries p left join per_nota l on l.cost_id=p.cost_id and l.prima_nota_id=p.id
  where p.company_id=p_company_id and (select legge from permesso) and p.cost_id in (select company_cost_id from costi)
), per_movimento as (
  -- Su un movimento ripartito si sottrae la sovrapposizione una sola volta.
  select m.cost_id,max(m.entry_date) data,
    greatest(0,sum(case when m.direction='uscita' then m.amount else 0 end)-coalesce(q.banca,0))
    -sum(case when m.direction='uscita' then 0 else m.amount end) netto
  from movimenti m left join per_transazione q on q.cost_id=m.cost_id and q.transaction_id=m.tx
  group by m.cost_id,m.tx,q.banca
), pagamenti as (
  select cost_id,sum(netto) versato from per_movimento group by 1
), anticipi as materialized (
  select a.cost_id,sum(a.amount) versato
  from public.previsionale_compensazioni_anticipi(p_company_id,(now() at time zone 'Europe/Rome')::date) a
  where (select legge from permesso)
  group by a.cost_id
), fondi as materialized (
  select c.company_cost_id,case when permesso.legge and (c.documenti<=1 or b.importo is null)
    then greatest(0,coalesce(p.versato,0)+coalesce(b.importo,0)
      +coalesce(a.versato,0)-c.chiuso)
    end disponibile
  from costi c cross join permesso
  left join anticipi a on a.cost_id=c.company_cost_id
  left join pagamenti p on p.cost_id=c.company_cost_id
  left join banca b on b.costo_id=c.company_cost_id and b.rata_id is null
), ordinate as (
  select r.*,coalesce(sum(bisogno) filter(where stato<>'pagata') over (
    partition by company_cost_id order by scadenza nulls last,numero,id
    rows between unbounded preceding and 1 preceding),0) prima from rate r
)
select r.id,r.numero,nullif(r.scadenza,date '9999-12-31'),r.importo,r.metodo,
  case when r.is_paid and r.stato not in ('da_bloccare','richiamata') then 'pagata' else r.stato end,
  r.pagata_il,r.updated_at,
  case when r.is_paid or r.stato='pagata' then 0
       when r.importo is null or k.disponibile is null then null
       else round(greatest(0,r.bisogno-greatest(0,k.disponibile-r.prima)),2) end,
  f.id,f.numero_fattura,coalesce(nullif(f.cedente_ragione_sociale,''),s.name)
from ordinate r join fondi k on k.company_cost_id=r.company_cost_id
left join public.fatture_ricevute f on f.id=r.fattura_ricevuta_id and f.company_id=r.company_id
left join public.suppliers s on s.id=r.supplier_id and s.company_id=p_company_id
$function$;

CREATE OR REPLACE FUNCTION prima.scadenza_saldo_native_read(r scadenze)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 select coalesce(public.utente_bloccato()is false
 and public.commercial_ancestor_access(r.company_id,to_jsonb(r))
 and(public.has_role(auth.uid(),'super_admin'::public.app_role)
 or public.user_can_read_accountant_company(r.company_id)
 or(r.company_id=public.get_my_company_id()and not public.utente_e_cliente_esterno()
 and r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_costs','can_view_financial_reports','can_view_tickets','can_manage_suppliers','can_edit_settings_suppliers']))
 and(r.auto_source is distinct from 'stipendio_cedolino'
 or r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_financial_reports']))
 or(r.company_id=any(public.aziende_con_permesso('can_view_costs'))
 and r.company_id=any(public.aziende_con_uno_dei_permessi(array['can_view_employees','can_view_persone'])))))),false)
$function$;

CREATE OR REPLACE FUNCTION prima.scadenze_saldi_autorizzati(p_company uuid, p_ids uuid[])
 RETURNS TABLE(id uuid, amount numeric, paid_amount numeric, status text, paid_date date, piano_nc_da_verificare boolean, credit_note_applied boolean, fattura_netto_canonico numeric, fattura_incassato_canonico numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
 SET plan_cache_mode TO 'force_custom_plan'
AS $function$
declare returned integer;trusted_service boolean:=coalesce(current_setting('role',true),'')='service_role';
begin
 if p_company is null or(not trusted_service and(auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated'
 or public.utente_bloccato()is not false)) then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.scadenze_saldi_policy_contract();
 if p_ids is null or cardinality(p_ids)>5000 or array_position(p_ids,null)is not null
 or cardinality(p_ids)<>(select count(distinct x)from unnest(p_ids)x)then raise exception 'Elenco scadenze non valido'using errcode='22023';end if;
 if cardinality(p_ids)=0 then return;end if;
 if exists(select 1 from unnest(p_ids)wanted(id)where not exists(select 1 from public.scadenze s where s.id=wanted.id and s.company_id=p_company and(trusted_service or prima.scadenza_saldo_native_read(s))))then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id
 where s.id=any(p_ids)and s.company_id=p_company and(i.company_id<>s.company_id
 or(not trusted_service and public.commercial_ancestor_access(i.company_id,to_jsonb(i))is not true)))then raise exception 'Fonte della scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id and i.company_id=s.company_id
 where s.id=any(p_ids)and s.company_id=p_company and i.external_provider is not null and exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null))then raise exception 'Identità del documento da verificare'using errcode='42501';end if;
 return query
 select v.id,v.amount::numeric,v.paid_amount::numeric,v.status,v.paid_date,v.piano_nc_da_verificare,v.credit_note_applied,
 i.totale_da_pagare::numeric,i.importo_pagato::numeric
 from private.scadenze_saldi_core_scoped(p_company,p_ids) v
 left join public.documenti_fiscali_elenco_con_importate i on i.id=v.invoice_id and i.company_id=v.company_id and i.origine='importata'and i.deleted_at is null
 where v.company_id=p_company and v.id=any(p_ids)
 and v.piano_nc_da_verificare is not null and v.credit_note_applied is not null;
 get diagnostics returned=row_count;
 if returned<>cardinality(p_ids)then raise exception 'Saldo delle scadenze non verificabile'using errcode='55000';end if;
end
$function$;

CREATE OR REPLACE FUNCTION prima.fatture_ricevute_netto_originario(p_company_id uuid, p_anno integer, p_fattura uuid)
 RETURNS TABLE(id uuid, dovuto numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with fatture as materialized (
    select f.id, f.company_cost_id, f.pagata_il, f.netto_a_pagare, f.totale_documento,
      f.imponibile_totale, f.iva_totale, f.ritenuta_importo, f.riepilogo_iva, f.piano_pagamento,
      (not public.e_nota_credito_ricevuta(f.tipo_documento)
        and not public.e_autofattura_ricevuta(f.tipo_documento)
        and f.stato not in ('rifiutata', 'scartata', 'annullata')) as pagabile
    from public.fatture_ricevute f
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura)
      and (p_anno is null or (f.data_fattura >= make_date(p_anno, 1, 1)
        and f.data_fattura < make_date(p_anno + 1, 1, 1)))
  ), costi as materialized (
    select c.id, c.is_paid, c.paid_date, c.annullato_il
    from public.company_costs c
    join (select distinct f.company_cost_id from fatture f where f.pagabile) f on f.company_cost_id = c.id
    where c.company_id = p_company_id
  ), intestazioni as (
    -- Il costo può essere condiviso con fatture di un altro anno.
    select f.company_cost_id, count(*) n
    from public.fatture_ricevute f join costi c on c.id = f.company_cost_id
    where f.company_id = p_company_id and (p_fattura is null or f.id=p_fattura) and f.stato not in ('rifiutata', 'scartata', 'annullata')
      and not public.e_nota_credito_ricevuta(f.tipo_documento) and not public.e_autofattura_ricevuta(f.tipo_documento)
    group by f.company_cost_id
  ), scadenze_costo as materialized (
    select s.id, s.cost_id, s.amount, s.paid_amount, s.status
    from public.scadenze s join costi c on c.id = s.cost_id
    where s.company_id = p_company_id and s.direction = 'uscita' and s.status <> 'annullata'
  ), scritture as (
    select p.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join costi c on c.id = p.cost_id
    where p.company_id = p_company_id
    union all
    select s.cost_id, p.direction, p.amount
    from public.prima_nota_entries p join scadenze_costo s on s.id = p.scadenza_id
    where p.company_id = p_company_id and p.cost_id is null
  ), versamenti as (
    select s.cost_id, sum(case when s.direction = 'uscita' then s.amount else -s.amount end) saldo
    from scritture s group by s.cost_id
  ), anticipi as (
    select a.costo_id, sum(a.importo) saldo
    from private.anticipi_compensazioni_al(p_company_id, (now() at time zone 'Europe/Rome')::date) a join costi c on c.id = a.costo_id
    group by a.costo_id
  ), versamenti_scadenze as (
    select s.cost_id, sum(case when s.status = 'pagata' then greatest(s.amount, s.paid_amount)
      else s.paid_amount end) saldo
    from scadenze_costo s group by s.cost_id
  ), rate as (
    select r.fattura_ricevuta_id, count(*)::integer totali,
      count(*) filter (where r.stato = 'pagata')::integer pagate,
      count(*) filter (where r.stato = 'pagata' and r.importo is null) senza_importo,
      sum(greatest(0,r.importo-b.versato)) filter (where r.stato = 'pagata') pagato,
      sum(b.versato) versato_banca,
      max(r.pagata_il) filter (where r.stato = 'pagata') ultima
    from public.rate_fornitori r join fatture f on f.id = r.fattura_ricevuta_id
    cross join lateral (select private.fornitore_quote_banca(r.company_id,null,r.id) versato) b
    where r.company_id = p_company_id and r.stato <> 'stornata'
    group by r.fattura_ricevuta_id
  ), storni as (
    select s.fattura_id, sum(s.importo) importo
    from public.note_credito_storni s join fatture f on f.id = s.fattura_id
    where s.company_id = p_company_id
    group by s.fattura_id
  ), importi as (
    select f.*, coalesce(r.totali, 0) totali, coalesce(r.pagate, 0) pagate, r.ultima,
      coalesce(r.senza_importo, 0) rate_senza_importo,
      coalesce(r.pagato, case when r.totali is null then piano.pagato end, 0) rate_pagato,
      coalesce(r.versato_banca,0)+private.fornitore_quote_banca(p_company_id,f.id,null) versato_banca,
      coalesce(s.importo, 0) stornato, coalesce(iva.split, 0) split,
      c.is_paid as costo_pagato, c.paid_date as data_costo, c.annullato_il as costo_annullato,
      coalesce(i.n, 0) fatture_costo,
      -- Le rate e le scadenze possono registrare gli stessi versamenti della prima nota.
      greatest(coalesce(v.saldo, 0) + coalesce(a.saldo, 0), coalesce(sc.saldo, 0), 0) versato_costo,
      coalesce(f.totale_documento, f.imponibile_totale + f.iva_totale) lordo
    from fatture f
    left join costi c on c.id = f.company_cost_id
    left join intestazioni i on i.company_cost_id = c.id
    left join versamenti v on v.cost_id = c.id
    left join anticipi a on a.costo_id = c.id
    left join versamenti_scadenze sc on sc.cost_id = c.id
    left join rate r on r.fattura_ricevuta_id = f.id
    left join storni s on s.fattura_id = f.id
    left join lateral (
      select sum((x->>'imposta')::numeric) split
      from jsonb_array_elements(case when jsonb_typeof(f.riepilogo_iva) = 'array' then f.riepilogo_iva else '[]'::jsonb end) x
      where x->>'esigibilita' = 'S' and x->>'imposta' ~ '^[0-9]+(\.[0-9]+)?$'
    ) iva on true
    left join lateral (
      select sum((x->>'importo')::numeric) pagato
      from jsonb_array_elements(case when jsonb_typeof(f.piano_pagamento) = 'array' then f.piano_pagamento else '[]'::jsonb end) x
      where nullif(x->>'pagata_il', '') is not null and x->>'importo' ~ '^[0-9]+(\.[0-9]+)?$'
    ) piano on r.totali is null
  ), netti as (
    select t.*, case
      when not t.pagabile or t.costo_annullato is not null then null
      when t.split > 0 and t.lordo is not null then
        -- Alcuni documenti riportano già il totale al netto della sola IVA split.
        greatest(0, least(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0) -
          case when abs(t.lordo - (t.imponibile_totale + t.iva_totale - t.split)) <= 0.01 then 0 else t.split end))
      when coalesce(t.netto_a_pagare, t.lordo) is not null then
        greatest(0, coalesce(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0)))
    end netto
    from importi t
  ) select n.id, round(n.netto,2) from netti n;
$function$;

CREATE OR REPLACE FUNCTION prima.fornitore_quote_autorizzate(p_company uuid, p_ids uuid[])
 RETURNS TABLE(costo_id uuid, rata_id uuid, importo numeric, rettifica_totale numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
begin
 if auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated' or public.utente_bloccato()then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.ricevute_reader_policy_contract();

 if not coalesce(public.puo_vedere_scadenze(p_company)and(public.user_can_read_accountant_company(p_company)or public.has_role(auth.uid(),'super_admin'::public.app_role)or p_company=any(public.aziende_con_permesso('can_view_costs')||public.aziende_con_permesso('can_manage_purchasing'))or(p_company=public.get_user_company_id(auth.uid())and(public.has_role(auth.uid(),'company_admin'::public.app_role)or public.has_permission(auth.uid(),'can_view_forecast')))),false)then raise exception 'Quote non disponibili'using errcode='42501';end if;
 if p_ids is null or array_position(p_ids,null)is not null or exists(select 1 from unnest(p_ids)wanted(id)where not exists(select 1 from public.company_costs c where c.id=wanted.id and c.company_id=p_company and private.costo_saldo_native_read(c)))then raise exception 'Costo non disponibile'using errcode='42501';end if;
 if cardinality(p_ids)=0 then return;end if;
 return query select q.*from private.commercial_raw_rpc_1(p_company)q where q.costo_id=any(p_ids)
 and(q.rata_id is null or exists(select 1 from public.rate_fornitori r where r.id=q.rata_id and r.company_id=p_company and r.company_cost_id=q.costo_id and exists(select 1 from public.company_costs c where c.id=r.company_cost_id and private.costo_saldo_native_read(c))));
end
$function$;
