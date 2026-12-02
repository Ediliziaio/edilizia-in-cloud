-- Le proiezioni economiche usano le stesse quote della scheda fattura.
-- Un riferimento documentale non è automaticamente una quota economica.
-- Le note effettivamente sottratte devono essere leggibili insieme alla fonte.

-- Il totale è usato anche dagli incassi e dai trigger che aggiornano le scadenze.
-- Uniformare qui il codice SdI mantiene la stessa base per tutti i saldi.
create or replace function public.documento_stornato_totale(p_documento_id uuid)
returns numeric
language sql stable security definer set search_path='public' as $$
  select coalesce(sum(abs(coalesce(nc.totale_da_pagare, nc.totale_documento, 0))), 0)
  from public.documenti_fiscali nc
  where nc.documento_correlato_id=p_documento_id
    and nc.tipo='nota_credito'
    and nc.stato not in ('bozza','annullata','rifiutata')
    and upper(btrim(coalesce(nc.sdi_stato,'')))<>'NS'
    and nc.deleted_at is null
$$;

create function private.fattura_nc_native_verifica(p_company uuid,p_doc uuid)
returns void language plpgsql stable security definer set search_path='' as $$
begin
  if exists (
    select 1 from public.documenti_fiscali nc
    where nc.documento_correlato_id=p_doc and nc.tipo='nota_credito' and nc.deleted_at is null
      and nc.stato not in ('bozza','annullata','rifiutata') and upper(btrim(coalesce(nc.sdi_stato,'')))<>'NS'
      and (nc.company_id is distinct from p_company or (auth.uid() is not null and (
        not private.fattura_riga_commerciale_visibile(p_company,to_jsonb(nc)) or exists (
          select 1 from (
            select nc.ordine_id id where nc.ordine_id is not null
            union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=nc.id and f.ordine_id is not null
            union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=nc.id
          ) commesse where not coalesce(private.office_visible_order(commesse.id),false)
            or not private.fattura_commessa_commerciale_visibile(p_company,commesse.id)
            or not (coalesce((private.office_order_rights(commesse.id)->>'amounts')::boolean,false)
              or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))
        )
      )))
  ) then raise exception 'Credito non disponibile con i permessi correnti' using errcode='42501';end if;
end $$;
revoke all on function private.fattura_nc_native_verifica(uuid,uuid) from public,anon,authenticated,service_role;

-- Restituisce gli storni netti per commessa soltanto se ogni nota collegata
-- ha una attribuzione completa e compatibile con la fattura originale.
create or replace function private.fattura_note_per_commessa(p_company uuid,p_fattura uuid)
returns table(ordine_id uuid,importo numeric)
language plpgsql stable security definer set search_path='' as $$
declare d public.documenti_fiscali%rowtype; nc public.documenti_fiscali%rowtype;
  righe record; n int; somma numeric; incerte boolean; peso numeric; assegnata numeric;
  nota_tot numeric; inc_tot numeric; accumulato numeric; precedente numeric;
  totali jsonb:='{}'::jsonb; lordi jsonb:='{}'::jsonb; somma_note numeric:=0; una uuid;
