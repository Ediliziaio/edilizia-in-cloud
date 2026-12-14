-- Netto mensile dal riquadro «Costo per le commesse» del Personale: si salva sulla scheda
-- dipendente insieme agli altri dati, con gli stessi permessi. Non cambia il costo orario.

CREATE OR REPLACE FUNCTION public.personale_salva_costo(p_profilo_id uuid, p_dati jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_h public.hr_profili;
  v_emp uuid;
  v_num numeric;
  v_dal date;
  v_oggi date := (now() at time zone 'Europe/Rome')::date;
begin
  select h.* into v_h from public.hr_profili h
   where h.id = p_profilo_id
     and auth.uid() is not null
     and public.puo_vedere_persone(h.company_id)
     and public.puo_modificare_persone(h.company_id)
     and (private.office_company_rights(h.company_id)->>'personal')::boolean is true
   for update;
  if not found then
    raise exception using errcode = '42501', message = 'Non puoi modificare il costo di questa persona.';
  end if;

  -- Da quando vale il costo nuovo: vuoto = oggi; nel passato al massimo un anno; mai nel futuro.
  if nullif(trim(coalesce(p_dati->>'decorrenza', '')), '') is not null then
    if (p_dati->>'decorrenza') !~ '^\d{4}-\d{2}-\d{2}$' then
      raise exception using errcode = '22023', message = 'La data da cui vale il costo non è valida.';
    end if;
    v_dal := (p_dati->>'decorrenza')::date;
    if v_dal > v_oggi then
      raise exception using errcode = '22023', message = 'Il costo non può valere da una data futura: scrivilo quel giorno.';
    end if;
    if v_dal < v_oggi - 366 then
      raise exception using errcode = '22023', message = 'Il costo può valere al massimo da un anno fa.';
    end if;
  end if;

  v_emp := v_h.employee_id;
  if v_emp is not null then
    perform 1 from public.employees e where e.id = v_emp and e.company_id = v_h.company_id for no key update;
    if not found then
      raise exception using errcode = '42501', message = 'Scheda dipendente della persona non disponibile.';
    end if;
  else
    perform set_config('manodopera.crea_da_scheda', 'on', true);
    insert into public.employees (company_id, first_name, last_name, email, phone, user_id, is_active, role_type, area, data_assunzione, qualifica)
    values (v_h.company_id, v_h.nome, v_h.cognome, nullif(trim(v_h.email), ''), v_h.telefono,
            case when v_h.user_id is not null
                      and not exists (select 1 from public.employees x where x.company_id = v_h.company_id and x.user_id = v_h.user_id)
                 then v_h.user_id end,
            coalesce(v_h.attivo, true),
            case when v_h.lavora_in_cantiere then 'operaio' else 'staff_interno' end,
            case when v_h.lavora_in_cantiere then 'cantiere' else 'amministrazione' end,
            v_h.data_assunzione, v_h.mansione)
    returning id into v_emp;
    perform set_config('manodopera.crea_da_scheda', '', true);
    update public.hr_profili set employee_id = v_emp where id = v_h.id and company_id = v_h.company_id;
  end if;

  perform set_config('eic.costo_decorrenza', coalesce(v_dal::text, ''), true);

  if p_dati ? 'costo_orario' then
    v_num := public.numero_italiano(p_dati->>'costo_orario');
    if v_num is not null and v_num < 0 then
      raise exception using errcode = '22023', message = 'Il costo orario non può essere negativo.';
    end if;
  end if;
  -- Un solo UPDATE registra la tariffa finale prima del recupero automatico.
  if p_dati ?| array['costo_orario','stipendio_lordo','ore_mese','contributi_percento','netto_mese'] then
    update public.employees e set
      costo_orario = case when p_dati ? 'costo_orario' then nullif(v_num, 0) else e.costo_orario end,
      gross_salary = case when p_dati ? 'stipendio_lordo' then public.numero_italiano(p_dati->>'stipendio_lordo') else e.gross_salary end,
      monthly_hours = case when p_dati ? 'ore_mese' then round(public.numero_italiano(p_dati->>'ore_mese'))::int else e.monthly_hours end,
      inps_rate = case when p_dati ? 'contributi_percento' then public.numero_italiano(p_dati->>'contributi_percento') else e.inps_rate end,
      -- Solo informativo: non entra nel costo. La colonna non ammette vuoti, 0 = non indicato.
      net_salary = case when p_dati ? 'netto_mese' then greatest(coalesce(public.numero_italiano(p_dati->>'netto_mese'), 0), 0) else e.net_salary end
    where e.id = v_emp and e.company_id = v_h.company_id;
  end if;

  perform set_config('eic.costo_decorrenza', '', true);
end;
$function$;

-- La lettura: il netto esce dalla stessa funzione che dà già il lordo, con gli stessi controlli.
-- I corpi stanno in funzioni il cui nome porta un numero interno, diverso da un database all'altro
-- (20290801124900): si cercano per contenuto, mai per nome.
do $netto$
declare
  f regprocedure;
  d text;
  trovate int := 0;
  ancora constant text := '''stipendio_lordo'', v_e.gross_salary,';
begin
  for f in
    select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'private') and position(ancora in p.prosrc) > 0
  loop
    trovate := trovate + 1;
    d := pg_get_functiondef(f);
    if position('stipendio_netto' in d) > 0 then continue; end if;
    execute replace(d, ancora, ancora || ' ''stipendio_netto'', nullif(v_e.net_salary, 0),');
  end loop;
  if trovate = 0 then raise exception 'Lettura del costo della persona non trovata'; end if;
end
$netto$;
