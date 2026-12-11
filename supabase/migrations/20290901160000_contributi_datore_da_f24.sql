-- I contributi a carico del datore non stanno sulla busta del Libro Unico (c'è solo la quota
-- del dipendente), ma stanno nell'F24: il DM10 INPS è dipendente + datore. Quindi, per ogni
-- mese:  datore INPS = DM10 − somma delle quote IVS dei dipendenti (contributi dipendente meno
-- la quota Cassa Edile della busta), ripartito sui cedolini in proporzione al lordo.
-- È una stima onesta (apprendisti e fasce diverse non pesano uguale) ma quadra col versamento
-- vero; INAIL e la parte datore della Cassa Edile (MUT) non ci sono e restano fuori.
-- Non tocca i cedolini che hanno già un valore messo a mano (generation_method <> 'imported').
create or replace function private.stipendio_contributi_datore_ripartisci(p_company uuid, p_anno int, p_mese int)
 returns int language plpgsql security definer set search_path to '' as $$
declare v_dm10 numeric; v_ivs numeric; v_datore numeric; v_lordo numeric; v_n int;
begin
  select coalesce(sum(r.debito), 0) into v_dm10
    from public.f24_versamenti v join public.f24_versamenti_righe r on r.versamento_id = v.id
   where v.company_id = p_company and v.anno = p_anno and v.mese = p_mese and r.sezione = 'inps' and r.causale = 'DM10';
  if v_dm10 <= 0 then return 0; end if;

  select count(*), coalesce(sum(c.lordo), 0),
         coalesce(sum(c.contributi_dipendente - coalesce(nullif(d.dati->'cassaEdile'->>'contributo', '')::numeric, 0)), 0)
    into v_n, v_lordo, v_ivs
    from public.hr_cedolini c
    left join public.hr_paghe_documenti d on d.cedolino_id = c.id and d.sostituito_da is null and d.tipo = 'cedolino'
   where c.company_id = p_company and c.anno = p_anno and c.mese = p_mese
     and c.generation_method = 'imported' and c.stato <> 'bozza' and c.contributi_dipendente is not null;
  if v_n = 0 or v_lordo <= 0 then return 0; end if;

  v_datore := round(v_dm10 - v_ivs, 2);
  if v_datore <= 0 then return 0; end if;

  update public.hr_cedolini c set contributi_datore = round(v_datore * c.lordo / v_lordo, 2)
   where c.company_id = p_company and c.anno = p_anno and c.mese = p_mese
     and c.generation_method = 'imported' and c.stato <> 'bozza' and c.contributi_dipendente is not null and c.lordo > 0;
  return v_n;
end $$;
revoke all on function private.stipendio_contributi_datore_ripartisci(uuid, int, int) from public, anon, authenticated;

-- Dopo ogni F24 registrato: il corpo resta quello di prima, la ripartizione si aggiunge in coda.
do $$ begin
  if to_regprocedure('public.paghe_registra_f24_corpo(uuid,text,jsonb)') is null then
    alter function public.paghe_registra_f24(uuid, text, jsonb) rename to paghe_registra_f24_corpo;
    revoke execute on function public.paghe_registra_f24_corpo(uuid, text, jsonb) from public, anon, authenticated;
  end if;
end $$;

create or replace function public.paghe_registra_f24(p_company uuid, p_file_path text, p_f24 jsonb)
 returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare v_ris jsonb; v_anno int; v_mese int;
begin
  v_ris := public.paghe_registra_f24_corpo(p_company, p_file_path, p_f24);
  select v.anno, v.mese into v_anno, v_mese from public.f24_versamenti v where v.id = nullif(v_ris->>'versamento_id', '')::uuid;
  if v_anno is not null then
    perform private.stipendio_contributi_datore_ripartisci(p_company, v_anno, v_mese);
  end if;
  return v_ris;
end $$;
revoke all on function public.paghe_registra_f24(uuid, text, jsonb) from public, anon;
grant execute on function public.paghe_registra_f24(uuid, text, jsonb) to authenticated, service_role;

-- Anche l'ordine inverso: F24 caricato prima delle buste.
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
  perform private.stipendio_contributi_datore_ripartisci(v.company_id, v.anno, v.mese);
  return v_ced;
end;
$function$;