begin
 select * into d from public.documenti_fiscali where id=p_fattura and company_id=p_company and deleted_at is null;
 if not found then return; end if;
 perform private.fattura_nc_native_verifica(p_company,p_fattura);
 if coalesce(public.documento_stornato_totale(p_fattura),0)=0 then return; end if;
 -- La fattura deve essere attribuita per intero per poter collocare lo storno.
 with candidati as (
  select d.ordine_id id where d.ordine_id is not null
  union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id
  union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id
 ), stati as (select x.id,s.stato,s.importo from candidati x cross join lateral private.fattura_quota_stato(p_company,d.id,x.id) s)
 select count(*) filter(where stato in ('intera','quota')),
  coalesce(sum(case when stato='intera' then abs(d.totale_documento) when stato='quota' then stati.importo else 0 end),0),
  coalesce(bool_or(stato='da_verificare'),false), min(id::text) filter(where stato in ('intera','quota'))::uuid
 into n,somma,incerte,una from stati;
 if n=0 or incerte or d.totale_documento is null or abs(d.totale_documento)<=0 or somma<>abs(d.totale_documento) then
  raise exception 'La fattura con nota di credito richiede una ripartizione completa' using errcode='P0001';
 end if;
 for nc in select * from public.documenti_fiscali x
  where x.company_id=p_company and x.documento_correlato_id=p_fattura and x.tipo='nota_credito'
   and x.stato not in ('bozza','annullata','rifiutata') and upper(btrim(coalesce(x.sdi_stato,'')))<>'NS' and x.deleted_at is null
 loop
  nota_tot:=abs(nc.totale_documento);inc_tot:=abs(coalesce(nc.totale_da_pagare,nc.totale_documento,0));
  if nota_tot is null or nota_tot<=0 then raise exception 'La nota di credito richiede un totale verificabile' using errcode='P0001'; end if;
  with candidati as (
   select nc.ordine_id id where nc.ordine_id is not null
   union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=nc.id
   union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=nc.id
  ), stati as (select x.id,s.stato,s.importo from candidati x cross join lateral private.fattura_quota_stato(p_company,nc.id,x.id) s)
  select count(*) filter(where stato in ('intera','quota')),
   coalesce(sum(case when stato='intera' then nota_tot when stato='quota' then stati.importo else 0 end),0),
   coalesce(bool_or(stato='da_verificare'),false)
  into n,somma,incerte from stati;
  if n=0 and not incerte and nc.ordine_id is null and una is not null
   and not exists(select 1 from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=nc.id)
   and not exists(select 1 from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=nc.id)
   and not exists(select 1 from private.fattura_commessa_ripartizioni r where r.company_id=p_company and r.fattura_id=nc.id) then
   -- Una sola commessa sulla fattura originale rende univoco lo storno senza
   -- riferimenti propri; se è divisa non si tenta alcuna deduzione.
   with candidati as (
    select d.ordine_id id where d.ordine_id is not null
    union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id
    union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id
   ) select count(*) into n from candidati x cross join lateral private.fattura_quota_stato(p_company,d.id,x.id) s where s.stato in ('intera','quota');
   if n<>1 then raise exception 'Ripartisci la nota di credito tra le commesse' using errcode='P0001'; end if;
   totali:=jsonb_set(totali,array[una::text],to_jsonb(coalesce((totali->>una::text)::numeric,0)+inc_tot),true);
   lordi:=jsonb_set(lordi,array[una::text],to_jsonb(coalesce((lordi->>una::text)::numeric,0)+nota_tot),true);
  else
   if incerte or n=0 or somma<>nota_tot then raise exception 'Ripartisci completamente la nota di credito' using errcode='P0001'; end if;
   accumulato:=0;
   for righe in
    with candidati as (
     select nc.ordine_id id where nc.ordine_id is not null
     union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=nc.id
     union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=nc.id
    ) select x.id,case when s.stato='intera' then nota_tot else s.importo end quota
      from candidati x cross join lateral private.fattura_quota_stato(p_company,nc.id,x.id) s
      where s.stato in ('intera','quota') order by x.id
   loop
    if not exists(select 1 from private.fattura_quota_stato(p_company,d.id,righe.id) x where x.stato in ('intera','quota')) then
     raise exception 'La nota indica una commessa non attribuita alla fattura' using errcode='P0001';
    end if;
    precedente:=accumulato;accumulato:=accumulato+righe.quota;
    assegnata:=round(inc_tot*accumulato/nota_tot,2)-round(inc_tot*precedente/nota_tot,2);
    totali:=jsonb_set(totali,array[righe.id::text],to_jsonb(coalesce((totali->>righe.id::text)::numeric,0)+assegnata),true);
    lordi:=jsonb_set(lordi,array[righe.id::text],to_jsonb(coalesce((lordi->>righe.id::text)::numeric,0)+righe.quota),true);
   end loop;
  end if;
  somma_note:=somma_note+inc_tot;
 end loop;
 if somma_note<>public.documento_stornato_totale(p_fattura) then raise exception 'Storno non riconciliato' using errcode='P0001'; end if;
 -- Il debito di ciascuna commessa viene usato come limite allo storno.
 accumulato:=0;
 for righe in
  with candidati as (
   select d.ordine_id id where d.ordine_id is not null
   union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=d.id
   union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=d.id
  ) select x.id,case when s.stato='intera' then abs(d.totale_documento) else s.importo end quota
    from candidati x cross join lateral private.fattura_quota_stato(p_company,d.id,x.id) s where s.stato in ('intera','quota') order by x.id
 loop
  precedente:=accumulato;accumulato:=accumulato+righe.quota;
  peso:=round(coalesce(d.totale_da_pagare,0)*accumulato/abs(d.totale_documento),2)-round(coalesce(d.totale_da_pagare,0)*precedente/abs(d.totale_documento),2);
  if coalesce((lordi->>righe.id::text)::numeric,0)>righe.quota then
   raise exception 'La nota supera la quota lorda della commessa' using errcode='P0001';
  end if;
  assegnata:=coalesce((totali->>righe.id::text)::numeric,0);
  if assegnata>peso then raise exception 'La nota supera il credito della commessa' using errcode='P0001'; end if;
  ordine_id:=righe.id;importo:=assegnata;return next;
 end loop;
 if coalesce(d.importo_pagato,0)>greatest(0,coalesce(d.totale_da_pagare,0)-somma_note) then
  raise exception 'Incasso superiore al credito residuo: verifica l''eccedenza' using errcode='P0001';
 end if;
