-- Quanto resta da incassare su una commessa: lo stesso numero dappertutto (28/12/2026).
--
-- 1. Scadenzario: appena una rata veniva fatturata sparivano tutte le altre rate della commessa. Tre rate da
--    10.000, incassata la prima: «da incassare 0» invece di 20.000. Ora ogni rata si riduce di quanto è già nello
--    scadenzario per la sua fattura, e le scadenze della commessa senza rata si scalano dalle prime rate.
--    Vale anche per una fattura più piccola della rata: resta la differenza.
-- 2. Crediti verso clienti a una data (stato patrimoniale): contano le date degli incassi, non lo stato di oggi.
--    Una fattura con 4.000 incassati a dicembre e 6.000 a gennaio al 31/12 vale 6.000, non 10.000.
-- 3. Split payment e ritenute: la parte che il cliente versa allo Stato non si aspetta dal cliente. La commessa
--    restava «da incassare» per sempre e la rata non si chiudeva.
-- 4. commesse_incassi_senza_rata: per l'elenco commesse, gli incassi delle fatture non legate a una rata.
--
-- Solo funzioni, si può rilanciare.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $scadenze$
declare v_def text; x record; v_n integer;
begin
  for x in select * from (values
    -- 1. Le rate si leggono tutte; quello che c'è già si scala più sotto.
    ('public.scadenzario_fonti(uuid)',
     $a$      where (r.amount is null or r.amount>0) and not exists(select 1 from scadenze_azienda s
        where s.order_id=r.order_id and s.direction='entrata' and s.status<>'annullata')$a$,
     $b$      where r.amount is null or r.amount>0$b$),
    ('public.scadenzario_fonti(uuid)',
     $a$      select s.order_id, s.direction, coalesce(a.status,s.status) status, s.invoice_id, s.notes$a$,
     $b$      select s.order_id, s.direction, coalesce(a.status,s.status) status, s.invoice_id, s.notes,
        coalesce(substring(s.notes from '\[DOC:([0-9a-f-]{36})\]'),s.invoice_id::text) documento,
        -- Di una fattura importata conta tutto: il residuo delle rate non toglie quello che ha già incassato.
        case when s.direction<>'entrata' or coalesce(a.status,s.status)='annullata' then 0
          when s.invoice_id is not null then greatest(0,coalesce(s.amount,0))
          when coalesce(a.status,s.status)='pagata' then 0
          else greatest(0,coalesce(s.amount,0)-coalesce(s.paid_amount,0)) end aperto,
        case when s.direction<>'entrata' or s.invoice_id is null or coalesce(a.status,s.status)='annullata' then 0
          when coalesce(a.status,s.status)='pagata' then greatest(0,coalesce(s.amount,0)) else greatest(0,coalesce(s.paid_amount,0)) end pagato_importato$b$),
    ('public.scadenzario_fonti(uuid)',
     $a$      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.id=any(array(select r.id::uuid from rate_commesse r where r.id ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
    )$a$,
     $b$      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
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
    )$b$),
    ('public.scadenzario_fonti(uuid)', $a$    from rate_commesse r
    join ordini o on o.id=r.order_id$a$, $b$    from da_aggiungere r
    join ordini o on o.id=r.order_id$b$),
    -- Un importo nascosto non si può scalare: con una scadenza già presente la rata non si ripete.
    ('public.scadenzario_fonti(uuid)', $a$    where (r.amount is null or r.amount>0)
      and not exists(select 1 from scadenze_azienda s where s.invoice_id=i.invoice_id)
      and not exists(select 1 from scadenze_azienda s where s.notes like '%[DOC:'||coalesce(i.documento_fiscale_id::text,r.id)||']%');$a$,
     $b$    where case when r.originale is null then not r.ridotta else r.amount>case when r.ridotta then 0.011 else 0 end end;$b$),
    -- 3. La parte che non passa dal cliente.
    ('public.rate_da_incassare(uuid)', $a$q.order_id=r.order_id),d.importo_pagato,0)$a$,
     $b$q.order_id=r.order_id),coalesce(d.importo_pagato,0)+least(greatest(0,d.totale_documento-coalesce(d.totale_da_pagare,d.totale_documento)),greatest(0,r.importo-coalesce(d.totale_da_pagare,d.totale_documento))),0)$b$),
    -- Prima il collegamento, poi chi lo usa: ogni passo viene compilato da solo.
    ('public.rate_da_incassare(uuid)', $a$    left join incassato inc on inc.order_id = ord.order_id$a$,
     $b$    left join incassato inc on inc.order_id = ord.order_id
    left join (select dn.ordine_id, sum(dn.totale_documento - dn.totale_da_pagare) as non_esigibile
                 from public.documenti_fiscali dn
                where dn.company_id = p_company and dn.ordine_id is not null and dn.deleted_at is null
                  and dn.tipo <> 'nota_credito' and dn.totale_da_pagare < dn.totale_documento
                  and dn.stato not in ('bozza', 'annullata', 'stornata', 'rifiutata')
                  and exists (select 1 from public.movimenti_cassa_native mn where mn.documento_id = dn.id)
                  -- A misura il totale è già la somma dei crediti; nelle unità il conto è per unità.
                  and not exists (select 1 from public.orders om where om.id = dn.ordine_id
                                   and om.order_type = 'appaltatore_lavoro' and om.valorizzazione = 'a_misura')
                  and not exists (select 1 from public.unita_immobiliari um2 where um2.order_id = dn.ordine_id)
                group by dn.ordine_id) ne on ne.ordine_id = ord.order_id$b$),
    ('public.rate_da_incassare(uuid)', $a$greatest(0, o.totale - coalesce(inc.i, 0))$a$,
     $b$greatest(0, o.totale - coalesce(inc.i, 0) - coalesce(ne.non_esigibile, 0))$b$),
    ('public.allinea_rata_da_fattura()', $a$coalesce(NEW.importo_pagato, 0) >= coalesce(r.amount, 0) - 0.01 THEN$a$,
     $b$coalesce(NEW.importo_pagato, 0) + greatest(0, coalesce(NEW.totale_documento, 0) - coalesce(NEW.totale_da_pagare, NEW.totale_documento, 0)) >= coalesce(r.amount, 0) - 0.01 THEN$b$),
    -- 2. Crediti a una data.
    ('private.cg_crediti_clienti_al(uuid,date)', $a$           d.pagato_at::date as data_incasso_documento,$a$,
     $b$           (d.pagato_at at time zone 'Europe/Rome')::date as data_incasso_documento,
           coalesce(d.importo_pagato, 0) as incassato_documento,$b$),
    ('private.cg_crediti_clienti_al(uuid,date)', $a$    left join righe r on r.invoice_id = e.id$a$,
     $b$    left join righe r on r.invoice_id = e.id
    left join (select m.documento_id, sum(m.importo) as tutti, sum(m.importo) filter (where m.data_movimento <= p_rif) as entro
                 from public.movimenti_cassa_native m
                where m.company_id = p_company and m.tipo = 'incasso' and m.documento_id is not null
                group by m.documento_id) mv on mv.documento_id = e.id$b$),
    ('private.cg_crediti_clienti_al(uuid,date)', $a$      when e.origine = 'documenti_fiscali' and e.data_incasso_documento > p_rif$a$,
     $b$      -- Con gli incassi registrati contano le loro date; l'incassato senza movimento vale dalla data scritta.
      when e.origine = 'documenti_fiscali' and mv.documento_id is not null
        then e.segno * greatest(0, e.totale_documento - coalesce(mv.entro, 0)
          - case when e.data_incasso_documento is null or e.data_incasso_documento <= p_rif
                 then greatest(0, e.incassato_documento - mv.tutti) else 0 end)
      when e.origine = 'documenti_fiscali' and e.data_incasso_documento > p_rif$b$)
  ) t(funzione, prima, dopo) loop
    -- In produzione questo commento non c'è, nella ricostruzione dai file sì: il pezzo cercato lo attraversa.
    v_def := replace(pg_get_functiondef(x.funzione::regprocedure), $c$      -- Le scadenze già esplicite della commessa hanno precedenza: non si
      -- aggiunge una seconda previsione dello stesso credito.
$c$, '');
    if strpos(v_def, x.dopo) > 0 then continue; end if;
    v_n := (length(v_def) - length(replace(v_def, x.prima, ''))) / length(x.prima);
    if v_n <> 1 then raise exception '%: il punto «%» c''è % volte', x.funzione, left(btrim(x.prima), 70), v_n; end if;
    execute replace(v_def, x.prima, x.dopo);
  end loop;
