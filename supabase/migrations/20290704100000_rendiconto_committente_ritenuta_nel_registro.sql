-- La ritenuta del rendiconto al committente entra nel registro delle ritenute
-- ──────────────────────────────────────────────────────────────────────────
-- 29/11/2026, dal censimento del 29/11 e dalla simulazione del lavoro a chiamata. Il rendiconto del
-- periodo toglie la ritenuta dal netto — nella prova, 166,10 € su 3.322 — e la stampa nel PDF, ma
-- quei soldi non li ricordava nessuno: nel registro «Ritenute a garanzia» ci sono i subappaltatori,
-- i SAL della commessa e i SAL di contratto, non i rendiconti. Niente promemoria, niente in
-- previsionale, nessuno svincolo. Su questo database, oggi, sono 1.199,96 € in sette documenti.
--
-- Ora ogni rendiconto che esce dalla bozza (inviato, approvato, fatturato) porta la sua ritenuta nel
-- registro come ritenuta ATTIVA — trattenuta dal committente all'impresa — con una riga per
-- rendiconto. La ritenuta del rendiconto non è cumulativa come quella del certificato SAL: ogni
-- periodo ha la sua, calcolata sul suo totale, e nel registro va per intero.
--
-- Come per i SAL: il registro è una scrittura fiscale, la fa solo un amministratore. Se il
-- rendiconto lo manda un utente d'ufficio, il documento parte lo stesso e la ritenuta resta fuori —
-- un errore qui non deve mai fermare un documento per il committente. La scheda lo dice e offre di
-- registrarla.
--
-- Niente scritture sui documenti già usciti: quelli si registrano dalla scheda, uno per uno, da chi
-- ne ha il diritto.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

alter table public.ritenute_garanzia
  add column if not exists appalto_sal_id uuid references public.appalto_sal(id) on delete set null;

create unique index if not exists ritenute_garanzia_appalto_sal_unico
  on public.ritenute_garanzia (appalto_sal_id) where appalto_sal_id is not null;

comment on column public.ritenute_garanzia.appalto_sal_id is
  'Il rendiconto al committente (appalto_sal) da cui viene la ritenuta attiva. 29/11/2026.';

create or replace function public.appalto_sal_ritenuta_nel_registro(p_sal uuid)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  s record;
  v_esistente record;
  v_svincolo date;
  v_controparte text;
  v_codice text;
  v_id uuid;
begin
  select a.id, a.company_id, a.order_id, a.committente_id, a.numero, a.stato, a.ritenuta, a.ritenuta_pct,
         a.periodo_dal, a.periodo_al
    into s
    from public.appalto_sal a where a.id = p_sal;
  if s.id is null or s.stato = 'bozza' then return null; end if;
  -- Dalla migrazione e dal servizio si scrive; da un utente, solo se è amministratore.
  if (select auth.uid()) is not null
     and coalesce(auth.role(), '') <> 'service_role'
     and public.e_amministratore_di(s.company_id) is distinct from true then
    raise exception 'Solo un amministratore scrive nel registro delle ritenute.' using errcode = '42501';
  end if;

  select id, importo, stato into v_esistente from public.ritenute_garanzia where appalto_sal_id = p_sal;
  if v_esistente.id is not null then
    -- Il rendiconto è stato rifatto: finché la ritenuta è ancora trattenuta, l'importo si allinea.
    if v_esistente.stato = 'trattenuta' and coalesce(s.ritenuta, 0) > 0 and v_esistente.importo <> s.ritenuta then
      update public.ritenute_garanzia
         set importo = s.ritenuta, percentuale_applicata = s.ritenuta_pct,
             note = format('Ritenuta del rendiconto n. %s (%s–%s), rifatto il %s', s.numero,
                           to_char(s.periodo_dal, 'DD/MM/YYYY'), to_char(s.periodo_al, 'DD/MM/YYYY'),
                           to_char(current_date, 'DD/MM/YYYY'))
       where id = v_esistente.id;
    end if;
    return v_esistente.id;
  end if;
  if coalesce(s.ritenuta, 0) <= 0 then return null; end if;

  -- Il nome del committente, come lo legge chi apre il registro.
  select coalesce(nullif(btrim(p.business_name), ''),
                  nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''))
    into v_controparte
    from public.profiles p where p.id = s.committente_id;

  -- Svincolo «dopo N mesi dalla fine lavori», se la commessa lo dice; al collaudo resta da fissare.
  select case when o.ritenuta_garanzia->>'svincolo' = 'mesi' and o.work_end_date is not null
              then (o.work_end_date + make_interval(months => coalesce(nullif(o.ritenuta_garanzia->>'mesi', '')::int, 12)))::date
         end,
         o.order_code
    into v_svincolo, v_codice
    from public.orders o where o.id = s.order_id;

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

comment on function public.appalto_sal_ritenuta_nel_registro(uuid) is
  'Scrive nel registro ritenute la ritenuta di un rendiconto al committente uscito dalla bozza. Solo amministratori. 29/11/2026.';

-- Il trigger: quando il rendiconto esce dalla bozza, o quando cambia la sua ritenuta. Non ferma mai
-- il documento: se chi lo manda non può scrivere nel registro, la scheda lo dirà.
create or replace function public.trg_appalto_sal_ritenuta_nel_registro()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.stato = 'bozza' then return new; end if;
  if tg_op = 'UPDATE' and old.stato <> 'bozza' and old.ritenuta = new.ritenuta then return new; end if;
  begin
    perform public.appalto_sal_ritenuta_nel_registro(new.id);
  exception when others then
    raise notice 'Ritenuta del rendiconto % non registrata: %', new.id, sqlerrm;
  end;
  return new;
end;
$$;

revoke all on function public.trg_appalto_sal_ritenuta_nel_registro() from public, anon, authenticated;

drop trigger if exists trg_appalto_sal_ritenuta_nel_registro on public.appalto_sal;
create trigger trg_appalto_sal_ritenuta_nel_registro
  after insert or update of stato, ritenuta on public.appalto_sal
  for each row execute function public.trg_appalto_sal_ritenuta_nel_registro();