end $$;
revoke all on function private.fattura_note_per_commessa(uuid,uuid) from public,anon,authenticated;

-- Le quote della fattura non provano a quale commessa sia destinato un
-- incasso parziale. Finché non c'è una imputazione verificabile del movimento,
-- i chiamanti storici non hanno un valore numerico certo da mostrare.
create or replace function private.fattura_incasso_verificabile(p_credito numeric,p_pagato numeric,p_bucket bigint,p_riparto numeric)
returns numeric language plpgsql immutable set search_path='' as $$
begin
 if p_bucket > 1 and p_pagato > 0 and p_pagato < p_credito then
  raise exception 'Incasso parziale su più commesse: attribuzione da verificare' using errcode='P0001';
 end if;
 return p_riparto;
end $$;
revoke all on function private.fattura_incasso_verificabile(numeric,numeric,bigint,numeric) from public,anon,authenticated;

-- Il totale netto può dipendere da note con una commessa diversa o assente.
-- La stessa selezione di nc_collegate_importo deve passare i controlli di lettura.
create function private.fattura_nc_importate_importo(p_company uuid,p_invoice uuid)
returns numeric language plpgsql stable security definer set search_path='' as $$
declare riservate boolean; importo numeric;
begin
  select coalesce(bool_or(nc.company_id is distinct from p_company or (auth.uid() is not null and (
      not private.fattura_riga_commerciale_visibile(p_company,to_jsonb(nc))
      or (nc.order_id is not null and (
        not coalesce(private.office_visible_order(nc.order_id),false)
        or not private.fattura_commessa_commerciale_visibile(p_company,nc.order_id)
        or not (coalesce((private.office_order_rights(nc.order_id)->>'amounts')::boolean,false)
          or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))))
      or (nc.order_id is null and not (coalesce(public.has_permission_for_company(auth.uid(),'can_view_billing',p_company),false)
         or coalesce(public.user_can_read_accountant_company(p_company),false)
         or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false)))
    ))),false),coalesce(sum(coalesce(nc.total,0)),0)
  into riservate,importo
  from public.invoices nc where nc.credited_invoice_id=p_invoice
    and nc.document_type in ('credit_note','nota_credito') and nc.deleted_at is null and coalesce(nc.status,'')<>'cancelled';
  if riservate then raise exception 'Credito non disponibile con i permessi correnti' using errcode='42501';end if;
  return importo;
end $$;
revoke all on function private.fattura_nc_importate_importo(uuid,uuid) from public,anon,authenticated,service_role;

create or replace function private.fattura_crediti_per_commessa(p_company uuid,p_ordine uuid)
returns table(order_id uuid,documento_id uuid,invoice_id uuid,numero text,da_pagare_originale numeric,
  credito_lordo numeric,pagato_lordo numeric,pagato_il date,scadenza date)
