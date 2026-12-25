-- Pagamenti segnati e saldi delle fatture ricevute: si calcolano per insieme.
--
-- Misurato il 24/12/2026 in produzione, sull'azienda con più fatture ricevute: 2,3 s ciascuna per
-- pagamenti_segnati_da_sistemare, _dettagli e _movimenti_candidati (le ultime due rifanno la prima),
-- 1,7 s per fatture_ricevute_saldi. Il tempo va in private.rate_copertura_visibile, che si chiamava
-- una volta per ogni costo (o rata) e ogni volta rileggeva banca, prima nota e anticipi.
-- private.rate_copertura_insieme fa gli stessi conti per tutti i costi richiesti in una lettura.
--
-- Nessun dato cambia: stesse formule, stesse firme, stessi controlli di accesso.
-- private.rate_copertura_visibile resta: la usano gli altri lettori e le copie ristrette.
set local lock_timeout='3s';
set local statement_timeout='60s';

-- La definizione che si sostituisce resta qui: supabase/rollback/20300130100000_fornitori_pagati_e_saldi_per_insieme.sql rimette esattamente quella.
create table if not exists private.definizioni_sostituite(
  versione text not null, oggetto text not null, definizione text not null, conservata_il timestamptz not null default now(),
  primary key(versione,oggetto));
alter table private.definizioni_sostituite enable row level security;
revoke all on private.definizioni_sostituite from public,anon,authenticated;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100000',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.pronamespace='private'::regnamespace and p.prosecdef and p.proname ~ '^commercial_raw_rpc_[0-9]+$'
     and ((strpos(p.prosrc,'coperture_elenco_1512')>0 and strpos(p.prosrc,'coperture_insieme_2412')=0)
       or (strpos(p.prosrc,'letture_1512_ricevute')>0 and strpos(p.prosrc,'rate_copertura_insieme')=0))
  on conflict do nothing;
insert into private.definizioni_sostituite(versione,oggetto,definizione)
  select '20300130100000',p.oid::regprocedure::text,pg_get_functiondef(p.oid) from pg_proc p
   where p.oid='private.ricevute_saldi_autorizzati(uuid,integer,uuid[])'::regprocedure and strpos(p.prosrc,'rate_copertura_insieme')=0
  on conflict do nothing;
do $conserva$
begin
  if to_regclass('private.commercial_rpc_versions') is null then return; end if;
  insert into private.definizioni_sostituite(versione,oggetto,definizione)
    select '20300130100000','registro '||r.signature,format('update private.commercial_rpc_versions set original_definition=%L where signature=%L',r.original_definition,r.signature)
      from private.commercial_rpc_versions r
     where r.signature in ('pagamenti_segnati_da_sistemare(uuid)','fatture_ricevute_saldi(uuid,integer)')
       and strpos(r.original_definition,'coperture_insieme_2412')=0 and strpos(r.original_definition,'rate_copertura_insieme')=0
    on conflict do nothing;
end $conserva$;

do $guardia$
begin
  -- Le due versioni conosciute (repository e produzione) danno lo stesso conto.
  if not exists (select from pg_proc where oid='private.rate_copertura_visibile(uuid)'::regprocedure
      and md5(prosrc) in ('7ae39da5364ec2d4cab6609574ac8da8','4ff16113f06402ea8d4c31df733018db')) then
    raise exception 'private.rate_copertura_visibile è cambiata: riallineare rate_copertura_insieme prima di applicare';
  end if;
  if not exists (select from pg_proc where oid='private.ricevuta_pagamento_tracciato(public.fatture_ricevute)'::regprocedure
      and md5(prosrc)='6baee2b922aef53cc57c0832b2a8cb91') then
    raise exception 'private.ricevuta_pagamento_tracciato è cambiata: riallineare le prove in pagamenti_segnati_da_sistemare';
  end if;
  if not exists (select from pg_proc where oid='private.fornitore_residuo_rata(public.rate_fornitori)'::regprocedure
      and md5(prosrc)='6c37423733d7e0a2609f17f8c766175f') then
    raise exception 'private.fornitore_residuo_rata è cambiata: verificare i saldi';
  end if;
