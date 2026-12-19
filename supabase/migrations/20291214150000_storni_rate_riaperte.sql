-- Riapertura di rate precedentemente segnate pagate o generate dopo la nota.
set local lock_timeout='3s';
create or replace function private.storni_rate_riaperte()
returns trigger language plpgsql security definer set search_path='' as $$
declare s record; debito numeric; piano numeric; credito numeric;
begin
  if new.fattura_ricevuta_id is null or new.stato not in ('da_pagare','avvisata','insoluta','richiamata','da_bloccare')
     or current_setting('rate_fornitori.da_storno',true)='on'
     or (tg_op='UPDATE' and old.stato<>'pagata') then return new; end if;
  if not exists(select 1 from public.note_credito_storni x where x.company_id=new.company_id
      and x.fattura_id=new.fattura_ricevuta_id and x.credito_residuo>0) then return new; end if;
  perform 1 from public.fatture_ricevute f where f.company_id=new.company_id and f.id=new.fattura_ricevuta_id
    and f.company_cost_id=new.company_cost_id for update;
  if not found then return new; end if;
  perform 1 from public.note_credito_storni x where x.company_id=new.company_id
    and x.fattura_id=new.fattura_ricevuta_id order by x.id for update;
  select sum(x.credito_residuo) into credito from public.note_credito_storni x
    where x.company_id=new.company_id and x.fattura_id=new.fattura_ricevuta_id;
  select b.dovuto into debito from private.fatture_ricevute_calcola_saldi(new.company_id,null,new.fattura_ricevuta_id) b;
  select sum(r.importo) into piano from public.rate_fornitori r where r.company_id=new.company_id
    and r.fattura_ricevuta_id=new.fattura_ricevuta_id and r.stato<>'stornata';
  -- Un piano già netto o ancora in costruzione non deve essere ridotto due volte.
  if credito is null or credito<=0 or debito is null or piano is null or piano<>debito+credito then return new; end if;
  if exists(select 1 from public.rate_fornitori r where r.company_id=new.company_id
    and r.fattura_ricevuta_id=new.fattura_ricevuta_id and r.stato not in ('pagata','stornata')
    and (r.importo is null or private.fornitore_residuo_rata(r) is distinct from r.importo)) then return new; end if;
  for s in select x.* from public.note_credito_storni x where x.company_id=new.company_id
    and x.fattura_id=new.fattura_ricevuta_id and x.credito_residuo>0 order by x.created_at,x.id
  loop
    perform public.nota_credito_riduci_rate(s.id,s.credito_residuo);
  end loop;
  return new;
end $$;
revoke all on function private.storni_rate_riaperte() from public,anon,authenticated;
create trigger storni_rate_riaperte after insert or update of stato on public.rate_fornitori
for each row execute function private.storni_rate_riaperte();

-- Bonifici cumulativi, inclusi piani preesistenti.
create or replace function private.verifica_quota_netta_storni()
returns trigger language plpgsql security definer set search_path='' as $$
declare fatt uuid:=new.fattura_ricevuta_id; debito numeric; allocato numeric;
begin
  if new.unmatched_at is not null or new.payment_source->>'tipo' is distinct from 'quota_fornitore' then return new; end if;
  if new.rata_fornitore_id is not null then
    select r.fattura_ricevuta_id into fatt from public.rate_fornitori r
    where r.company_id=new.company_id and r.id=new.rata_fornitore_id;
  end if;
  if not exists(select 1 from public.note_credito_storni x where x.company_id=new.company_id and x.fattura_id=fatt)
    then return new; end if;
  perform 1 from public.fatture_ricevute f where f.id=fatt and f.company_id=new.company_id for update;
  select b.dovuto into debito from private.fatture_ricevute_calcola_saldi(new.company_id,null,fatt) b;
  select coalesce(sum(b.matched_amount),0) into allocato from public.bank_reconciliations b
    where b.company_id=new.company_id and b.unmatched_at is null and b.id is distinct from new.id
      and (b.fattura_ricevuta_id=fatt or exists(select 1 from public.rate_fornitori r
        where r.company_id=b.company_id and r.id=b.rata_fornitore_id and r.fattura_ricevuta_id=fatt));
  if debito is null or allocato+new.matched_amount>debito then
    raise exception 'La quota supera il netto dopo le note di credito. Verifica le rate prima di abbinare il bonifico.' using errcode='22023';
  end if;
  return new;
end $$;
revoke all on function private.verifica_quota_netta_storni() from public,anon,authenticated;
create trigger verifica_quota_netta_storni before insert or update of matched_amount,unmatched_at,fattura_ricevuta_id,rata_fornitore_id,payment_source
on public.bank_reconciliations for each row execute function private.verifica_quota_netta_storni();