language plpgsql stable security definer set search_path='' as $$
begin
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
      and (p_ordine is null or o.id=p_ordine)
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
      and (p_ordine is null or d.ordine_id=p_ordine
        or exists(select 1 from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id and f.ordine_id=p_ordine)
        or exists(select 1 from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id and q.ordine_id=p_ordine))
      and (auth.uid() is null or exists (
        select 1 from (select d.ordine_id id where d.ordine_id is not null
          union select f.ordine_id from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
          union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id) vis
        where private.office_visible_order(vis.id) and private.fattura_commessa_commerciale_visibile(p_company,vis.id)
          and (coalesce((private.office_order_rights(vis.id)->>'amounts')::boolean,false) or public.puo_gestire_documento_fiscale(p_company,'fattura'))
      ))
  ), links_base as (
    select d.id fattura_id,x.id ordine_id,
      case when s.stato='intera' then 1::numeric
        else least(1,greatest(0,s.importo/nullif(abs(d.totale_documento),0))) end quota
    from native d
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
      from native d left join links_base b on b.fattura_id=d.id group by d.id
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
      and private.fattura_riga_commerciale_visibile(p_company,to_jsonb(i))
      and private.fattura_commessa_commerciale_visibile(p_company,o.id)
      and private.office_visible_order(o.id)
      and (coalesce((private.office_order_rights(o.id)->>'amounts')::boolean,false) or coalesce(public.puo_gestire_documento_fiscale(p_company,'fattura'),false))
      and (p_ordine is null or i.order_id=p_ordine)
      and i.document_type in ('invoice','fattura','fattura_accompagnatoria','parcella')
      and i.status not in ('draft','bozza','cancelled','canceled','annullata','credited')
  ), importate_nette as materialized (
    select i.*,greatest(0,i.total-private.fattura_nc_importate_importo(p_company,i.id)) credito
      from importate_visibili i
  )
  select l.ordine_id,d.id,null::uuid,d.numero,l.debito,l.credito_quota,
    private.fattura_incasso_verificabile(d.credito,least(d.credito,greatest(0,coalesce(d.importo_pagato,0))),l.bucket_positivi,
      round((private.fattura_riparto_monotono(l.pesi,round(least(d.credito,greatest(0,coalesce(d.importo_pagato,0)))*100)))[l.posizione]/100,2)),
    coalesce((select max(m.data_movimento) from public.movimenti_cassa_native m where m.documento_id=d.id and m.tipo='incasso'),d.pagato_at::date),d.data_scadenza
    from native d join links l on l.fattura_id=d.id join public.orders o on o.id=l.ordine_id
    where o.company_id=p_company and o.deleted_at is null and (p_ordine is null or o.id=p_ordine)
      and private.fattura_commessa_commerciale_visibile(p_company,o.id)
  union all
  select i.order_id,null::uuid,i.id,i.invoice_number,i.credito,i.credito,
    case when i.status in ('paid','pagata') then i.credito
      else least(i.credito,greatest(0,coalesce(i.paid_amount,0))) end,i.payment_date,i.due_date
    from importate_nette i;
end $$;
revoke all on function private.fattura_crediti_per_commessa(uuid,uuid) from public,anon,authenticated;

-- I consumatori aziendali storici mantengono lo stesso contratto fail-closed.
create or replace function public.commessa_documenti_credito(p_company uuid)
returns table(order_id uuid,documento_id uuid,invoice_id uuid,numero text,da_pagare_originale numeric,
  credito_lordo numeric,pagato_lordo numeric,pagato_il date,scadenza date)
language sql stable security definer set search_path='' as $$
 select c.order_id,c.documento_id,c.invoice_id,c.numero,c.da_pagare_originale,
   case when upper(btrim(coalesce(d.sdi_stato,'')))='NS' then c.pagato_lordo else c.credito_lordo end,
   c.pagato_lordo,c.pagato_il,c.scadenza
 from private.fattura_crediti_per_commessa(p_company,null) c
 left join public.documenti_fiscali d on d.id=c.documento_id and d.company_id=p_company
$$;
revoke all on function public.commessa_documenti_credito(uuid) from public,anon,authenticated;

-- Uno scarto SDI lascia visibile l'incasso. Lo scadenzario pareggia il
-- credito con l'incasso già avvenuto; il fatturato della commessa è zero.
do $scarto_sdi_commesse$
declare
  ramo record;
  definizione text;
  precedente text := $s$    select d.* from public.commessa_documenti_credito(p_company_id) d where d.order_id=any(p_ids) and importi$s$;
  aggiornato text := $s$    select c.order_id,c.documento_id,c.invoice_id,c.numero,c.pagato_lordo,c.scadenza,
      case when upper(btrim(coalesce(d.sdi_stato,'')))='NS' then 0 else c.credito_lordo end credito_lordo
    from public.commessa_documenti_credito(p_company_id) c
    left join public.documenti_fiscali d on d.id=c.documento_id and d.company_id=p_company_id
    where c.order_id=any(p_ids) and importi$s$;