end $guardia$;

create or replace function private.rate_copertura_insieme(p_company uuid, p_costi uuid[])
returns table(costo_id uuid, rata_id uuid, importo numeric, coperto numeric, scoperto numeric, data_prova date)
language plpgsql stable set search_path to ''
as $function$
begin
  if p_company is null or coalesce(cardinality(p_costi),0)=0 then return; end if;
  -- EXECUTE: il piano si fa sui costi veri a ogni chiamata, senza il salto al piano generico della sesta.
  return query execute $q$
with costi as materialized (
  select c.id costo from public.company_costs c where c.id=any($2) and c.company_id=$1
), rate as materialized (
  select r.* from public.rate_fornitori r join costi c on c.costo=r.company_cost_id
  where r.company_id=$1 and r.stato<>'stornata' and r.importo is not null
), banca as materialized (
  select b.*,t.booking_date,b.payment_source->>'tipo' tipo
  from (
    select r.company_cost_id costo,b.* from rate r
    join public.bank_reconciliations b on b.company_id=r.company_id and b.rata_fornitore_id=r.id
    where b.unmatched_at is null
    union all
    select d.company_cost_id,b.* from (select distinct company_cost_id,company_id,fattura_ricevuta_id from rate
                     where fattura_ricevuta_id is not null) d
    join public.bank_reconciliations b on b.company_id=d.company_id and b.fattura_ricevuta_id=d.fattura_ricevuta_id
    where b.unmatched_at is null and b.rata_fornitore_id is null
  ) b
  join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
), dirette as materialized (
  select costo,rata_fornitore_id,sum(matched_amount) versato,max(booking_date) data
  from banca where tipo in ('quota_fornitore','rata_fornitore') and rata_fornitore_id is not null group by 1,2
), documenti as materialized (
  select costo,fattura_ricevuta_id,
    coalesce(sum(matched_amount) filter(where tipo='quota_fornitore'),0) quota,
    coalesce(sum(matched_amount) filter(where tipo in ('prova','ricevuta')),0) conferma,
    max(booking_date) data
  from banca where rata_fornitore_id is null and tipo in ('prova','ricevuta','quota_fornitore') group by 1,2
), conferme as materialized (
  select costo,sum(conferma) conferma from documenti group by 1
), quote_collegate as materialized (
  select costo,transaction_id,prima_nota_id,matched_amount
  from banca where tipo in ('quota_fornitore','rata_fornitore')
), per_transazione as materialized (
  select costo,transaction_id,sum(matched_amount) banca from quote_collegate group by 1,2
), per_nota as materialized (
  select costo,prima_nota_id,min(transaction_id::text)::uuid transaction_id
  from quote_collegate where prima_nota_id is not null group by 1,2
), con_rate as materialized (
  select distinct company_cost_id costo from rate
), movimenti as materialized (
  select p.cost_id costo,coalesce(l.transaction_id,p.bank_transaction_id) tx,p.direction,p.amount,p.entry_date
  from con_rate c join public.prima_nota_entries p on p.cost_id=c.costo and p.company_id=$1
  left join per_nota l on l.costo=p.cost_id and l.prima_nota_id=p.id
), per_movimento as (
  -- Su un movimento ripartito si sottrae la sovrapposizione una sola volta.
  select m.costo,max(m.entry_date) data,
    greatest(0,sum(case when m.direction='uscita' then m.amount else 0 end)-coalesce(q.banca,0))
    -sum(case when m.direction='uscita' then 0 else m.amount end) netto
  from movimenti m left join per_transazione q on q.costo=m.costo and q.transaction_id=m.tx
  group by m.costo,m.tx,q.banca
), note_cassa as materialized (
  select costo,sum(netto) versato,max(data) data from per_movimento group by 1
), note_anticipi as materialized (
  -- Stessa fonte e stesso controllo di public.anticipi_compensazioni_costo, letti una volta per azienda.
  select a.cost_id costo,sum(a.amount) versato,max(a.entry_date) data
  from public.previsionale_compensazioni_anticipi($1,(now() at time zone 'Europe/Rome')::date) a
  where a.cost_id=any($2) group by 1
), base as (
  select r.*,coalesce(d.versato,0) diretta,greatest(0,r.importo-coalesce(d.versato,0)) bisogno,
    d.data data_diretta,f.data data_documento,coalesce(f.quota,0)+coalesce(f.conferma,0) fondo,
    coalesce(p.versato,0)+coalesce(a.versato,0) nota_versato,greatest(p.data,a.data) data_nota,
    coalesce(k.conferma,0) conferma
  from rate r left join dirette d on d.rata_fornitore_id=r.id and d.costo=r.company_cost_id
  left join documenti f on f.costo=r.company_cost_id and f.fattura_ricevuta_id=r.fattura_ricevuta_id
  left join note_cassa p on p.costo=r.company_cost_id
  left join note_anticipi a on a.costo=r.company_cost_id
  left join conferme k on k.costo=r.company_cost_id
), per_documento as (
  select b.*,least(bisogno,greatest(0,fondo-coalesce(sum(bisogno) over (
    partition by company_cost_id,fattura_ricevuta_id order by scadenza nulls last,numero,id
    rows between unbounded preceding and 1 preceding),0))) da_documento from base b
), per_costo as (
  -- Una prova conferma un pagamento, una quota fornitore è invece un pagamento autonomo.
  select d.*,least(bisogno-da_documento,greatest(0,nota_versato-conferma
    -coalesce(sum(bisogno-da_documento) over (partition by company_cost_id order by scadenza nulls last,numero,id
      rows between unbounded preceding and 1 preceding),0))) da_nota
  from per_documento d
)
select x.company_cost_id,x.id,x.importo,round(least(x.importo,diretta+da_documento+da_nota),2),
  round(greatest(0,bisogno-da_documento-da_nota),2),
  greatest(data_diretta,case when da_documento>0 then data_documento end,case when da_nota>0 then data_nota end)
