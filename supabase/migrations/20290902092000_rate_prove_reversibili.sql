-- Nessun saldo preesistente viene riclassificato. Memorizziamo solo la provenienza
-- delle nuove chiusure automatiche per poterle invertire senza toccare quelle manuali.
alter table public.rate_fornitori add column if not exists stato_prima_prove text
  check (stato_prima_prove in ('avvisata','da_pagare'));
alter table public.fatture_ricevute add column if not exists saldo_da_rate_il date;

-- Le distinte e le riconciliazioni invoker leggono soltanto le righe consentite.
-- I trigger interni continuano a usare la funzione riservata al proprietario.
create or replace function private.rate_copertura_visibile(p_cost uuid)
returns table(rata_id uuid, importo numeric, coperto numeric, scoperto numeric, data_prova date)
language sql stable security invoker set search_path='' as $function$
with rate as materialized (
  select r.* from public.rate_fornitori r
  join public.company_costs c on c.id=r.company_cost_id and c.company_id=r.company_id
  where c.id=p_cost and r.stato<>'stornata' and r.importo is not null
), banca as materialized (
  select b.*,t.booking_date,b.payment_source->>'tipo' tipo
  from public.bank_reconciliations b
  join public.bank_transactions t on t.id=b.transaction_id and t.company_id=b.company_id
  where b.unmatched_at is null and exists (
    select 1 from rate r where r.company_id=b.company_id
      and (r.id=b.rata_fornitore_id or (b.rata_fornitore_id is null and r.fattura_ricevuta_id=b.fattura_ricevuta_id))
  )
), dirette as (
  select rata_fornitore_id,sum(matched_amount) versato,max(booking_date) data
  from banca where tipo in ('quota_fornitore','rata_fornitore') group by 1
), documenti as (
  select fattura_ricevuta_id,
    coalesce(sum(matched_amount) filter(where tipo='quota_fornitore'),0) quota,
    coalesce(sum(matched_amount) filter(where tipo in ('prova','ricevuta')),0) conferma,
    max(booking_date) data
  from banca where rata_fornitore_id is null and tipo in ('prova','ricevuta','quota_fornitore') group by 1
), quote_collegate as materialized (
  select p_cost cost_id,transaction_id,prima_nota_id,matched_amount
  from banca where tipo in ('quota_fornitore','rata_fornitore')
), per_transazione as (
  select cost_id,transaction_id,sum(matched_amount) banca
  from quote_collegate group by 1,2
), per_nota as (
  select cost_id,prima_nota_id,min(transaction_id::text)::uuid transaction_id
  from quote_collegate where prima_nota_id is not null group by 1,2
), movimenti as (
  select p.cost_id,coalesce(l.transaction_id,p.bank_transaction_id) tx,p.direction,p.amount,p.entry_date
  from public.prima_nota_entries p left join per_nota l on l.cost_id=p.cost_id and l.prima_nota_id=p.id
  where p.cost_id=p_cost and exists(select 1 from rate r where r.company_id=p.company_id)
), per_movimento as (
  -- Su un movimento ripartito si sottrae la sovrapposizione una sola volta.
  select m.cost_id,max(m.entry_date) data,
    greatest(0,sum(case when m.direction='uscita' then m.amount else 0 end)-coalesce(q.banca,0))
    -sum(case when m.direction='uscita' then 0 else m.amount end) netto
  from movimenti m left join per_transazione q on q.cost_id=m.cost_id and q.transaction_id=m.tx
  group by m.cost_id,m.tx,q.banca
), note as (
  -- Aggregazioni separate per evitare un prodotto tra movimenti e anticipi.
  -- La sola somma degli anticipi perdeva la data della compensazione finale.
  select coalesce(p.versato,0)+coalesce(a.versato,0) versato,
         greatest(p.data,a.data) data
  from public.company_costs c
  cross join lateral (
    select sum(m.netto) versato,max(m.data) data
    from per_movimento m where m.cost_id=c.id
  ) p
  cross join lateral (
    select sum(x.importo) versato,max(x.data) data
    from public.anticipi_compensazioni_costo(c.company_id,c.id,current_date) x
  ) a
  where c.id=p_cost
), base as (
  select r.*,coalesce(d.versato,0) diretta,greatest(0,r.importo-coalesce(d.versato,0)) bisogno,
    d.data data_diretta,f.data data_documento,coalesce(f.quota,0)+coalesce(f.conferma,0) fondo
  from rate r left join dirette d on d.rata_fornitore_id=r.id
  left join documenti f on f.fattura_ricevuta_id=r.fattura_ricevuta_id
), per_documento as (
  select b.*,least(bisogno,greatest(0,fondo-coalesce(sum(bisogno) over (
    partition by fattura_ricevuta_id order by scadenza nulls last,numero,id
    rows between unbounded preceding and 1 preceding),0))) da_documento from base b
), per_costo as (
  -- Una prova conferma un pagamento, una quota fornitore è invece un pagamento autonomo.
  select d.*,n.data data_nota,least(bisogno-da_documento,greatest(0,n.versato
    -coalesce((select sum(conferma) from documenti),0)
    -coalesce(sum(bisogno-da_documento) over (order by scadenza nulls last,numero,id
      rows between unbounded preceding and 1 preceding),0))) da_nota
  from per_documento d cross join note n
)
select x.id,x.importo,round(least(x.importo,diretta+da_documento+da_nota),2),
  round(greatest(0,bisogno-da_documento-da_nota),2),
  greatest(data_diretta,case when da_documento>0 then data_documento end,case when da_nota>0 then data_nota end)