begin
  for ramo in select * from private.fattura_rpc_implementazioni('public.commesse_importi_finanziari(uuid,uuid[])'::regprocedure) loop
    definizione := pg_get_functiondef(ramo.funzione);
    if strpos(definizione,precedente)=0 then
      raise exception 'Proiezione importi finanziari diversa dal previsto: %',ramo.funzione;
    end if;
    execute replace(definizione,precedente,aggiornato);
  end loop;
end $scarto_sdi_commesse$;

-- Proiezione interna univoca per i piani rate: la riga con ordine_id NULL
-- conserva ogni parte non attribuita. Non espone altre commesse ai client.
create or replace function private.fattura_quote_finanziarie(p_company uuid,p_fattura uuid)
returns table(ordine_id uuid,quota_lorda numeric,debito_quota numeric,credito_quota numeric,incassato_quota numeric)
language sql stable security definer set search_path='' as $$
 with documento as (
  select d.*, greatest(0,coalesce(d.totale_da_pagare,0)-public.documento_stornato_totale(d.id)) credito
  from public.documenti_fiscali d where d.company_id=p_company and d.id=p_fattura and d.deleted_at is null
 ), attribuite as (
  select c.order_id,case when s.stato='intera' then abs(d.totale_documento) else s.importo end quota,
    c.da_pagare_originale debito,c.credito_lordo credito,c.pagato_lordo incassato
  from private.fattura_crediti_per_commessa(p_company,null) c join documento d on d.id=c.documento_id
   cross join lateral private.fattura_quota_stato(p_company,d.id,c.order_id) s
  where s.stato in ('quota','intera')
 )
 select a.order_id,a.quota,a.debito,a.credito,a.incassato from attribuite a
 union all
 select null::uuid, greatest(0,abs(d.totale_documento)-coalesce(sum(a.quota),0)),
   greatest(0,coalesce(d.totale_da_pagare,0)-coalesce(sum(a.debito),0)),
   greatest(0,d.credito-coalesce(sum(a.credito),0)),
   greatest(0,least(d.credito,greatest(0,coalesce(d.importo_pagato,0)))-coalesce(sum(a.incassato),0))
 from documento d left join attribuite a on true
 group by d.totale_documento,d.totale_da_pagare,d.credito,d.importo_pagato
 having abs(d.totale_documento)>coalesce(sum(a.quota),0);
$$;
revoke all on function private.fattura_quote_finanziarie(uuid,uuid) from public,anon,authenticated;

-- Esponiamo alla sola commessa autorizzata gli importi già arrotondati dalla
-- proiezione canonica, senza rivelare le altre commesse o ricalcolare i centesimi.
create or replace function public.fattura_quote_incassi_commessa(p_company uuid,p_ordine uuid)
returns table(fattura_id uuid,credito_quota numeric,incassato_quota numeric)
language plpgsql stable security definer set search_path='' as $$
begin
 perform 1 from public.fattura_quote_per_commessa(p_company,p_ordine) limit 1;
 if not private.fattura_commessa_commerciale_visibile(p_company,p_ordine) then
   raise exception 'Commessa non disponibile' using errcode='42501';
 end if;
 return query select d.documento_id,
   case when upper(btrim(coalesce(n.sdi_stato,'')))='NS' then d.pagato_lordo else d.credito_lordo end,
   d.pagato_lordo
  from private.fattura_crediti_per_commessa(p_company,p_ordine) d
  left join public.documenti_fiscali n on n.id=d.documento_id and n.company_id=p_company
  where d.order_id=p_ordine and d.documento_id is not null;
end $$;
revoke all on function public.fattura_quote_incassi_commessa(uuid,uuid) from public,anon;
grant execute on function public.fattura_quote_incassi_commessa(uuid,uuid) to authenticated;

