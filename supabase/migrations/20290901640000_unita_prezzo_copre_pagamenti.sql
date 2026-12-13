-- Il prezzo non può scendere sotto la quota già pagata. Nessuna riscrittura storica.
-- L'UPDATE blocca la riga dell'unità, la stessa bloccata dalla RPC di incasso.
set lock_timeout = '3s';
set statement_timeout = '60s';

create or replace function private.unita_prezzo_copre_pagamenti()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  prezzo numeric;
  pagato numeric;
  varianti numeric;
begin
  if new.prezzo_listino is not distinct from old.prezzo_listino
     and new.prezzo_trattato is not distinct from old.prezzo_trattato
     and new.prezzo_rogito is not distinct from old.prezzo_rogito
     and new.stato_vendita is not distinct from old.stato_vendita then
    return new;
  end if;
  select coalesce(sum(m.importo), 0) into pagato
    from public.unita_movimenti m
   where m.unita_id = new.id and m.company_id = new.company_id
     and m.stornato_at is null;
  if pagato = 0 then return new; end if;

  select coalesce(sum(v.impatto_economico), 0) into varianti
    from public.ordini_variazione v
   where v.order_id = new.order_id and v.company_id = new.company_id
     and v.status = 'accettata';
  prezzo := case when new.stato_vendita = 'libera' then 0
    else coalesce(new.prezzo_rogito, new.prezzo_trattato, new.prezzo_listino, 0) + varianti end;
  if round(prezzo, 2) < round(pagato, 2) then
    raise exception 'Il prezzo non può essere inferiore alla quota già pagata. Verifica prima i pagamenti e le permute registrati.' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.unita_prezzo_copre_pagamenti() from public, anon, authenticated;
drop trigger if exists unita_prezzo_copre_pagamenti on public.unita_immobiliari;
create trigger unita_prezzo_copre_pagamenti
before update of prezzo_listino, prezzo_trattato, prezzo_rogito, stato_vendita
on public.unita_immobiliari for each row
execute function private.unita_prezzo_copre_pagamenti();