from per_costo x
$function$;
revoke all on function private.rate_copertura_visibile(uuid) from public,anon;
grant execute on function private.rate_copertura_visibile(uuid) to authenticated;

create or replace function private.rate_costo_copertura(p_cost uuid)
returns table(rata_id uuid, importo numeric, coperto numeric, scoperto numeric, data_prova date)
language sql stable security definer set search_path='' as $function$
  select * from private.rate_copertura_visibile(p_cost)
$function$;
revoke all on function private.rate_costo_copertura(uuid) from public,anon,authenticated;

create or replace function private.fornitore_residuo_rata(p_rata public.rate_fornitori)
returns numeric language sql stable set search_path='' as $function$
  select k.scoperto from public.rate_fornitori r
  cross join lateral private.rate_copertura_visibile(r.company_cost_id) k
  where r.id=p_rata.id and r.company_id=p_rata.company_id
    and r.company_cost_id=p_rata.company_cost_id and k.rata_id=r.id
$function$;
revoke all on function private.fornitore_residuo_rata(public.rate_fornitori) from public,anon;
grant execute on function private.fornitore_residuo_rata(public.rate_fornitori) to authenticated;

create or replace function private.rate_costo_chiudi_coperte(p_cost uuid)
returns integer language plpgsql security definer set search_path='' as $function$
declare n integer;
begin
  if p_cost is null then return 0; end if;
  perform 1 from public.company_costs where id=p_cost for update;
  update public.rate_fornitori r set stato=r.stato_prima_prove,stato_prima_prove=null,pagata_il=null
  from private.rate_costo_copertura(p_cost) k
  where r.id=k.rata_id and r.stato='pagata' and r.stato_prima_prove is not null and k.scoperto>0;
  update public.rate_fornitori r set stato_prima_prove=r.stato,stato='pagata',
    pagata_il=coalesce(k.data_prova,(now() at time zone 'Europe/Rome')::date)
  from private.rate_costo_copertura(p_cost) k
  where r.id=k.rata_id and r.stato in ('da_pagare', 'avvisata') and k.scoperto=0;
  get diagnostics n=row_count;
  update public.fatture_ricevute f set pagata_il=null,saldo_da_rate_il=null
  where f.company_cost_id=p_cost and f.pagata_il=f.saldo_da_rate_il and f.pagamento_segnato_at is null
    and not exists(select 1 from public.rate_fornitori r where r.fattura_ricevuta_id=f.id
      and r.company_id=f.company_id and r.stato<>'stornata' group by r.fattura_ricevuta_id having bool_and(r.stato='pagata'));
  if n>0 then
    update public.fatture_ricevute f set pagata_il=x.ultima,saldo_da_rate_il=x.ultima
      from (select r.company_id,r.fattura_ricevuta_id,max(r.pagata_il) ultima
        from public.rate_fornitori r where r.company_cost_id=p_cost and r.stato<>'stornata'
        group by 1,2 having bool_and(r.stato='pagata') and bool_or(r.stato_prima_prove is not null)) x
     where f.id=x.fattura_ricevuta_id and f.company_id=x.company_id and f.pagata_il is null;
  end if;
  return n;