create or replace function private.tes_commesse_riga(p_company uuid,p_tipo text,p_id uuid,p_quota numeric)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb; tot numeric; n int; o uuid; c uuid; alloc jsonb; lordo numeric; incompleta boolean;
begin
 if p_tipo in ('documento','invoice') then
  select abs(d.totale_documento) into lordo from public.documenti_fiscali d where d.id=p_id and d.company_id=p_company and d.deleted_at is null;
  if found then
   -- Una parte non assegnata o un riferimento storico incerto richiede una
   -- scelta esplicita: non distribuire l'intero movimento sulle sole quote note.
   with candidati as (
    select d.ordine_id as id from public.documenti_fiscali d where d.id=p_id and d.company_id=p_company and d.ordine_id is not null
    union select f.ordine_id from public.fattura_ordine f where f.company_id=p_company and f.fattura_id=p_id
    union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=p_company and q.fattura_id=p_id
   ), stati as (
    select x.id,s.stato,s.importo from candidati x cross join lateral private.fattura_quota_stato(p_company,p_id,x.id) s
   )
   select count(*) filter(where stato in ('quota','intera')),
     coalesce(sum(case when stato='intera' then lordo when stato='quota' then importo else 0 end),0),
     coalesce(bool_or(stato='da_verificare'),false),
     (select jsonb_agg(jsonb_build_object('order_id',v.id,'quota',
       round(p_quota*v.cumulata/nullif(lordo,0),2)-round(p_quota*(v.cumulata-v.valore)/nullif(lordo,0),2)) order by v.id)
       from (select id,valore,sum(valore) over(order by id) cumulata from
         (select id,case when stato='intera' then lordo else importo end valore from stati where stato in ('quota','intera')) q) v)
    into n,tot,incompleta,r from stati;
   -- Un singolo movimento non contiene l'ordine degli incassi precedenti:
   -- con più commesse l'assegnazione automatica dei centesimi non è provabile.
   if incompleta or n>1 or (n>0 and (lordo is null or lordo<=0 or abs(tot-lordo)>0.005)) then
    return jsonb_build_object('da_completare',true);
   end if;
   return coalesce(r,'[]'::jsonb);
  end if;
  select count(*),sum(coalesce(importo_associato,0)) into n,tot from public.fattura_ordine where company_id=p_company and fattura_id=p_id;
  if n=1 then
   select jsonb_build_array(jsonb_build_object('order_id',ordine_id,'quota',round(p_quota,2))) into r from public.fattura_ordine where company_id=p_company and fattura_id=p_id;
   return r;
  elsif n>1 then
   -- Una singola quota non descrive gli incassi precedenti: l'attribuzione
   -- automatica sarebbe arbitraria e gli arrotondamenti possono creare centesimi.
   return jsonb_build_object('da_completare',true);
  end if;
  select d.ordine_id into o from public.documenti_fiscali_elenco_operativo d where d.id=p_id and d.company_id=p_company;
 elsif p_tipo='scadenza' then
  select s.order_id,s.cost_id into o,c from public.scadenze s where s.id=p_id and s.company_id=p_company;
  if o is null and c is not null then
   select cc.order_id,cc.allocations into o,alloc from public.company_costs cc where cc.id=c and cc.company_id=p_company;
   if o is null and jsonb_typeof(alloc)='array' and jsonb_array_length(alloc)>0 then
    -- Non indovinare come un pagamento parziale è ripartito sui costi.
    -- Un'unica assegnazione valida al 100% è l'unico caso non ambiguo.
    if jsonb_array_length(alloc)<>1 then return jsonb_build_object('da_completare',true); end if;
    select jsonb_agg(jsonb_build_object('order_id',(a->>'order_id')::uuid,'quota',round(p_quota,2))) into r
      from jsonb_array_elements(alloc) a where a->>'order_id'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        and case when a->>'pct'~'^[0-9]+(\.[0-9]+)?$' then (a->>'pct')::numeric=100 else false end
        and case when a->>'order_id'~*'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          then exists(select 1 from public.orders x where x.id=(a->>'order_id')::uuid and x.company_id=p_company and x.deleted_at is null)
          else false end;
    return coalesce(r,jsonb_build_object('da_completare',true));
   end if;
  end if;
 elsif p_tipo='rata' then
  select i.order_id into o from public.order_installments i join public.orders x on x.id=i.order_id and x.company_id=p_company where i.id=p_id;
 end if;
 return case when o is null then '[]'::jsonb else jsonb_build_array(jsonb_build_object('order_id',o,'quota',round(p_quota,2))) end;
end $$;
revoke all on function private.tes_commesse_riga(uuid,text,uuid,numeric) from public,anon,authenticated;
