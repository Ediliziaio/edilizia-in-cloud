-- Lo storno del solo saldo lascia l'acconto sulla stessa scadenza.
-- Mantiene i trigger preesistenti. Nessuna riscrittura dello storico.
create or replace function private.stipendio_scadenza_allinea()
 returns trigger language plpgsql security definer set search_path to '' as $$
declare s public.scadenze; v_nome text; v_scad uuid;
  v_mesi text[] := '{gennaio,febbraio,marzo,aprile,maggio,giugno,luglio,agosto,settembre,ottobre,novembre,dicembre}';
begin
  if tg_op = 'UPDATE' and new.stato is not distinct from old.stato and new.netto is not distinct from old.netto and new.scadenza_id is not null then
    return null;
  end if;
  if new.scadenza_id is not null then
    select * into s from public.scadenze
      where id = new.scadenza_id and company_id = new.company_id
        and auto_source = 'stipendio_cedolino' for update;
    if not found then raise exception 'Scadenza stipendiale non coerente.'; end if;
    if s.status = 'parziale' or (s.status = 'da_pagare' and coalesce(s.paid_amount,0)>0) then
      if new.stato <> 'emesso' or new.netto is distinct from s.amount then
        raise exception 'Acconto presente. Verifica prima il pagamento nello scadenzario.';
      end if;
      return null;
    end if;
    if s.status = 'pagata' and (new.stato <> 'pagato' or new.netto is distinct from s.amount) then
      raise exception 'Storna il pagamento nello scadenzario prima di modificare il cedolino.';
    end if;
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

create or replace function private.stipendio_cedolino_segue_scadenza()
 returns trigger language plpgsql security definer set search_path to '' as $$
begin
  if new.status = 'pagata' and old.status is distinct from 'pagata' then
    update public.hr_cedolini set stato = 'pagato', data_pagamento = coalesce(new.paid_date, current_date)
     where company_id = new.company_id and scadenza_id = new.id and stato <> 'pagato';
  elsif old.status = 'pagata' and new.status in ('da_pagare','parziale') then
    update public.hr_cedolini set stato = 'emesso', data_pagamento = null
     where company_id = new.company_id and scadenza_id = new.id and stato = 'pagato';
  end if;
  return null;
end $$;

revoke all on function private.stipendio_scadenza_allinea(), private.stipendio_cedolino_segue_scadenza() from public, anon, authenticated;
