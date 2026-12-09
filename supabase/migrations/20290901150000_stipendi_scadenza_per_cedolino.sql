-- Ogni cedolino emesso ha la sua scadenza di pagamento (il netto), nello Scadenzario.
-- Pagarla (a mano o con la conferma del movimento di banca) segna il cedolino «pagato»;
-- segnare il cedolino «pagato» chiude la scadenza. Il giorno di paga si impara dai
-- cedolini già pagati (mediana, almeno due), altrimenti il 10 del mese dopo.
alter table public.hr_cedolini add column if not exists scadenza_id uuid references public.scadenze(id) on delete set null;
create index if not exists hr_cedolini_scadenza_idx on public.hr_cedolini(scadenza_id) where scadenza_id is not null;

create or replace function private.stipendio_giorno_paga(p_company uuid, p_anno int, p_mese int)
 returns date language plpgsql stable security definer set search_path to '' as $$
declare v_giorno int; v_primo date := (make_date(p_anno, p_mese, 1) + interval '1 month')::date;
begin
  select (percentile_cont(0.5) within group (order by extract(day from data_pagamento)))::int into v_giorno
    from (select data_pagamento from public.hr_cedolini
           where company_id = p_company and stato = 'pagato' and data_pagamento is not null
             and data_pagamento >= current_date - 366 limit 200) x
   having count(*) >= 2;
  v_giorno := least(greatest(coalesce(v_giorno, 10), 1), 28);
  return public.giorno_lavorativo_successivo(v_primo + (v_giorno - 1));
end $$;

create or replace function private.stipendio_scadenza_allinea()
 returns trigger language plpgsql security definer set search_path to '' as $$
declare s public.scadenze; v_nome text; v_scad uuid;
  v_mesi text[] := '{gennaio,febbraio,marzo,aprile,maggio,giugno,luglio,agosto,settembre,ottobre,novembre,dicembre}';
begin
  if tg_op = 'UPDATE' and new.stato is not distinct from old.stato and new.netto is not distinct from old.netto and new.scadenza_id is not null then
    return null;
  end if;
  if new.scadenza_id is not null then
    select * into s from public.scadenze where id = new.scadenza_id;
  end if;
  if new.stato = 'bozza' or coalesce(new.netto, 0) <= 0 then
    if s.id is not null and s.status = 'da_pagare' then
      update public.scadenze set status = 'annullata' where id = s.id;
      update public.hr_cedolini set scadenza_id = null where id = new.id;
    end if;
    return null;
  end if;
  if new.stato = 'pagato' then
    if s.id is not null and s.status = 'da_pagare' then
      update public.scadenze set status = 'pagata', paid_amount = amount, paid_date = coalesce(new.data_pagamento, current_date) where id = s.id;
    end if;
    return null;
  end if;
  -- emesso
  if s.id is not null and s.status <> 'annullata' then
    if s.status = 'da_pagare' and s.amount <> new.netto then
      update public.scadenze set amount = new.netto where id = s.id;
    end if;
    return null;
  end if;
  select trim(coalesce(e.last_name, '') || ' ' || coalesce(e.first_name, '')) into v_nome from public.employees e where e.id = new.employee_id;
  insert into public.scadenze (company_id, tipo, description, amount, due_date, status, is_auto_generated, auto_source, notes)
  values (new.company_id, 'costo_aziendale',
          format('Stipendio %s %s — %s', v_mesi[new.mese], new.anno, coalesce(nullif(v_nome, ''), 'dipendente')),
          new.netto, private.stipendio_giorno_paga(new.company_id, new.anno, new.mese), 'da_pagare', true, 'stipendio_cedolino',
          'Netto del cedolino. La data è quella solita di paga: correggila se il bonifico parte un altro giorno.')
  returning id into v_scad;
  update public.hr_cedolini set scadenza_id = v_scad where id = new.id;
  return null;
end $$;

drop trigger if exists trg_stipendio_scadenza on public.hr_cedolini;
create trigger trg_stipendio_scadenza after insert or update of stato, netto on public.hr_cedolini
  for each row execute function private.stipendio_scadenza_allinea();

create or replace function private.stipendio_cedolino_segue_scadenza()
 returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'pagata' and old.status is distinct from 'pagata' then
    update public.hr_cedolini set stato = 'pagato', data_pagamento = coalesce(new.paid_date, current_date)
     where scadenza_id = new.id and stato <> 'pagato';
  elsif old.status = 'pagata' and new.status = 'da_pagare' then
    update public.hr_cedolini set stato = 'emesso', data_pagamento = null
     where scadenza_id = new.id and stato = 'pagato';
  end if;
  return null;
end $$;

drop trigger if exists trg_stipendio_cedolino_segue_scadenza on public.scadenze;
create trigger trg_stipendio_cedolino_segue_scadenza after update of status on public.scadenze
  for each row when (new.auto_source = 'stipendio_cedolino') execute function private.stipendio_cedolino_segue_scadenza();

revoke all on function private.stipendio_giorno_paga(uuid, int, int), private.stipendio_scadenza_allinea(), private.stipendio_cedolino_segue_scadenza() from public, anon, authenticated;
