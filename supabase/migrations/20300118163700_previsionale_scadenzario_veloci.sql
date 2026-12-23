-- Previsionale e Scadenzario veloci anche con tanti dati: stessi numeri, stessi permessi, stesso ordine delle righe.
--
-- Il Previsionale superava gli 8 secondi concessi a una lettura e lo Scadenzario ne impiegava da 3 a 5. Nessuna causa
-- era nei dati: erano conti rifatti più volte.
--
--  1. CREDITI DELLE COMMESSE. rate_da_incassare calcolava quattro volte gli stessi crediti. In più
--     plan_cache_mode=force_custom_plan sulla funzione dei crediti vale anche per tutto ciò che la funzione chiama:
--     centinaia di piccoli controlli di accesso ripianificati a ogni riga. Ora il piano su misura resta solo alle due
--     letture grandi (EXECUTE), e i controlli sulla commessa si fanno una volta per commessa, non per ogni fattura.
--  2. RATE DEI FORNITORI. Con le regole di accesso il database si aspetta una riga per elenco e incrociava ogni rata con
--     ogni pagamento. Ora gli elenchi si mettono in fila e si raggruppano.
--  3. SALDI DELLE SCADENZE. Il permesso sull'azienda si ricalcolava per ogni scadenza. Ora una volta; il controllo delle
--     regole commerciali resta su ogni riga.
--  4. QUOTE DEI FORNITORI. Per ogni quota si componeva il conto di tutte le fatture dell'azienda per leggerne una. Per un
--     commercialista, o con regole commerciali attive, il permesso sull'azienda si ricalcolava anche per ogni costo.
--  5. FONTE DELLO SCADENZARIO. Il confronto degli id come testo faceva leggere le rate di tutte le aziende, con le regole
--     di accesso riga per riga. Ora solo quelle delle commesse da incassare. E l'istruzione dei costi ha sempre il piano
--     dell'azienda che la chiede: con quello di un'azienda media confrontava ogni costo con ogni quota.
--
-- Non cambiano le regole di accesso delle tabelle, né chi può eseguire le funzioni. Rilanciarla non cambia niente.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Qui sotto si riscrivono funzioni intere: se nel frattempo un'altra migrazione ne ha cambiata una, ci si ferma invece
-- di cancellarle la modifica. «prima» è l'impronta del testo di partenza, «segno» una riga che c'è solo in quello nuovo.
DO $guardia$
DECLARE r record; v_testo text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('private.fattura_riga_commerciale_visibile(uuid,jsonb)', '152be9f87c222d010d637fc1252491c2', 'c.allowed,c.values_allowed into strict permesso'),
    ('private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid)', '97aa9d48babc18aa1b2faf4c266548a4', 'commesse_viste as materialized'),
    ('public.rate_importi(uuid)', '3708a0498b9a477332e9924afd789b96', 'private.rate_importi_del_piano('),
    ('public.rate_incassi(uuid)', '2cf4d683de361509b5521b233c33c06d', 'private.rate_incassi_del_piano('),
    ('public.rate_da_incassare(uuid)', '8e7c1c061770fb0720d999e394fe1519', 'private.rate_importi_del_piano('),
    ('public.scadenzario_rate_fornitori(uuid)', '8275a2ba0fb36562a2d0e02edd8dae5d', 'visibili as materialized'),
    ('private.scadenza_saldo_native_read(public.scadenze)', '3428b5e298f11634aa01925fa18b5613', 'private.scadenze_saldi_lettura_azienda('),
    ('private.scadenze_saldi_autorizzati(uuid,uuid[])', '1dbc55f550fa49afca4dad63336f7b0f', 'private.scadenze_saldi_lettura_azienda('),
    ('private.fatture_ricevute_netto_originario(uuid,integer,uuid)', 'de4b86feb6fec2bfc49d138e7e434922', 'if p_fattura is not null then')
  ) AS x(firma, prima, segno) LOOP
    SELECT p.prosrc INTO v_testo FROM pg_catalog.pg_proc p WHERE p.oid = to_regprocedure(r.firma);
    IF v_testo IS NULL OR (md5(v_testo) <> r.prima AND strpos(v_testo, r.segno) = 0) THEN
      RAISE EXCEPTION 'Testo inatteso di %: un''altra migrazione l''ha cambiata, rivedere prima di sovrascriverla', r.firma USING ERRCODE = '55000';
    END IF;
  END LOOP;
  IF to_regclass('private.commercial_rpc_versions') IS NOT NULL
     AND to_regprocedure('private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])') IS NULL THEN
    RAISE EXCEPTION 'Manca il controllo commerciale che risponde insieme per riga e valori' USING ERRCODE = '55000';
  END IF;
END
$guardia$;

-- 1. Crediti delle commesse.

