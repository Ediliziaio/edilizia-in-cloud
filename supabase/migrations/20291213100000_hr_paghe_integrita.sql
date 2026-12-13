-- Il filtro locale può soltanto restringere la RPC esistente, che mantiene
-- autorizzazioni, controllo commerciale, sostituzioni, scritture e avvisi.
create schema if not exists private;
create or replace function private.hr_paghe_destinatario() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  selezione text := nullif(current_setting('app.hr_documenti_selezionati', true), '');
  prof public.hr_profili%rowtype;
  utente uuid;
begin
  if not new.per_dipendente then return new; end if;
  if tg_op = 'UPDATE' then
    if new.pubblicato_at is null or old.pubblicato_at is not null then return new; end if;
    if new.sostituito_da is not null or
      (selezione is not null and not (selezione::jsonb ? new.id::text)) then return null; end if;
  end if;
  if new.tipo not in ('cedolino','presenze','cu')
     or split_part(coalesce(new.file_path,''),'/',1) is distinct from new.company_id::text
     or not exists (select 1 from public.hr_paghe_caricamenti c
                    where c.id=new.caricamento_id and c.company_id=new.company_id for share) then
    raise exception 'Documento non pubblicabile. Verifica il caricamento.';
  end if;
  select * into prof from public.hr_profili p
    where p.company_id=new.company_id and p.id=new.hr_profilo_id for share;
  if not found or prof.employee_id is distinct from new.employee_id
    or (nullif(trim(new.codice_fiscale_letto),'') is not null and
        upper(trim(new.codice_fiscale_letto)) is distinct from upper(trim(prof.codice_fiscale))) then
    raise exception 'Verifica il destinatario prima della pubblicazione.';
  end if;
  if new.employee_id is not null then
    select e.user_id into utente from public.employees e
      where e.id=new.employee_id and e.company_id=new.company_id for share;
    if not found or (utente is not null and prof.user_id is not null and utente <> prof.user_id) then
      raise exception 'Collegamento dipendente non valido.';
    end if;
  end if;
  return new;
end $$;
revoke all on function private.hr_paghe_destinatario() from public, anon, authenticated;
drop trigger if exists hr_paghe_destinatario on public.hr_paghe_documenti;
create trigger hr_paghe_destinatario before insert or update of pubblicato_at
on public.hr_paghe_documenti for each row execute function private.hr_paghe_destinatario();

create or replace function public.hr_pubblica_selezione_paghe(
  p_company uuid, p_anno int, p_mese int, p_documenti uuid[]
) returns int language plpgsql security invoker set search_path = '' as $$
declare
  ids uuid[];
  caricamento uuid;
  totale int := 0;
  precedente text := current_setting('app.hr_documenti_selezionati',true);
begin
  if coalesce(cardinality(p_documenti),0) not between 1 and 500 or
    p_anno is null or p_mese not between 1 and 12 then
    raise exception 'Selezione non valida.';
  end if;
  select array_agg(d.id) into ids from (
    select id from public.hr_paghe_documenti
    where company_id=p_company and anno=p_anno and (p_mese is null or mese=p_mese)
      and id=any(p_documenti) and per_dipendente and pubblicato_at is null
      and sostituito_da is null and caricamento_id is not null order by id for update
  ) d;
  if cardinality(ids) is distinct from cardinality(p_documenti) then
    raise exception 'Selezione cambiata. Aggiorna i documenti.';
  end if;
  perform set_config('app.hr_documenti_selezionati',to_jsonb(ids)::text,true);
  for caricamento in select distinct caricamento_id from public.hr_paghe_documenti
      where id=any(ids) order by caricamento_id loop
    totale := totale + public.paghe_pubblica(caricamento);
  end loop;
  perform set_config('app.hr_documenti_selezionati',coalesce(precedente,''),true);
  if totale is distinct from cardinality(ids) then
    raise exception 'Pubblicazione incompleta. Aggiorna i documenti.';
  end if;
  return totale;
end $$;
revoke all on function public.hr_pubblica_selezione_paghe(uuid,int,int,uuid[]) from public, anon;
grant execute on function public.hr_pubblica_selezione_paghe(uuid,int,int,uuid[]) to authenticated;

-- L'identità viene bloccata nello stesso comando che inserisce la bozza.
-- Il vincolo univoco dipendente/anno/mese impedisce sovrascritture.
create or replace function public.hr_bozza_paghe(
  p_company uuid, p_profilo uuid, p_employee uuid, p_anno int, p_mese int,
  p_lordo numeric, p_dipendente numeric, p_datore numeric, p_irpef numeric, p_note text
) returns uuid language plpgsql security invoker set search_path = '' as $$
declare
  risultato uuid;
begin
  if p_anno is null or p_mese is null or p_mese not between 1 and 12
     or p_lordo is null or p_lordo <= 0 or coalesce(p_dipendente,0)+coalesce(p_irpef,0)>p_lordo
     or exists (select 1 from unnest(array[p_lordo,p_dipendente,p_datore,p_irpef]) v
                where v<0 or v>=10000000000 or v<>round(v,2)) then
    raise exception 'Controlla il periodo e gli importi.';
  end if;
  perform 1 from public.hr_profili p join public.employees e
    on e.company_id=p.company_id and e.id=p.employee_id
    where p.id=p_profilo and p.company_id=p_company and p.employee_id=p_employee
    and (p.user_id is null or e.user_id is null or p.user_id=e.user_id) for share of p,e;
  if not found then raise exception 'Collegamento dipendente non valido.'; end if;
  insert into public.hr_cedolini(company_id,employee_id,anno,mese,lordo,contributi_dipendente,
    contributi_datore,ritenute_irpef,netto,stato,generation_method,note)
  values (p_company,p_employee,p_anno,p_mese,p_lordo,p_dipendente,p_datore,p_irpef,
    p_lordo-p_dipendente-p_irpef,'bozza','manual',nullif(trim(p_note),''))
  returning id into risultato;
  return risultato;
end $$;
revoke all on function public.hr_bozza_paghe(uuid,uuid,uuid,int,int,numeric,numeric,numeric,numeric,text) from public, anon;
grant execute on function public.hr_bozza_paghe(uuid,uuid,uuid,int,int,numeric,numeric,numeric,numeric,text) to authenticated;