from per_costo x
$q$ using p_company,p_costi;
end $function$;
revoke all on function private.rate_copertura_insieme(uuid,uuid[]) from public,anon,authenticated;
grant execute on function private.rate_copertura_insieme(uuid,uuid[]) to service_role;

-- I nomi interni commercial_raw_rpc_<n> dipendono dalla singola installazione: si riconoscono dal contenuto.
do $segnati$
declare v_fn regprocedure; v_ddl text;
begin
  select p.oid::regprocedure,pg_get_functiondef(p.oid) into strict v_fn,v_ddl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.prokind='f' and p.prosecdef
     and p.proname ~ '^commercial_raw_rpc_[0-9]+$' and strpos(p.prosrc,'coperture_elenco_1512')>0;
  if strpos(v_ddl,'coperture_insieme_2412')=0 then
    if strpos(v_ddl,'cross join lateral private.rate_copertura_visibile(c.company_cost_id) k')=0
       or strpos(v_ddl,'and not private.ricevuta_pagamento_tracciato(f)')=0 then
      raise exception 'Lettore dei pagamenti segnati non riconosciuto';
    end if;
    execute left(v_ddl,strpos(v_ddl,'AS $function$')+12)||$corpo$
  -- coperture_elenco_1512, coperture_insieme_2412
  with scoperte as materialized (
    -- Tutti i costi con una rata pagata in un colpo solo, non uno per volta.
    select k.costo_id company_cost_id, k.rata_id, k.scoperto
    from private.rate_copertura_insieme(p_company, array(
      select distinct r.company_cost_id
      from public.rate_fornitori r
      join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id
      where r.company_id=p_company and r.stato='pagata' and c.annullato_il is null
        and public.puo_gestire_scadenze(p_company))) k
    where k.scoperto>0.005
  ), costi_tracciati as materialized (
    -- Le stesse prove di private.ricevuta_pagamento_tracciato, lette una volta per azienda.
    select p.cost_id costo from public.prima_nota_entries p
     where p.company_id=p_company and p.cost_id is not null
    union
    select r.company_cost_id from public.rate_fornitori r
     where r.company_id=p_company and r.stato='pagata'
    union
    select s.cost_id from public.scadenze s
     where s.company_id=p_company and s.cost_id is not null
       and s.direction='uscita' and s.status<>'annullata'
       and (coalesce(s.paid_amount,0)>0 or s.status='pagata')
    union
    select s.cost_id from public.prima_nota_entries p
      join public.scadenze s on s.id=p.scadenza_id
     where p.company_id=p_company and p.cost_id is null and s.cost_id is not null
    union
    select a.costo_id from private.anticipi_compensazioni_al(p_company,(now() at time zone 'Europe/Rome')::date) a
  ), quote_tracciate as materialized (
    select b.fattura_ricevuta_id fattura from public.bank_reconciliations b
     where b.company_id=p_company and b.unmatched_at is null and b.rata_fornitore_id is null
       and b.payment_source->>'tipo'='quota_fornitore' and b.fattura_ricevuta_id is not null
     group by 1 having sum(b.matched_amount)>0
  )
  select c.id, f.id, f.numero_fattura,
         coalesce(s.name, f.cedente_ragione_sociale),
         r.scadenza, r.importo,
         round(k.scoperto, 2),
         coalesce(f.pagamento_segnato_at, r.stato_cambiato_il),
         coalesce(f.pagamento_segnato_da, r.stato_cambiato_da) is not null,
         r.id, r.numero, coalesce(c.is_paid, false)
    from public.rate_fornitori r
    join scoperte k on k.company_cost_id=r.company_cost_id and k.rata_id=r.id
    join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id
     and c.annullato_il is null
    left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = r.company_id
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = r.company_id
   where r.company_id = p_company
     and r.stato = 'pagata'

     and public.puo_gestire_scadenze(p_company)

  union all

  -- La data sulla fattura e nient'altro: nessuna rata pagata, nessuna scrittura, nessuna
  -- quota di banca. Solo le fatture con un costo: quelle senza si tolgono gia dalla
  -- pastiglia verde dell'elenco.
  select c.id, f.id, f.numero_fattura,
         coalesce(s.name, f.cedente_ragione_sociale),
         coalesce((select min(r.scadenza) from public.rate_fornitori r
                    where r.company_cost_id = c.id and r.company_id = f.company_id), f.pagata_il),
         coalesce(f.netto_a_pagare, f.totale_documento),
         round(coalesce(f.netto_a_pagare, f.totale_documento), 2),
         f.pagamento_segnato_at, f.pagamento_segnato_da is not null,
         null::uuid, null::integer, coalesce(c.is_paid, false)
    from public.fatture_ricevute f
    join public.company_costs c on c.id = f.company_cost_id and c.company_id = f.company_id
     and c.annullato_il is null
    left join public.suppliers s on s.id = coalesce(c.supplier_id, f.fornitore_id) and s.company_id = f.company_id
   where f.company_id = p_company
     and f.pagata_il is not null
     and coalesce(f.netto_a_pagare, f.totale_documento, 0) > 0.005
     and f.stato not in ('annullata', 'scartata', 'rifiutata')
     and not public.e_nota_credito_ricevuta(f.tipo_documento)
     and not public.e_autofattura_ricevuta(f.tipo_documento)
     and public.puo_gestire_scadenze(p_company)
     and not exists (select 1 from costi_tracciati t where t.costo=f.company_cost_id)
     and not exists (select 1 from quote_tracciate q where q.fattura=f.id)
     and not exists (select 1 from private.saldi_rapidi_fatture_ricevute s
                      where s.fattura_id=f.id and s.annullato_at is null)

   order by 5 nulls last, 3, 11;
