-- Paghe: tredicesima, correzione della mensilità, copie d'archivio.
--
-- 1. Una busta caricata solo per l'archivio non prende il posto di quella da cui è nato il cedolino, o che il
--    dipendente ha già ricevuto: pagamento e F24 poggiano su quel PDF, e senza si fermavano.
-- 2. La tredicesima scade il giorno in cui l'azienda l'ha pagata le altre volte, altrimenti il 20; se cade in un
--    giorno festivo si anticipa, non si rimanda: va in tasca prima di Natale.
-- 3. La mensilità di un cedolino già registrato si può correggere: succede quando la tredicesima è entrata come
--    stipendio di dicembre e poi arriva la busta di dicembre vera.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.paghe_sostituisci_precedente(p_doc uuid)
 returns void
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v public.hr_paghe_documenti;
  v_valida uuid;
begin
  select * into v from public.hr_paghe_documenti where id = p_doc;
  if v.id is null or v.tipo not in ('cedolino', 'presenze', 'riepilogo', 'cu') or v.anno is null
     or (v.tipo <> 'cu' and v.mese is null)
     or (v.hr_profilo_id is null and v.tipo <> 'riepilogo') then
    return;
  end if;
  -- Il netto è già stato pagato ed è diverso: l'originale del pagamento resta quello valido.
  if private.paghe_correzione_su_pagato(p_doc) then return; end if;
  -- Una copia solo per l'archivio non diventa il cedolino (paghe_scrivi_cedolino la salta): se il mese ha già la
  -- sua busta registrata, la valida resta quella e la copia si accoda, così non conta due volte nei totali.
  if v.tipo = 'cedolino' and (not v.per_dipendente or v.employee_id is null) then
    select o.id into v_valida from public.hr_paghe_documenti o
     where o.company_id = v.company_id and o.id <> p_doc and o.hr_profilo_id = v.hr_profilo_id and o.tipo = 'cedolino'
       and o.anno = v.anno and o.mese = v.mese and o.mensilita = v.mensilita and o.sostituito_da is null
       and (o.cedolino_id is not null or o.pubblicato_at is not null or exists (select 1 from public.hr_cedolini c where c.documento_id = o.id))
     order by o.created_at desc, o.id limit 1;
    if v_valida is not null then
      if not v.per_dipendente then
        update public.hr_paghe_documenti set sostituito_da = v_valida where id = p_doc;
      end if;
      return;
    end if;
  end if;
  update public.hr_paghe_documenti o set sostituito_da = p_doc
   where o.company_id = v.company_id and o.id <> p_doc
     and o.hr_profilo_id is not distinct from v.hr_profilo_id and o.tipo = v.tipo
     and o.anno = v.anno and o.mese is not distinct from v.mese and o.mensilita = v.mensilita
     and o.sostituito_da is null
     and o.caricamento_id is distinct from v.caricamento_id
     -- Una busta consegnata la sostituisce solo una busta consegnata.
     and (o.pubblicato_at is null or v.pubblicato_at is not null or not v.per_dipendente);
end;
$function$;

revoke all on function public.paghe_sostituisci_precedente(uuid) from public, anon, authenticated;

-- ── Tredicesima ──────────────────────────────────────────────────────────────────────────────────────────────

create or replace function private.stipendio_giorno_tredicesima(p_company uuid, p_anno integer, p_mese integer)
 returns date
 language plpgsql
 stable security definer
 set search_path to ''
as $function$
declare v_giorno int; d date := make_date(p_anno, p_mese, 1);
begin
  select (percentile_cont(0.5) within group (order by extract(day from c.data_pagamento)))::int into v_giorno
    from public.hr_cedolini c
   where c.company_id = p_company and c.mensilita = 'tredicesima' and c.stato = 'pagato'
     and c.data_pagamento >= d - 400 and extract(month from c.data_pagamento) = c.mese
  having count(*) >= 2;
  d := d + (least(greatest(coalesce(v_giorno, 20), 1), 28) - 1);
  while public.festivo_italiano(d) or extract(dow from d) = 6 loop d := d - 1; end loop;
  return d;
end $function$;

revoke all on function private.stipendio_giorno_tredicesima(uuid, integer, integer) from public, anon, authenticated;

-- Il titolo della scadenza: lo stesso quando nasce e quando si corregge la mensilità.
create or replace function private.stipendio_titolo_scadenza(p_mensilita text, p_anno integer, p_mese integer, p_nome text)
 returns text
 language sql
 immutable
 set search_path to ''