end
$function$;
revoke all on function private.rate_costo_chiudi_coperte(uuid) from public,anon,authenticated;

create or replace function private.rate_ricalcola_da_prova()
returns trigger language plpgsql security definer set search_path='' as $function$
declare
  a jsonb := case when tg_op<>'INSERT' then to_jsonb(old) end;
  b jsonb := case when tg_op<>'DELETE' then to_jsonb(new) end;
  costo uuid;
begin
  for costo in
    with eventi as (select a e union all select b), costi as (
      select c.id from eventi join public.company_costs c on c.id=(e->>'company_cost_id')::uuid and c.company_id=(e->>'company_id')::uuid where tg_table_name='rate_fornitori'
      union select c.id from eventi join public.company_costs c on c.id=(e->>'cost_id')::uuid and c.company_id=(e->>'company_id')::uuid where tg_table_name='prima_nota_entries'
      union select r.company_cost_id from eventi join public.rate_fornitori r
        on r.company_id=(e->>'company_id')::uuid and
        (r.id=(e->>'rata_fornitore_id')::uuid or r.fattura_ricevuta_id=(e->>'fattura_ricevuta_id')::uuid)
        where tg_table_name='bank_reconciliations')
    select id from costi where id is not null order by id
  loop
    perform private.rate_costo_chiudi_coperte(costo);
  end loop;
  return null;
end
$function$;
revoke all on function private.rate_ricalcola_da_prova() from public,anon,authenticated;

drop trigger if exists zz_rate_ricalcola_da_prova on public.rate_fornitori;
create constraint trigger zz_rate_ricalcola_da_prova
after insert or delete or update of importo,scadenza,numero,company_cost_id,fattura_ricevuta_id on public.rate_fornitori
deferrable initially deferred for each row execute function private.rate_ricalcola_da_prova();
drop trigger if exists zz_rate_ricalcola_da_prova on public.bank_reconciliations;
create constraint trigger zz_rate_ricalcola_da_prova
after insert or delete or update of matched_amount,transaction_id,unmatched_at,rata_fornitore_id,fattura_ricevuta_id,payment_source,prima_nota_id on public.bank_reconciliations
deferrable initially deferred for each row execute function private.rate_ricalcola_da_prova();
drop trigger if exists zz_rate_ricalcola_da_prova on public.prima_nota_entries;
create constraint trigger zz_rate_ricalcola_da_prova
after insert or delete or update of cost_id,bank_transaction_id,amount,direction,entry_date on public.prima_nota_entries
deferrable initially deferred for each row execute function private.rate_ricalcola_da_prova();