create or replace function private.fattura_riga_commerciale_visibile(p_company uuid, p_riga jsonb)
 returns boolean
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare permesso record;
begin
 if auth.uid() is null then return true;end if;
 if to_regprocedure('private.commercial_ancestor_coppia(uuid,uuid,jsonb,text,integer,text[])') is null then
  if to_regclass('private.commercial_rpc_versions') is not null then
   raise exception 'Controllo di accesso commerciale non disponibile' using errcode='42501';
  end if;
  return true;
 end if;
 -- La catena risponde insieme se la riga si vede e se se ne vedono i valori:
 -- chiederlo due volte la ripercorreva tutta, per ogni fattura.
 select c.allowed,c.values_allowed into strict permesso
  from private.commercial_ancestor_coppia(auth.uid(),p_company,p_riga,'view',0,'{}'::text[]) c;
 return coalesce(permesso.allowed,false) and coalesce(permesso.values_allowed,false);
end
$function$;

create or replace function private.fattura_crediti_per_commessa_scope(p_company uuid, p_ordini uuid[], p_documento uuid)
 returns table(order_id uuid, documento_id uuid, invoice_id uuid, numero text, da_pagare_originale numeric, credito_lordo numeric, pagato_lordo numeric, pagato_il date, scadenza date)
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare incerte boolean;
begin
  if p_ordini is not null and cardinality(p_ordini)=0 then return;end if;
  -- Le due letture passano da EXECUTE perché il piano deve conoscere azienda e
  -- commesse della richiesta. Prima lo otteneva plan_cache_mode=force_custom_plan
  -- su tutta la funzione, che però valeva anche per ogni controllo chiamato qui
  -- dentro: centinaia di piccole letture ripianificate una per una.
  -- $1 azienda, $2 commesse richieste, $3 documento richiesto.
  --
  -- I chiamanti storici non hanno un campo per rappresentare somme incerte.
  -- Fermare la proiezione è preferibile a esporre come definitivo uno zero.
  execute $verifica$
  select exists (
    select 1 from public.documenti_fiscali d
    cross join lateral (
      select d.ordine_id as id where d.ordine_id is not null
      union select f.ordine_id from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
      union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id
    ) o
    cross join lateral private.fattura_quota_stato(d.company_id,d.id,o.id) s
    where d.company_id=$1 and d.deleted_at is null and d.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','invoice','debit_note','TD01','TD02','TD03','TD05','TD06','TD07','TD09','TD24','TD25')
      and (d.stato not in ('bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','stornata','rifiutata','in_invio','errore')
        or (d.stato='rifiutata' and upper(btrim(coalesce(d.sdi_stato,'')))='NS'))
      and s.stato='da_verificare'
      and ($2 is null or o.id=any($2)) and ($3 is null or d.id=$3)
      and private.fattura_commessa_commerciale_visibile($1,o.id)
      and (auth.uid() is null or (private.office_visible_order(o.id) and (coalesce((private.office_order_rights(o.id)->>'amounts')::boolean,false) or public.puo_gestire_documento_fiscale($1,'fattura'))))
  )
  $verifica$ into incerte using p_company,p_ordini,p_documento;
  if incerte then
    raise exception 'Le quote di una fattura tra commesse richiedono verifica' using errcode='P0001';
  end if;
  return query execute $lettura$
  with documenti as materialized (
    select d.id,d.company_id,d.ordine_id
    from public.documenti_fiscali d
    where d.company_id=$1 and d.deleted_at is null and d.tipo in ('fattura','fattura_pa','parcella','fattura_accompagnatoria','acconto_fattura','acconto_parcella','fattura_riepilogativa','fattura_differita_b','nota_debito','invoice','debit_note','TD01','TD02','TD03','TD05','TD06','TD07','TD09','TD24','TD25')
      -- Una fattura scartata può conservare incassi anche se lo SdI l'ha
      -- riportata nello stato rifiutata. Si applicano gli stessi controlli quote.
      and (d.stato not in ('bozza','draft','annullata','annullato','cancelled','canceled','void','deleted','stornata','rifiutata','in_invio','errore')
        or (d.stato='rifiutata' and upper(btrim(coalesce(d.sdi_stato,'')))='NS'))
      -- Filtra le fatture, non le loro quote: ogni ripartizione deve comunque
      -- includere tutte le commesse per conservare correttamente i centesimi.
      and ($3 is null or d.id=$3) and ($2 is null or d.ordine_id=any($2)
        or exists(select 1 from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id and f.ordine_id=any($2))
        or exists(select 1 from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id and q.ordine_id=any($2)))
  ), commesse_dei_documenti as materialized (
    select d.id documento_id,x.id ordine_id
    from documenti d
    cross join lateral (
      select d.ordine_id as id where d.ordine_id is not null
      union select f.ordine_id from public.fattura_ordine f where f.company_id=d.company_id and f.fattura_id=d.id
      union select q.ordine_id from private.fattura_commessa_quote q where q.company_id=d.company_id and q.fattura_id=d.id
    ) x
  ), importate as materialized (
    select i.id,i.order_id,i.invoice_number,i.total,i.status,i.paid_amount,i.payment_date,i.due_date
    from public.invoices i
    where i.company_id=$1 and i.deleted_at is null and i.order_id is not null
      and $3 is null and ($2 is null or i.order_id=any($2))
      and i.document_type in ('invoice','fattura','fattura_accompagnatoria','parcella')
      and i.status not in ('draft','bozza','cancelled','canceled','annullata','credited')
  ), commesse as materialized (
    -- I controlli dipendono dalla commessa, non dalla fattura: si fanno una
    -- volta per commessa. Vale solo per commesse presenti di questa azienda.
    select c.id,private.fattura_commessa_commerciale_visibile($1,c.id) commerciale
    from (select l.ordine_id id from commesse_dei_documenti l union select i.order_id from importate i) c
  ), commesse_viste as materialized (
    select c.id from commesse c
    where c.commerciale and private.office_visible_order(c.id)
      and ((select coalesce(public.puo_gestire_documento_fiscale($1,'fattura'),false))
        or coalesce((private.office_order_rights(c.id)->>'amounts')::boolean,false))
  ), native as (
    select d.*,greatest(0,d.totale_da_pagare-public.documento_stornato_totale(d.id)) credito
    from public.documenti_fiscali d join documenti c on c.id=d.id
    where auth.uid() is null or exists (
      select 1 from commesse_dei_documenti l join commesse_viste v on v.id=l.ordine_id where l.documento_id=d.id)
  ), native_verificate as materialized (
    -- Il controllo che ferma la lettura si chiama solo per chi ha un doppione.
    select d.* from native d
    where case when exists(select 1 from private.fattura_collisioni_pendenti s where s.company_id=$1 and s.archivio_a='documenti_fiscali' and s.id_a=d.id)
        or exists(select 1 from private.fattura_collisioni_pendenti s where s.company_id=$1 and s.archivio_b='documenti_fiscali' and s.id_b=d.id)
      then fatture_verifica_accesso.collisione_riga(d.company_id,'documenti_fiscali',d.id) else true end
  ), links_base as (
    select d.id fattura_id,x.ordine_id,
      case when s.stato='intera' then 1::numeric
        else least(1,greatest(0,s.importo/nullif(abs(d.totale_documento),0))) end quota
    from native_verificate d
    join commesse_dei_documenti x on x.documento_id=d.id
    cross join lateral private.fattura_quota_stato(d.company_id,d.id,x.ordine_id) s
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
      select f.importo from private.fattura_note_per_commessa($1,d.id) f
      where f.ordine_id=q.ordine_id and public.documento_stornato_totale(d.id)>0
    ) n on true
  ), links as (
    select q.*,
      array_agg(round(q.credito_quota*100)) over(partition by q.fattura_id order by q.ordine_id nulls last rows between unbounded preceding and unbounded following) pesi,
      count(*) filter (where q.credito_quota > 0) over(partition by q.fattura_id) bucket_positivi,
      row_number() over(partition by q.fattura_id order by q.ordine_id nulls last)::integer posizione
    from quote_credito q
  ), importate_visibili as materialized (
    select i.* from importate i join commesse_viste v on v.id=i.order_id
    where private.fattura_riga_commerciale_visibile($1,(select to_jsonb(riga) from public.invoices riga where riga.id=i.id))
  ), importate_nette as materialized (
    select i.*,greatest(0,i.total-case when exists(select 1 from public.invoices nc where nc.credited_invoice_id=i.id)
        then private.fattura_nc_importate_importo($1,i.id) else 0 end) credito
      from importate_visibili i
      where case when exists(select 1 from private.fattura_collisioni_pendenti s where s.company_id=$1 and s.archivio_a='invoices' and s.id_a=i.id)
          or exists(select 1 from private.fattura_collisioni_pendenti s where s.company_id=$1 and s.archivio_b='invoices' and s.id_b=i.id)
        then fatture_verifica_accesso.collisione_riga($1,'invoices',i.id) else true end
  )
  select l.ordine_id,d.id,null::uuid,d.numero,l.debito,l.credito_quota,
    private.fattura_incasso_da_ledger($1,d.id,l.ordine_id,d.credito,least(d.credito,greatest(0,coalesce(d.importo_pagato,0))),l.bucket_positivi,
      round((private.fattura_riparto_monotono(l.pesi,round(least(d.credito,greatest(0,coalesce(d.importo_pagato,0)))*100)))[l.posizione]/100,2)),
    coalesce((select max(m.data_movimento) from public.movimenti_cassa_native m where m.documento_id=d.id and m.tipo='incasso'),d.pagato_at::date),d.data_scadenza
    from native_verificate d join links l on l.fattura_id=d.id join commesse k on k.id=l.ordine_id and k.commerciale
    where $2 is null or l.ordine_id=any($2)
  union all
  select i.order_id,null::uuid,i.id,i.invoice_number,i.credito,i.credito,
    case when i.status in ('paid','pagata') then i.credito
      else least(i.credito,greatest(0,coalesce(i.paid_amount,0))) end,i.payment_date,i.due_date
    from importate_nette i
  $lettura$ using p_company,p_ordini,p_documento;
