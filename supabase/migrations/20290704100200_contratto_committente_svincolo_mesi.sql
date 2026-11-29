-- Quando si restituisce la ritenuta del committente: i mesi stanno nel contratto
-- ────────────────────────────────────────────────────────────────────────────
-- 29/11/2026. Dal 29/11 la ritenuta del rendiconto al committente entra nel registro, ma senza una
-- data di svincolo: nel contratto col committente c'era la percentuale e basta. Una ritenuta senza
-- data non compare nel previsionale, non scatta in nessun filtro «scadenza raggiunta» e nessuno la
-- va a chiedere — che è esattamente il problema da cui siamo partiti.
--
-- Ora il contratto dice anche dopo quanti mesi si svincola (come nei contratti di subappalto, dove
-- `durata_garanzia_mesi` c'è da sempre). La data si conta dalla fine dei lavori della commessa, se
-- c'è; su un rendiconto cumulativo — che di commesse ne ha tante — dalla fine del periodo
-- rendicontato. Senza mesi scritti, la data resta vuota come prima e il registro lo dice.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

alter table public.appalto_contratti
  add column if not exists svincolo_mesi integer;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'appalto_contratti_svincolo_mesi_check') then
    alter table public.appalto_contratti
      add constraint appalto_contratti_svincolo_mesi_check
      check (svincolo_mesi is null or (svincolo_mesi >= 0 and svincolo_mesi <= 120));
  end if;
end
$$;

comment on column public.appalto_contratti.svincolo_mesi is
  'Dopo quanti mesi si restituisce la ritenuta di garanzia. Vuoto: non concordato, la data resta da fissare. 29/11/2026.';

-- La funzione di registrazione, con la data di svincolo.
create or replace function public.appalto_sal_ritenuta_nel_registro(p_sal uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s record;
  v_esistente record;
  v_mesi integer;
  v_fine date;
  v_svincolo date;
  v_controparte text;
  v_codice text;
  v_id uuid;
begin
  select a.id, a.company_id, a.order_id, a.committente_id, a.contratto_id, a.numero, a.stato,
         a.ritenuta, a.ritenuta_pct, a.periodo_dal, a.periodo_al
    into s
    from public.appalto_sal a where a.id = p_sal;
  if s.id is null or s.stato = 'bozza' then return null; end if;
  if (select auth.uid()) is not null
     and coalesce(auth.role(), '') <> 'service_role'
     and public.e_amministratore_di(s.company_id) is distinct from true then
    raise exception 'Solo un amministratore scrive nel registro delle ritenute.' using errcode = '42501';
  end if;

  -- Quando si svincola: i mesi del contratto, contati dalla fine lavori della commessa o, per un
  -- rendiconto cumulativo, dalla fine del periodo.
  select c.svincolo_mesi into v_mesi from public.appalto_contratti c where c.id = s.contratto_id;
  select o.work_end_date, o.order_code into v_fine, v_codice from public.orders o where o.id = s.order_id;
  if v_mesi is not null then
    v_svincolo := (coalesce(v_fine, s.periodo_al) + make_interval(months => v_mesi))::date;
  end if;

  select id, importo, stato into v_esistente from public.ritenute_garanzia where appalto_sal_id = p_sal;
  if v_esistente.id is not null then
    if v_esistente.stato = 'trattenuta' then
      update public.ritenute_garanzia
         set importo = case when coalesce(s.ritenuta, 0) > 0 then s.ritenuta else importo end,
             percentuale_applicata = s.ritenuta_pct,
             data_svincolo_prevista = coalesce(v_svincolo, data_svincolo_prevista)
       where id = v_esistente.id;
    end if;
    return v_esistente.id;
  end if;
  if coalesce(s.ritenuta, 0) <= 0 then return null; end if;

  select coalesce(nullif(btrim(p.business_name), ''),
                  nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''))
    into v_controparte
    from public.profiles p where p.id = s.committente_id;

  insert into public.ritenute_garanzia (company_id, order_id, appalto_sal_id, direzione, controparte,
                                        importo, percentuale_applicata, stato, data_svincolo_prevista, note)
  values (s.company_id, s.order_id, p_sal, 'attiva', coalesce(v_controparte, 'Committente'),
          s.ritenuta, s.ritenuta_pct, 'trattenuta', v_svincolo,
          format('Ritenuta del rendiconto al committente n. %s (%s–%s)%s', s.numero,
                 to_char(s.periodo_dal, 'DD/MM/YYYY'), to_char(s.periodo_al, 'DD/MM/YYYY'),
                 case when v_codice is null then '' else ', commessa ' || v_codice end))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.appalto_sal_ritenuta_nel_registro(uuid) from public, anon;
grant execute on function public.appalto_sal_ritenuta_nel_registro(uuid) to authenticated, service_role;