-- Mantiene il contratto del trigger di riapertura, con precisione in centesimi.
CREATE OR REPLACE FUNCTION public.costo_allinea_rate_fornitori()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_aperte integer; v_ultima date;
begin
  if current_setting('rate_fornitori.da_rata', true) = 'on' then
    return null;
  end if;
  if new.is_paid is not distinct from old.is_paid then
    return null;
  end if;

  if coalesce(new.is_paid, false) then
    update public.rate_fornitori
       set stato = 'pagata', pagata_il = coalesce(new.paid_date, pagata_il)
     where company_cost_id = new.id and stato not in ('pagata', 'stornata');
    if coalesce(new.amount, 0) > 0 then
      update public.fatture_ricevute
         set pagata_il = coalesce(new.paid_date, (now() at time zone 'Europe/Rome')::date),
             pagamento_segnato_da = coalesce(pagamento_segnato_da, auth.uid()),
             pagamento_segnato_at = coalesce(pagamento_segnato_at, now())
       where company_cost_id = new.id and company_id = new.company_id and pagata_il is null;
    end if;
  else
    -- 11/12/2026: si riapre solo ciò che nessuna prova copre.
    update public.rate_fornitori r
       set stato = 'da_pagare', pagata_il = null
     where r.company_cost_id = new.id and r.stato = 'pagata'
       and not exists (select 1 from private.rate_costo_copertura(new.id) k
                        where k.rata_id = r.id and k.scoperto = 0);
    select count(*) filter (where stato not in ('pagata', 'stornata')), max(pagata_il)
      into v_aperte, v_ultima
      from public.rate_fornitori where company_cost_id = new.id;
    if coalesce(v_aperte, 0) = 0 and exists (select 1 from public.rate_fornitori where company_cost_id = new.id) then
      -- Tutte coperte: il costo resta pagato, come dicono le prove.
      perform set_config('rate_fornitori.da_rata', 'on', true);
      update public.company_costs set is_paid = true, paid_date = v_ultima where id = new.id;
      perform set_config('rate_fornitori.da_rata', 'off', true);
      return null;
    end if;
    update public.fatture_ricevute f
       set pagata_il = null
     where f.company_cost_id = new.id and f.company_id = new.company_id and f.pagata_il is not null
       and coalesce(private.fornitore_quote_banca(f.company_id, f.id, null), 0) = 0
       and not exists (select 1 from public.bank_reconciliations b
                        where b.fattura_ricevuta_id = f.id and b.unmatched_at is null
                          and b.payment_source->>'tipo' in ('prova', 'ricevuta'));
  end if;
  return null;
end
$function$;
-- ── Guardiano: deve restare vuoto ────────────────────────────────────────────
CREATE OR REPLACE VIEW private.v_rate_coperte_ma_aperte AS
  select r.company_id, r.id rata_id, r.company_cost_id, r.fattura_ricevuta_id, r.numero,
         r.scadenza, r.importo, k.coperto, k.data_prova
    from (select distinct company_cost_id from public.rate_fornitori
           where stato in ('da_pagare', 'avvisata') and company_cost_id is not null) c
    cross join lateral private.rate_costo_copertura(c.company_cost_id) k
    join public.rate_fornitori r on r.id = k.rata_id
   where r.stato in ('da_pagare', 'avvisata') and k.scoperto = 0;

revoke all on private.v_rate_coperte_ma_aperte from public, anon, authenticated;
revoke all on function public.costo_allinea_rate_fornitori() from public,anon,authenticated;

-- Una riapertura esplicita o una modifica manuale della data interrompe
-- la proprietà della chiusura automatica. Nessun aggiornamento dello storico.
create or replace function private.rate_distacca_marcatura()
returns trigger language plpgsql set search_path='' as $function$
begin
  if old.stato_prima_prove is not null and
     (new.stato is distinct from old.stato or new.pagata_il is distinct from old.pagata_il) then
    new.stato_prima_prove := null;
  end if;
  return new;
end
$function$;
revoke all on function private.rate_distacca_marcatura() from public,anon,authenticated;
drop trigger if exists zz_rate_distacca_marcatura on public.rate_fornitori;
create trigger zz_rate_distacca_marcatura before update of stato,pagata_il on public.rate_fornitori
for each row execute function private.rate_distacca_marcatura();