$corpo$||'$function$';
  end if;
end $segnati$;

do $saldi$
declare v_fn regprocedure; v_ddl text; v_prima text; v_dopo text;
begin
  select p.oid::regprocedure,pg_get_functiondef(p.oid) into strict v_fn,v_ddl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='private' and p.prokind='f' and p.prosecdef
     and p.proname ~ '^commercial_raw_rpc_[0-9]+$' and strpos(p.prosrc,'letture_1512_ricevute')>0;
  if strpos(v_ddl,'rate_copertura_insieme')=0 then
    v_prima:='left join semplici z on z.id=r.id cross join lateral (select coalesce(z.residuo,private.fornitore_residuo_rata(r)) residuo offset 0) v';
    v_dopo:='left join semplici z on z.id=r.id left join complesse k on k.rata_id=r.id cross join lateral (select coalesce(z.residuo,k.scoperto) residuo) v';
    if (length(v_ddl)-length(replace(v_ddl,v_prima,'')))<>length(v_prima) then raise exception 'Saldi ricevute: residuo delle rate non riconosciuto';end if;
    v_ddl:=replace(v_ddl,v_prima,v_dopo);
    v_prima:='), scoperte as materialized (';
    v_dopo:='), complesse as materialized (
        -- Banca, anticipi e casi particolari: tutti i costi insieme.
        select k.rata_id,k.scoperto from private.rate_copertura_insieme(p_company_id,array(
          select i.costo from interessati i where exists(select from speciali x where x.costo=i.costo))) k
      ), scoperte as materialized (';
    if (length(v_ddl)-length(replace(v_ddl,v_prima,'')))<>length(v_prima) then raise exception 'Saldi ricevute: elenco delle scoperte non riconosciuto';end if;
    execute replace(v_ddl,v_prima,v_dopo);
  end if;
end $saldi$;

-- Il testo da cui il controllo commerciale ricostruirebbe le due funzioni prende il corpo appena corretto.
do $registro$
declare v record;
begin
  if to_regclass('private.commercial_rpc_versions') is null then return; end if;
  for v in select s.firma,s.segno,p.prosrc from (values('pagamenti_segnati_da_sistemare(uuid)','coperture_insieme_2412'),('fatture_ricevute_saldi(uuid,integer)','letture_1512_ricevute')) s(firma,segno)
      join pg_proc p on p.pronamespace='private'::regnamespace and p.prosecdef and p.proname ~ '^commercial_raw_rpc_[0-9]+$' and strpos(p.prosrc,s.segno)>0 loop
    update private.commercial_rpc_versions r
       set original_definition=left(r.original_definition,strpos(r.original_definition,'AS $function$')+12)||v.prosrc||E'$function$\n'
     where r.signature=v.firma and strpos(r.original_definition,'AS $function$')>0 and strpos(r.original_definition,v.prosrc)=0;
    -- Il segno deve indicare una funzione sola: con il testo di un'altra, il registro la rimetterebbe al posto sbagliato.
    if (select count(*) from pg_proc p where p.pronamespace='private'::regnamespace and p.prosecdef and p.proname ~ '^commercial_raw_rpc_[0-9]+$' and strpos(p.prosrc,v.segno)>0)<>1 then
      raise exception 'Registro delle funzioni commerciali: % non riconosciuta',v.firma;
    end if;
  end loop;
end $registro$;

-- Chi legge per azienda «ristretta» e lo studio esterno passano di qui: stesso calcolo per insieme.
do $autorizzati$
declare v_ddl text; v_prima text; v_dopo text;
begin
  v_ddl:=pg_get_functiondef('private.ricevute_saldi_autorizzati(uuid,integer,uuid[])'::regprocedure);
  if strpos(v_ddl,'rate_copertura_insieme')=0 then
    v_prima:='cross join lateral(select private.fornitore_residuo_rata(r)residuo offset 0)x';
    v_dopo:='join private.rate_copertura_insieme(p_company,array(select distinct q.company_cost_id from public.rate_fornitori q join saldi z on z.id=q.fattura_ricevuta_id where q.company_id=p_company and q.stato=''pagata''))k on k.rata_id=r.id
 cross join lateral(select k.scoperto residuo)x';
    if (length(v_ddl)-length(replace(v_ddl,v_prima,'')))<>length(v_prima) then raise exception 'Saldi autorizzati: residuo delle rate non riconosciuto';end if;
    execute replace(v_ddl,v_prima,v_dopo);
  end if;
end $autorizzati$;