as $function$
 select format('%s %s %s — %s',
  case p_mensilita when 'tredicesima' then 'Tredicesima' when 'quattordicesima' then 'Quattordicesima'
   when 'aggiuntiva' then 'Mensilità aggiuntiva' else 'Stipendio' end,
  ('{gennaio,febbraio,marzo,aprile,maggio,giugno,luglio,agosto,settembre,ottobre,novembre,dicembre}'::text[])[p_mese],
  p_anno, coalesce(nullif(btrim(p_nome), ''), 'dipendente'))
$function$;

revoke all on function private.stipendio_titolo_scadenza(text, integer, integer, text) from public, anon, authenticated;

create or replace function private.stipendio_scadenza_allinea()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare s public.scadenze; v_nome text; v_scad uuid;
begin
  if new.scadenza_id is null and not private.paghe_scadenza_da_cedolino(new.company_id,make_date(new.anno,new.mese,1)) then return null; end if;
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
          private.stipendio_titolo_scadenza(new.mensilita, new.anno, new.mese, v_nome),
          new.netto, case when new.mensilita = 'tredicesima' then private.stipendio_giorno_tredicesima(new.company_id, new.anno, new.mese)
                          else private.stipendio_giorno_paga(new.company_id, new.anno, new.mese) end, 'da_pagare', true, 'stipendio_cedolino',
          'Netto del cedolino. La data è quella solita di paga: correggila se il bonifico parte un altro giorno.')
  returning id into v_scad;
  update public.hr_cedolini set scadenza_id = v_scad where id = new.id;
  return null;
end $function$;

revoke all on function private.stipendio_scadenza_allinea() from public, anon, authenticated;

-- ── Correggere la mensilità di un cedolino già registrato ────────────────────────────────────────────────────
-- Gli importi non cambiano: cambiano l'etichetta, il titolo della scadenza e, se è ancora da pagare e nessuno l'ha
-- spostata, la data. Vale anche per un cedolino già pagato.

create or replace function public.paghe_cambia_mensilita(p_company uuid, p_cedolini uuid[], p_mensilita text)
 returns integer
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare c record; v_nome text; n int := 0;
begin
  if auth.uid() is null or public.utente_bloccato() is not false or public.utente_sola_lettura(p_company)
     or not (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  if p_mensilita is null or p_mensilita not in ('ordinaria', 'tredicesima', 'quattordicesima', 'aggiuntiva')
     or coalesce(cardinality(p_cedolini), 0) not between 1 and 500 then
    raise exception 'Mensilità non valida.' using errcode = 'P0001';
  end if;
  for c in select h.* from public.hr_cedolini h where h.company_id = p_company and h.id = any(p_cedolini) order by h.id for update loop
    n := n + 1;
    if c.mensilita = p_mensilita then continue; end if;
    select btrim(coalesce(e.last_name, '') || ' ' || coalesce(e.first_name, '')) into v_nome from public.employees e where e.id = c.employee_id;
    if exists (select 1 from public.hr_cedolini a where a.employee_id = c.employee_id and a.anno = c.anno and a.mese = c.mese
                and a.mensilita = p_mensilita) then
      raise exception '% ha già una busta con questa mensilità per lo stesso mese.', coalesce(nullif(v_nome, ''), 'Questa persona') using errcode = 'P0001';
    end if;
    update public.hr_cedolini set mensilita = p_mensilita where id = c.id;
    update public.hr_paghe_documenti d
       set mensilita = p_mensilita, dati = coalesce(d.dati, '{}'::jsonb) || jsonb_build_object('mensilita', p_mensilita)
     where d.company_id = p_company and d.tipo = 'cedolino' and (d.cedolino_id = c.id or d.id = c.documento_id);
    update public.scadenze s
       set description = private.stipendio_titolo_scadenza(p_mensilita, c.anno, c.mese, v_nome),
           due_date = case
             when s.status <> 'da_pagare' or coalesce(s.paid_amount, 0) <> 0 then s.due_date
             when p_mensilita = 'tredicesima' and s.due_date = private.stipendio_giorno_paga(p_company, c.anno, c.mese)
               then private.stipendio_giorno_tredicesima(p_company, c.anno, c.mese)
             when c.mensilita = 'tredicesima' and s.due_date = private.stipendio_giorno_tredicesima(p_company, c.anno, c.mese)
               then private.stipendio_giorno_paga(p_company, c.anno, c.mese)
             else s.due_date end
     where s.id = c.scadenza_id and s.company_id = p_company and s.auto_source = 'stipendio_cedolino'
       and s.status <> 'annullata';
  end loop;
  if n <> cardinality(p_cedolini) then raise exception 'Il cedolino è cambiato. Ricarica prima di continuare.' using errcode = 'P0001'; end if;
  return n;
end $function$;

revoke all on function public.paghe_cambia_mensilita(uuid, uuid[], text) from public, anon;
grant execute on function public.paghe_cambia_mensilita(uuid, uuid[], text) to authenticated;