end
$function$;

-- 1b. Rate e incassi: la parte dei piani di pagamento da sola, così chi ha già i crediti non li ricalcola.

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

revoke all on function private.rate_importi_del_piano(uuid) from public, anon, authenticated;
comment on function private.rate_importi_del_piano(uuid) is 'Gli importi delle rate dei piani di pagamento, senza le commesse a misura: è la parte di rate_importi che non ha bisogno dei crediti.';
revoke all on function private.rate_incassi_del_piano(uuid) from public, anon, authenticated;
comment on function private.rate_incassi_del_piano(uuid) is 'Gli incassi delle commesse, senza quelle a misura: è la parte di rate_incassi che non ha bisogno dei crediti.';

CREATE OR REPLACE FUNCTION public.rate_importi(p_company uuid)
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
  select p.* from private.rate_importi_del_piano(p_company) p
  union all
  select coalesce(d.documento_id,d.invoice_id),d.order_id,'balance'::text,
         case when d.documento_id is not null then d.da_pagare_originale else d.credito_lordo end,
         d.pagato_lordo>=d.credito_lordo,d.pagato_il,d.scadenza,d.documento_id,d.invoice_id
    from private.scadenzario_crediti_a_misura(p_company) d
    join public.orders oo on oo.id=d.order_id
   where oo.order_type='appaltatore_lavoro' and oo.valorizzazione='a_misura';
