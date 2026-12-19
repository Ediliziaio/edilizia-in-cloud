-- «Emesso» (il cedolino esiste e costa all'azienda) e «consegnato» (il dipendente lo vede)
-- erano la stessa cosa: un cedolino caricato dal consulente restava in bozza finché non lo si
-- pubblicava, e il Controllo di Gestione conta solo emesso/pagato, quindi il costo non esisteva.
-- Ora: l'import scrive sempre «emesso»; la consegna è pubblicato_at sul documento, e basta.

-- 1. L'import non decide più la consegna e non lascia in bozza. Un cedolino già pagato non si tocca.
create or replace function public.paghe_scrivi_cedolino(p_doc uuid, p_pubblica boolean)
 returns uuid language plpgsql security definer set search_path to 'public' as $function$
declare
  v record; v_esistente uuid; v_stato text; v_ced uuid;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  select * into v from public.hr_paghe_documenti where id = p_doc;
  if v.tipo <> 'cedolino' or not v.per_dipendente or v.employee_id is null or v.anno is null or v.mese is null then
    return null;
  end if;
  select id, stato into v_esistente, v_stato from public.hr_cedolini
   where employee_id = v.employee_id and anno = v.anno and mese = v.mese;
  if v_esistente is not null and v_stato = 'pagato' then
    return null;
  end if;

  insert into public.hr_cedolini (
    company_id, employee_id, anno, mese, lordo, netto, contributi_dipendente, ritenute_irpef,
    stato, generation_method, documento_id, data_emissione)
  values (
    v.company_id, v.employee_id, v.anno, v.mese,
    (v.dati->>'lordo')::numeric, (v.dati->>'netto')::numeric,
    (v.dati->>'contributi_dipendente')::numeric, (v.dati->>'ritenute_irpef')::numeric,
    'emesso', 'imported', p_doc, v_oggi)
  on conflict (employee_id, anno, mese) do update set
    lordo = (v.dati->>'lordo')::numeric,
    netto = (v.dati->>'netto')::numeric,
    contributi_dipendente = (v.dati->>'contributi_dipendente')::numeric,
    ritenute_irpef = (v.dati->>'ritenute_irpef')::numeric,
    stato = 'emesso',
    generation_method = 'imported',
    documento_id = p_doc,
    data_emissione = coalesce(hr_cedolini.data_emissione, v_oggi)
  returning id into v_ced;

  update public.hr_paghe_documenti set cedolino_id = v_ced where id = p_doc;
  return v_ced;
end;
$function$;

-- 2. Cambiare lo stato non pubblica più: solo il ritorno in bozza ritira la busta dal dipendente.
create or replace function public.paghe_allinea_consegna()
 returns trigger language plpgsql security definer set search_path to 'public' as $function$
begin
  if new.documento_id is not null and new.stato is distinct from old.stato and new.stato = 'bozza' then
    update public.hr_paghe_documenti set pubblicato_at = null
     where id = new.documento_id and per_dipendente;
  end if;
  return new;
end;
$function$;

-- 3. Il dipendente vede il cedolino se non è bozza E, quando c'è il PDF del consulente, se è stato consegnato.
drop policy if exists cedolini_select_own on public.hr_cedolini;
create policy cedolini_select_own on public.hr_cedolini
  for select to authenticated
  using (
    stato <> 'bozza'
    and e_mia_scheda_dipendente(employee_id)
    and (documento_id is null
         or exists (select 1 from public.hr_paghe_documenti d where d.id = hr_cedolini.documento_id and d.pubblicato_at is not null))
  );