end $scadenze$;

-- 4. Il calcolo sta in una funzione privata; quella pubblica passa solo le commesse che chi chiama vede davvero.
create or replace function private.commesse_incassi_senza_rata_calcola(p_company uuid, p_ids uuid[])
returns table(id uuid, incassato numeric, non_esigibile numeric)
language plpgsql stable security definer set search_path to '' as $$
begin
  if auth.uid() is null or public.user_can_access_company(p_company) is not true then
    raise exception 'Accesso non autorizzato a questa azienda.' using errcode = '42501';
  end if;
  if private.authorization_order_money_allowed(p_company, 'can_view_order_amounts.3') is not true then return; end if;
  return query
  select o.id,
         coalesce(sum(greatest(0, d.pagato - d.sulle_rate)) filter (where not d.con_rata), 0)::numeric,
         coalesce(sum(d.non_esigibile) filter (where not d.con_quote), 0)::numeric
    from public.orders o
    join lateral (
      select coalesce((select sum(m.importo) from public.movimenti_cassa_native m where m.documento_id = f.id and m.tipo = 'incasso'), 0) as pagato,
             coalesce((select sum(q.incassato) from private.quote_fattura_rate(f.id) q), 0) as sulle_rate,
             case when f.tipo <> 'nota_credito' then greatest(0, coalesce(f.totale_documento, 0) - coalesce(f.totale_da_pagare, f.totale_documento, 0)) else 0 end as non_esigibile,
             exists (select 1 from public.order_installments i where i.documento_fiscale_id = f.id and i.documento_quota_lorda is null) as con_rata,
             exists (select 1 from public.order_installments i where i.documento_fiscale_id = f.id and i.documento_quota_lorda is not null) as con_quote
        from public.documenti_fiscali f
       where f.ordine_id = o.id and f.company_id = o.company_id and f.deleted_at is null
         and f.stato not in ('bozza', 'annullata', 'stornata', 'rifiutata')
    ) d on true
   where o.company_id = p_company and o.id = any(p_ids) and o.deleted_at is null
     and (o.order_type = 'appaltatore_lavoro' and o.valorizzazione = 'a_misura') is not true
     and not exists (select 1 from public.unita_immobiliari u where u.order_id = o.id)
   group by o.id;
end $$;
revoke all on function private.commesse_incassi_senza_rata_calcola(uuid, uuid[]) from public, anon;
grant execute on function private.commesse_incassi_senza_rata_calcola(uuid, uuid[]) to authenticated, service_role;

create or replace function public.commesse_incassi_senza_rata(p_company_id uuid, p_ids uuid[])
returns table(id uuid, incassato numeric, non_esigibile numeric)
language plpgsql stable security invoker set search_path to '' as $$
declare v_ids uuid[];
begin
  if cardinality(p_ids) > 200 then raise exception 'Richiedi al massimo 200 commesse per volta.' using errcode = '22023'; end if;
  select array_agg(o.id) into v_ids from public.orders o where o.company_id = p_company_id and o.id = any(p_ids);
  if v_ids is null then return; end if;
  return query select c.id, c.incassato, c.non_esigibile from private.commesse_incassi_senza_rata_calcola(p_company_id, v_ids) c;
end $$;
revoke all on function public.commesse_incassi_senza_rata(uuid, uuid[]) from public, anon;
grant execute on function public.commesse_incassi_senza_rata(uuid, uuid[]) to authenticated, service_role;