end $function$;

CREATE OR REPLACE FUNCTION public.rate_incassi(p_company uuid)
 RETURNS TABLE(order_id uuid, installment_id uuid, data date, importo numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select p.* from private.rate_incassi_del_piano(p_company) p
  union all
  select d.order_id,coalesce(d.documento_id,d.invoice_id),coalesce(d.pagato_il,d.scadenza),d.pagato_lordo
    from private.scadenzario_crediti_a_misura(p_company) d join public.orders o on o.id=d.order_id
   where o.order_type='appaltatore_lavoro' and o.valorizzazione='a_misura' and d.pagato_lordo>0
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

-- 2. Rate dei fornitori.

CREATE OR REPLACE FUNCTION public.scadenzario_rate_fornitori(p_company_id uuid)
 RETURNS TABLE(id uuid, numero integer, scadenza date, importo numeric, metodo text, stato text, pagata_il date, updated_at timestamp with time zone, residuo numeric, fattura_id uuid, numero_fattura text, fornitore text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
-- Rate, prima nota e quote di banca si mettono in fila e si raggruppano, senza
-- incrociarle: con le regole di accesso il database si aspetta una riga sola per
-- elenco e confronterebbe ogni rata con ogni pagamento (milioni di confronti).
with permesso as materialized (
  select public.ai_is_service_role()
    or public.user_can_read_accountant_company(p_company_id)
    or public.has_role(auth.uid(),'super_admin'::public.app_role)
    or (p_company_id=public.get_my_company_id() and (
      public.e_amministratore_di(p_company_id) or public.has_permission(auth.uid(),'can_view_prima_nota')
    )) as legge
), visibili as materialized (
  select r.*,c.supplier_id,c.is_paid
  from public.rate_fornitori r
  join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id
  where r.company_id=p_company_id and r.stato<>'stornata' and c.annullato_il is null
), banca as materialized (
  -- Chi non vede nessuna rata riceve un elenco vuoto, non il rifiuto delle quote.
  select q.* from public.fornitore_quote_per_scadenze(p_company_id) q where (select exists(select 1 from visibili))
), rate as materialized (
  select v.*,greatest(0,v.importo-coalesce(b.importo,0)) bisogno
  from visibili v left join banca b on b.rata_id=v.id and b.costo_id=v.company_cost_id
), quote_collegate as materialized (
  select distinct r.company_cost_id cost_id,b.transaction_id,b.prima_nota_id,b.matched_amount,b.id
  from public.bank_reconciliations b join rate r on r.company_id=b.company_id and
    (r.id=b.rata_fornitore_id or (b.rata_fornitore_id is null and r.fattura_ricevuta_id=b.fattura_ricevuta_id))
  where b.company_id=p_company_id and b.unmatched_at is null
    and b.payment_source->>'tipo' in ('quota_fornitore','rata_fornitore')
), movimenti as (
  -- Il movimento di banca di una nota è quello della quota che la cita, se c'è.
  select v.cost_id,v.direction,v.amount,v.scrittura,
    coalesce((min(v.quota_tx) over (partition by v.cost_id,v.nota_id))::uuid,v.nota_tx) tx
  from (
    select p.cost_id,p.id nota_id,p.bank_transaction_id nota_tx,null::text quota_tx,p.direction,p.amount,true scrittura
    from public.prima_nota_entries p
    where p.company_id=p_company_id and (select legge from permesso)
      and p.cost_id in (select r.company_cost_id from rate r)
    union all
    select q.cost_id,q.prima_nota_id,null,q.transaction_id::text,null,null,false
    from quote_collegate q where q.prima_nota_id is not null
  ) v
), per_movimento as (
  -- Su un movimento ripartito si sottrae la sovrapposizione una sola volta.
  select v.cost_id,greatest(0,sum(v.uscita)-coalesce(sum(v.quota),0))-sum(v.entrata) netto
  from (
    select m.cost_id,m.tx,case when m.direction='uscita' then m.amount else 0 end uscita,
      case when m.direction='uscita' then 0 else m.amount end entrata,null::numeric quota,true scrittura
    from movimenti m where m.scrittura
    union all
    select q.cost_id,q.transaction_id,null,null,q.matched_amount,false from quote_collegate q
  ) v
  group by v.cost_id,v.tx having bool_or(v.scrittura)
), fondi as (
  select v.cost_id,case when (select legge from permesso) and (count(distinct v.documento)<=1 or max(v.banca) is null)
    then greatest(0,coalesce(sum(v.versato),0)+coalesce(max(v.banca),0)
      +coalesce(sum(v.anticipo),0)-coalesce(sum(v.chiuso),0))
    end disponibile
  from (
    select r.company_cost_id cost_id,true rata,r.fattura_ricevuta_id documento,
      case when r.stato='pagata' then r.bisogno end chiuso,null::numeric versato,null::numeric banca,null::numeric anticipo
    from rate r
    union all
    select p.cost_id,false,null,null,p.netto,null,null from per_movimento p
    union all
    select b.costo_id,false,null,null,null,b.importo,null from banca b where b.rata_id is null
    union all
    select a.cost_id,false,null,null,null,null,a.amount
    from public.previsionale_compensazioni_anticipi(p_company_id,(now() at time zone 'Europe/Rome')::date) a
    where (select legge from permesso) and (select exists(select 1 from visibili))
  ) v
  group by v.cost_id having bool_or(v.rata)
), ordinate as (
  select v.*,max(v.fondo) over (partition by v.company_cost_id) disponibile,
    coalesce(sum(v.bisogno) filter(where v.stato<>'pagata') over (
      partition by v.company_cost_id order by v.scadenza nulls last,v.numero,v.id
      rows between unbounded preceding and 1 preceding),0) prima
  from (
    select r.id,r.company_id,r.company_cost_id,r.fattura_ricevuta_id,r.supplier_id,r.is_paid,r.numero,r.scadenza,
      r.importo,r.metodo,r.stato,r.pagata_il,r.updated_at,r.bisogno,null::numeric fondo
    from rate r
    union all
    select null,null,f.cost_id,null,null,null,null,null,null,null,null,null,null,null,f.disponibile from fondi f
  ) v
)
select r.id,r.numero,nullif(r.scadenza,date '9999-12-31'),r.importo,r.metodo,
  case when r.is_paid and r.stato not in ('da_bloccare','richiamata') then 'pagata' else r.stato end,
  r.pagata_il,r.updated_at,
  case when r.is_paid or r.stato='pagata' then 0
       when r.importo is null or r.disponibile is null then null
       else round(greatest(0,r.bisogno-greatest(0,r.disponibile-r.prima)),2) end,
  f.id,f.numero_fattura,
  -- L'anagrafica serve solo se la fattura non dice il nome.
  coalesce(nullif(f.cedente_ragione_sociale,''),(
    select s.name from public.suppliers s where s.id=r.supplier_id and s.company_id=p_company_id))
from ordinate r
left join public.fatture_ricevute f on f.id=r.fattura_ricevuta_id and f.company_id=r.company_id
where r.id is not null
order by r.company_cost_id,r.scadenza nulls last,r.numero,r.id
$function$;

-- 3. Saldi delle scadenze.

CREATE OR REPLACE FUNCTION private.scadenze_saldi_lettura_azienda(p_company uuid, p_stipendio boolean)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 select coalesce(public.utente_bloccato()is false
 and(public.has_role(auth.uid(),'super_admin'::public.app_role)
 or public.user_can_read_accountant_company(p_company)
 or(p_company=public.get_my_company_id()and not public.utente_e_cliente_esterno()
 and p_company=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_costs','can_view_financial_reports','can_view_tickets','can_manage_suppliers','can_edit_settings_suppliers']))
 and(not p_stipendio
 or p_company=any(public.aziende_con_uno_dei_permessi(array['can_view_billing','can_view_scadenzario','can_view_tesoreria','can_view_prima_nota','can_view_forecast','can_view_cruscotto','can_view_controllo_gestione','can_manage_payments','can_view_financial_reports']))
 or(p_company=any(public.aziende_con_permesso('can_view_costs'))
 and p_company=any(public.aziende_con_uno_dei_permessi(array['can_view_employees','can_view_persone'])))))),false)
$function$;

revoke all on function private.scadenze_saldi_lettura_azienda(uuid,boolean) from public, anon, authenticated;
comment on function private.scadenze_saldi_lettura_azienda(uuid,boolean) is 'Chi può leggere i saldi delle scadenze di un''azienda, con o senza gli stipendi: la parte della regola che non dipende dalla singola scadenza.';

CREATE OR REPLACE FUNCTION private.scadenza_saldo_native_read(r public.scadenze)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 select coalesce(private.scadenze_saldi_lettura_azienda(r.company_id,r.auto_source is not distinct from 'stipendio_cedolino')
 and public.commercial_ancestor_access(r.company_id,to_jsonb(r)),false)
$function$;

CREATE OR REPLACE FUNCTION private.scadenze_saldi_autorizzati(p_company uuid, p_ids uuid[])
 RETURNS TABLE(id uuid, amount numeric, paid_amount numeric, status text, paid_date date, piano_nc_da_verificare boolean, credit_note_applied boolean, fattura_netto_canonico numeric, fattura_incassato_canonico numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
declare returned integer;trusted_service boolean:=coalesce(current_setting('role',true),'')='service_role';
 lettura boolean;lettura_stipendi boolean;mancante boolean;
begin
 if p_company is null or(not trusted_service and(auth.uid()is null or coalesce(current_setting('role',true),'')<>'authenticated'
 or public.utente_bloccato()is not false)) then raise exception 'Accesso negato'using errcode='42501';end if;
 perform private.scadenze_saldi_policy_contract();
 if p_ids is null or cardinality(p_ids)>5000 or array_position(p_ids,null)is not null
 or cardinality(p_ids)<>(select count(distinct x)from unnest(p_ids)x)then raise exception 'Elenco scadenze non valido'using errcode='22023';end if;
 if cardinality(p_ids)=0 then return;end if;
 -- La stessa regola di scadenza_saldo_native_read: la parte che dipende solo da utente e
 -- azienda si calcola una volta, quella commerciale resta su ogni scadenza.
 if not trusted_service then
  lettura:=private.scadenze_saldi_lettura_azienda(p_company,false);
  lettura_stipendi:=private.scadenze_saldi_lettura_azienda(p_company,true);
 end if;
 -- Le letture grandi usano EXECUTE: piano sui valori veri senza imporlo ai controlli riga per riga.
 execute $verifica$select exists(select 1 from unnest($2)wanted(id)where not exists(select 1 from public.scadenze s where s.id=wanted.id and s.company_id=$1
 and($3 or(case when s.auto_source='stipendio_cedolino'then $5 else $4 end and public.commercial_ancestor_access(s.company_id,to_jsonb(s))))))$verifica$
 into mancante using p_company,p_ids,trusted_service,lettura,lettura_stipendi;
 if mancante then raise exception 'Scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id
 where s.id=any(p_ids)and s.company_id=p_company and(i.company_id<>s.company_id
 or(not trusted_service and public.commercial_ancestor_access(i.company_id,to_jsonb(i))is not true)))then raise exception 'Fonte della scadenza non disponibile'using errcode='42501';end if;
 if exists(select 1 from public.scadenze s join public.invoices i on i.id=s.invoice_id and i.company_id=s.company_id
 where s.id=any(p_ids)and s.company_id=p_company and i.external_provider is not null and exists(select 1 from public.documenti_fiscali n where n.id=i.id and n.company_id=i.company_id and n.deleted_at is null))then raise exception 'Identità del documento da verificare'using errcode='42501';end if;
 return query execute $saldi$
 select v.id,v.amount::numeric,v.paid_amount::numeric,v.status,v.paid_date,v.piano_nc_da_verificare,v.credit_note_applied,
 i.totale_da_pagare::numeric,i.importo_pagato::numeric
 from private.scadenze_saldi_core_scoped($1,$2) v
 left join public.documenti_fiscali_elenco_con_importate i on i.id=v.invoice_id and i.company_id=v.company_id and i.origine='importata'and i.deleted_at is null
 where v.company_id=$1 and v.id=any($2)
 and v.piano_nc_da_verificare is not null and v.credit_note_applied is not null
 $saldi$ using p_company,p_ids;
 get diagnostics returned=row_count;
 if returned<>cardinality(p_ids)then raise exception 'Saldo delle scadenze non verificabile'using errcode='55000';end if;
end
$function$;

-- 4. Netto di una fattura ricevuta.

CREATE OR REPLACE FUNCTION private.fatture_ricevute_netto_originario(p_company_id uuid, p_anno integer, p_fattura uuid)
 RETURNS TABLE(id uuid, dovuto numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
begin
 if p_fattura is not null then
  -- Una fattura sola: si legge per chiave, con la stessa formula del caso generale qui sotto.
  return query
  select n.id,round(n.netto,2) from (
    select t.id,case
      when not t.pagabile or t.costo_annullato is not null then null
      when t.split > 0 and t.lordo is not null then
        greatest(0, least(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0) -
          case when abs(t.lordo - (t.imponibile_totale + t.iva_totale - t.split)) <= 0.01 then 0 else t.split end))
      when coalesce(t.netto_a_pagare, t.lordo) is not null then
        greatest(0, coalesce(t.netto_a_pagare, t.lordo - coalesce(t.ritenuta_importo, 0)))
    end netto
    from (
      select f.id,f.netto_a_pagare,f.ritenuta_importo,f.imponibile_totale,f.iva_totale,
        (not public.e_nota_credito_ricevuta(f.tipo_documento)
          and not public.e_autofattura_ricevuta(f.tipo_documento)
          and f.stato not in ('rifiutata', 'scartata', 'annullata')) as pagabile,
        c.annullato_il as costo_annullato,coalesce(iva.split, 0) split,
        coalesce(f.totale_documento, f.imponibile_totale + f.iva_totale) lordo
      from public.fatture_ricevute f
      left join public.company_costs c on c.id = f.company_cost_id and c.company_id = p_company_id
      left join lateral (
        select sum((x->>'imposta')::numeric) split
        from jsonb_array_elements(case when jsonb_typeof(f.riepilogo_iva) = 'array' then f.riepilogo_iva else '[]'::jsonb end) x
        where x->>'esigibilita' = 'S' and x->>'imposta' ~ '^[0-9]+(\.[0-9]+)?$'
      ) iva on true
      where f.id = p_fattura and f.company_id = p_company_id
        and (p_anno is null or (f.data_fattura >= make_date(p_anno, 1, 1)
          and f.data_fattura < make_date(p_anno + 1, 1, 1)))
    ) t
  ) n;
  return;
 end if;
 return query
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
end
$function$;

-- 4b. Quote dei fornitori per chi le legge con i permessi di riga.

do $quote$
declare
  corpo text;
  costo_prima constant text := 'where c.id=wanted.id and c.company_id=p_company and private.costo_saldo_native_read(c)';
  costo_dopo constant text := $testo$where c.id=wanted.id and c.company_id=p_company
  -- Il permesso sull'azienda è già verificato qui sopra, con le stesse condizioni: per costo resta la regola commerciale.
  and public.commercial_ancestor_access(c.company_id,to_jsonb(c))$testo$;
  -- La quota di una rata porta il costo della rata, che è già nell'elenco appena verificato.
  rata_prima constant text := ' and exists(select 1 from public.company_costs c where c.id=r.company_cost_id and private.costo_saldo_native_read(c))';
begin
  select prosrc into corpo from pg_catalog.pg_proc where oid=to_regprocedure('private.fornitore_quote_autorizzate(uuid,uuid[])') and prosecdef;
  if strpos(corpo,'public.commercial_ancestor_access(c.company_id,to_jsonb(c))')>0 then return; end if;
  if corpo is null or (length(corpo)-length(replace(corpo,costo_prima,'')))<>length(costo_prima)
    or (length(corpo)-length(replace(corpo,rata_prima,'')))<>length(rata_prima) then
    raise exception 'Testo inatteso di private.fornitore_quote_autorizzate(uuid,uuid[]): un''altra migrazione l''ha cambiata, rivedere la correzione' using errcode='55000';
  end if;
  -- Si corregge il testo che c'è, senza riscriverlo: contiene il nome di una funzione numerata, diverso in ogni archivio.
  execute format('create or replace function private.fornitore_quote_autorizzate(p_company uuid,p_ids uuid[]) returns table(costo_id uuid,rata_id uuid,importo numeric,rettifica_totale numeric) language plpgsql stable security definer set search_path=pg_catalog,public as %L',
    replace(replace(corpo,costo_prima,costo_dopo),rata_prima,''));
end
$quote$;

-- 5. Fonte dello scadenzario, con la sua strada veloce per un periodo solo.

do $correzione$
declare
  fonti text; intervallo text; periodo text; vecchia text; nuova text; testo text; costi text;
  rate_prima constant text := 'left join public.order_installments i on i.id::text=r.id and i.order_id=o.id';
  rate_dopo constant text := 'left join rate_ordini i on i.id=r.id and i.order_id=o.id';
  posto_prima constant text := '), scadenze_azienda as materialized (';
  posto_dopo constant text := $testo$), rate_ordini as materialized (
      -- Solo le rate delle commesse da incassare: confrontando gli id come testo si leggeva
      -- tutta la tabella, di ogni azienda, con le regole di accesso riga per riga.
      select i.id::text id,i.order_id,i.label,i.invoice_id,i.documento_fiscale_id
      from public.order_installments i where i.order_id=any(array(select r.order_id from rate_commesse r))
    ), scadenze_azienda as materialized ($testo$;
  ordini_prima constant text := 'select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null';
  ordini_dopo constant text := 'select o.* from public.orders_visibili o where o.company_id=p_company_id and o.deleted_at is null and o.id=any(array(select r.order_id from rate_commesse r))';
  -- L'istruzione dei costi, da qui al suo punto e virgola.
  costi_da constant text := E'\n  return query\n  with permesso_fonti as materialized (';
  costi_a constant text := E'\n  where q.importo>0;';
begin
  select prosrc into strict fonti from pg_catalog.pg_proc where oid='public.scadenzario_fonti(uuid)'::regprocedure and not prosecdef;
  select prosrc into strict intervallo from pg_catalog.pg_proc where oid='private.scadenzario_intervallo(uuid,date,date)'::regprocedure and not prosecdef;
  select prosrc into strict periodo from pg_catalog.pg_proc where oid='public.scadenzario_periodo(uuid,date,date)'::regprocedure and not prosecdef;
  if strpos(fonti,'rate_ordini as materialized')>0 then return; end if;
  vecchia := md5(fonti);
  if (length(fonti)-length(replace(fonti,rate_prima,'')))<>length(rate_prima) or (length(fonti)-length(replace(fonti,posto_prima,'')))<>length(posto_prima)
    or (length(fonti)-length(replace(fonti,ordini_prima,'')))<>length(ordini_prima)
    or (length(intervallo)-length(replace(intervallo,rate_prima,'')))<>length(rate_prima) or (length(intervallo)-length(replace(intervallo,posto_prima,'')))<>length(posto_prima)
    or (length(fonti)-length(replace(fonti,costi_da,'')))<>length(costi_da) or strpos(fonti,costi_a)<strpos(fonti,costi_da)
    or (length(intervallo)-length(replace(intervallo,costi_da,'')))<>length(costi_da) or strpos(intervallo,costi_a)<strpos(intervallo,costi_da)
    or strpos(periodo,vecchia)=0 then
    raise exception 'Fonte dello scadenzario cambiata: rivedere la correzione';
  end if;
  fonti := replace(replace(replace(fonti,rate_prima,rate_dopo),posto_prima,posto_dopo),ordini_prima,ordini_dopo);
  intervallo := replace(replace(intervallo,rate_prima,rate_dopo),posto_prima,posto_dopo);
  for giro in 1..2 loop
    testo := case giro when 1 then fonti else intervallo end;
    costi := substr(testo,strpos(testo,costi_da)+length(E'\n  return query'));
    costi := left(costi,strpos(costi,costi_a)+length(costi_a)-2);
    testo := replace(testo,'return query'||costi||';',$testo$return query execute $costi$
  -- Il piano si prepara sull'azienda vera. Quello generico, che Postgres può scegliere dalla sesta chiamata sulla stessa
  -- connessione, si aspetta i costi di un'azienda media e può confrontare ogni costo con ogni quota.$testo$
      ||replace(replace(replace(costi,'p_company_id','$1'),'p_dal','$2'),'p_al','$3')
      ||'$costi$ using p_company_id'||case giro when 1 then '' else ',p_dal,p_al' end||';');
    if giro=1 then fonti := testo; else intervallo := testo; end if;
  end loop;
  nuova := md5(fonti);
  execute format('create or replace function public.scadenzario_fonti(p_company_id uuid) returns setof public.scadenze language plpgsql stable security invoker set search_path=public,pg_temp as %L',fonti);
  execute format('create or replace function private.scadenzario_intervallo(p_company_id uuid,p_dal date,p_al date) returns setof public.scadenze language plpgsql stable security invoker set search_path=public,pg_temp as %L',intervallo);
  -- scadenzario_periodo usa la strada veloce solo se riconosce l'impronta della fonte.
  execute format('create or replace function public.scadenzario_periodo(p_company_id uuid,p_dal date,p_al date) returns setof public.scadenze language plpgsql stable security invoker set search_path='''' as %L',replace(periodo,vecchia,nuova));
end
$correzione$;
