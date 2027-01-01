-- 20300214090000_affida_righe_e_origine_sal.sql
--
-- IN ATTESA: non è applicata. Va applicata PRIMA di pubblicare il codice che la usa
-- (finestra «Assegna lavorazioni» e «Prepara SAL per la ditta»). Senza, l'app lo dice e non scrive.
--
-- 1. affida_righe: più righe, più ditte, quantità e prezzo per riga, tutto o niente.
--    affida_voci SOMMA alla quota in bozza della stessa ditta: se la risposta si perde e l'utente
--    ripete, 35 m² diventano 70 (riprodotto in dev/multi-subappaltatori/affidaRighe.test.mjs).
--    Qui ogni riga porta quanto era già affidato quando l'utente l'ha vista: se nel frattempo è
--    cambiato si rifiuta con il nuovo residuo; se è lo stesso invio già riuscito si risponde
--    «gia_registrata» senza scrivere. Nessuna tabella nuova: scrivono affida_voci e affidamento_modifica.
-- 2. sal_subappaltatori.origine e creato_da: chi ha preparato il SAL e da dove viene. I SAL già
--    registrati restano senza origine: non si inventa.
-- 3. sal_sub_prepara: numero assegnato dal server sotto lock del contratto, origine dichiarata.
--
-- SECURITY INVOKER di proposito: i wrapper commerciali scelgono da soli la copia con o senza
-- regole di riga, e chiamarli da una funzione del proprietario le scavalcherebbe.
--
-- Ripristino: in fondo al file.

begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.affida_righe(p_order uuid, p_righe jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_azienda uuid;
  r record;
  g record;
  v_quota record;
  v_n int;
  v_ripetute int := 0;
begin
  select o.company_id into v_azienda from public.orders o where o.id = p_order and o.deleted_at is null;
  if v_azienda is null
     or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', v_azienda), false)
     or not coalesce(public.puo_vedere_costi(auth.uid(), v_azienda), false) then
    raise exception using errcode = '42501', message = 'Per affidare le voci servono i permessi sulle commesse e sui costi.';
  end if;
  if p_righe is null or jsonb_typeof(p_righe) <> 'array' or jsonb_array_length(p_righe) not between 1 and 300 then
    raise exception using errcode = '22023', message = 'Scegli da 1 a 300 righe da assegnare.';
  end if;

  -- Due conferme sulla stessa commessa passano una alla volta.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('affida_righe:' || p_order::text, 0));

  for r in select * from public.affida_righe_lette(p_righe) loop
    if r.voce_id is null or r.subappaltatore_id is null or r.quantita is null or r.quantita <= 0
       or r.quantita <> round(r.quantita, 3) or r.gia_affidata is null or r.gia_ditta is null
       or (r.prezzo is not null and (r.prezzo < 0 or r.prezzo <> round(r.prezzo, 2)))
       or r.comprende not in ('posa', 'fornitura_e_posa') then
      raise exception using errcode = '22023', message = 'Una riga non è completa: controlla ditta, quantità e prezzo.',
        detail = jsonb_build_object('voce_id', r.voce_id, 'attivita', r.attivita)::text;
    end if;
  end loop;
  select count(*) into v_n from public.affida_righe_lette(p_righe);
  if v_n <> (select count(distinct (l.voce_id, l.subappaltatore_id, lower(l.attivita))) from public.affida_righe_lette(p_righe) l) then
    raise exception using errcode = '22023', message = 'La stessa ditta compare due volte sulla stessa voce: unisci le quantità.';
  end if;

  -- È lo stesso invio, già riuscito? Ogni riga deve trovarsi esattamente nello stato che avrebbe lasciato.
  for r in select l.*, t.richiesta from public.affida_righe_lette(p_righe) l
           join (select x.voce_id, lower(x.attivita) as att, sum(x.quantita) as richiesta
                   from public.affida_righe_lette(p_righe) x group by 1, 2) t
             on t.voce_id = l.voce_id and t.att = lower(l.attivita) loop
    if exists (select 1 from public.subappalto_affidamenti a
                where a.order_id = p_order and a.voce_id = r.voce_id and a.subappaltatore_id = r.subappaltatore_id
                  and lower(a.attivita) = lower(r.attivita) and a.stato = 'bozza'
                  and a.quantita = r.gia_ditta + r.quantita and a.comprende = r.comprende
                  and a.prezzo_unitario is not distinct from r.prezzo)
       and (select coalesce(sum(a.quantita), 0) from public.subappalto_affidamenti a
             where a.voce_id = r.voce_id and lower(a.attivita) = lower(r.attivita)) = r.gia_affidata + r.richiesta then
      v_ripetute := v_ripetute + 1;
    end if;
  end loop;
  if v_ripetute = v_n then
    return jsonb_build_object('affidate', v_n, 'gia_registrata', true);
  end if;

  -- Il residuo è ancora quello che l'utente ha visto, e basta per tutte le ditte insieme.
  for g in
    select k.*, v.quantita as totale, v.descrizione,
           (select coalesce(sum(a.quantita), 0) from public.subappalto_affidamenti a
             where a.voce_id = k.voce_id and lower(a.attivita) = k.att) as gia
      from (select l.voce_id, lower(l.attivita) as att, min(l.attivita) as attivita, sum(l.quantita) as richiesta,
                   min(l.gia_affidata) as vista, max(l.gia_affidata) as vista_max
              from public.affida_righe_lette(p_righe) l
             group by l.voce_id, lower(l.attivita)) k
      left join public.order_work_phase_voci v on v.id = k.voce_id and v.order_id = p_order
     order by k.voce_id
  loop
    if g.totale is null then
      raise exception using errcode = '22023', message = 'Una voce non è di questa commessa.',
        detail = jsonb_build_object('voce_id', g.voce_id)::text;
    end if;
    if g.vista <> g.gia or g.vista_max <> g.gia then
      raise exception using errcode = '40001',
        message = format('«%s»: nel frattempo le assegnazioni sono cambiate. Ora restano %s.', left(g.descrizione, 80),
                         public.quantita_testo(greatest(g.totale - g.gia, 0))),
        detail = jsonb_build_object('voce_id', g.voce_id, 'attivita', g.attivita, 'residuo', greatest(g.totale - g.gia, 0))::text;
    end if;
    if g.richiesta > g.totale - g.gia then
      raise exception using errcode = '23514',
        message = format('«%s»: restano %s da affidare, non %s.', left(g.descrizione, 80),
                         public.quantita_testo(greatest(g.totale - g.gia, 0)), public.quantita_testo(g.richiesta)),
        detail = jsonb_build_object('voce_id', g.voce_id, 'attivita', g.attivita, 'residuo', greatest(g.totale - g.gia, 0))::text;
    end if;
  end loop;

  for r in select * from public.affida_righe_lette(p_righe) l order by l.voce_id, l.subappaltatore_id loop
    -- Una quota in bozza ha un prezzo solo: sommarci metri a un altro prezzo cambierebbe anche i vecchi.
    select a.quantita, a.prezzo_unitario, a.comprende into v_quota from public.subappalto_affidamenti a
     where a.voce_id = r.voce_id and a.subappaltatore_id = r.subappaltatore_id
       and lower(a.attivita) = lower(r.attivita) and a.stato = 'bozza';
    if found and (v_quota.prezzo_unitario is distinct from r.prezzo or v_quota.comprende <> r.comprende) then
      raise exception using errcode = '23514',
        message = 'Questa ditta ha già una quota in bozza sulla voce con un altro prezzo: aggiorna quella quota, oppure usa lo stesso prezzo.',
        detail = jsonb_build_object('voce_id', r.voce_id, 'attivita', r.attivita, 'subappaltatore_id', r.subappaltatore_id)::text;
    end if;
    perform public.affida_voci(p_order, r.subappaltatore_id,
      jsonb_build_array(jsonb_build_object('voce_id', r.voce_id, 'quantita', r.quantita, 'attivita', r.attivita)), r.comprende);
    select a.id, a.prezzo_unitario into v_quota from public.subappalto_affidamenti a
     where a.voce_id = r.voce_id and a.subappaltatore_id = r.subappaltatore_id
       and lower(a.attivita) = lower(r.attivita) and a.stato = 'bozza';
    -- Il prezzo confermato è quello scritto nella riga, non quello che il listino propone in quel momento.
    if v_quota.prezzo_unitario is distinct from r.prezzo then
      perform public.affidamento_modifica(v_quota.id, null, r.prezzo, null, r.prezzo is null);
    end if;
  end loop;

  return jsonb_build_object('affidate', v_n, 'gia_registrata', false);
end;
$$;

-- Lettura delle righe in un punto solo: stessi nomi, stessi tipi, attività normalizzata.
create or replace function public.affida_righe_lette(p_righe jsonb)
returns table(voce_id uuid, subappaltatore_id uuid, quantita numeric, prezzo numeric, comprende text, attivita text, gia_affidata numeric, gia_ditta numeric)
language sql
immutable
security invoker
set search_path = ''
as $$
  select nullif(e->>'voce_id', '')::uuid, nullif(e->>'subappaltatore_id', '')::uuid,
         nullif(e->>'quantita', '')::numeric, nullif(e->>'prezzo', '')::numeric,
         coalesce(nullif(e->>'comprende', ''), 'posa'),
         trim(regexp_replace(coalesce(e->>'attivita', ''), '\s+', ' ', 'g')),
         nullif(e->>'gia_affidata', '')::numeric, nullif(e->>'gia_ditta', '')::numeric
    from jsonb_array_elements(p_righe) e;
$$;

revoke all on function public.affida_righe(uuid, jsonb) from public, anon;
revoke all on function public.affida_righe_lette(jsonb) from public, anon;
grant execute on function public.affida_righe(uuid, jsonb) to authenticated, service_role;
grant execute on function public.affida_righe_lette(jsonb) to authenticated, service_role;
comment on function public.affida_righe(uuid, jsonb) is
  'Assegna più righe a più ditte, tutto o niente. Rifiuta se il residuo visto non è più quello; un invio ripetuto non raddoppia.';

-- ── SAL: da dove viene e chi l'ha scritto ────────────────────────────────────
alter table public.sal_subappaltatori add column if not exists origine text;
alter table public.sal_subappaltatori add column if not exists creato_da uuid;
alter table public.sal_subappaltatori drop constraint if exists sal_sub_origine_valida;
alter table public.sal_subappaltatori add constraint sal_sub_origine_valida
  check (origine is null or origine in ('ricevuto_dalla_ditta', 'preparato_impresa', 'da_misure'));
comment on column public.sal_subappaltatori.origine is
  'Chi ha redatto il SAL. Vuoto: registrato prima che si chiedesse (o da una versione vecchia dell''app).';
comment on column public.sal_subappaltatori.creato_da is 'L''utente dell''impresa che ha registrato il SAL: non è una firma della ditta.';

create or replace function public.sal_sub_origine() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    new.creato_da := auth.uid();
    if exists (select 1 from public.subappalto_quadri_lavori q where q.contratto_id = new.contratto_id) then
      new.origine := 'da_misure';
    else
      new.origine := nullif(current_setting('eic.sal_origine', true), '');
    end if;
  else
    -- Origine e autore non si riscrivono.
    new.origine := old.origine;
    new.creato_da := old.creato_da;
  end if;
  return new;
end $$;
revoke all on function public.sal_sub_origine() from public, anon, authenticated;
drop trigger if exists sal_sub_origine on public.sal_subappaltatori;
create trigger sal_sub_origine before insert or update of origine, creato_da on public.sal_subappaltatori
  for each row execute function public.sal_sub_origine();

create or replace function public.sal_sub_prepara(
  p_company uuid, p_contratto uuid, p_id uuid, p_data date, p_lordo numeric, p_ritenuta numeric,
  p_origine text, p_stato text default 'ricevuto', p_numero integer default null, p_note text default null)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare v_numero integer; v_origine text; v jsonb;
begin
  if p_origine is null or p_origine not in ('ricevuto_dalla_ditta', 'preparato_impresa') then
    raise exception using errcode = '22023', message = 'Indica se il SAL l''ha mandato la ditta o lo prepari tu.';
  end if;
  -- Stesso lock di sal_sub_registra_con_garanzia: due SAL insieme prendono due numeri diversi.
  perform 1 from public.contratti_subappalto c where c.id = p_contratto and c.company_id = p_company for update;
  select s.numero_sal, s.origine into v_numero, v_origine from public.sal_subappaltatori s where s.id = p_id and s.contratto_id = p_contratto;
  if found then
    if v_origine is distinct from p_origine or (p_numero is not null and p_numero <> v_numero) then
      raise exception using errcode = '23505', message = 'Richiesta già usata con dati diversi: rileggi i SAL prima di riprovare';
    end if;
  else
    v_numero := p_numero;
    if v_numero is null then
      select coalesce(max(s.numero_sal), 0) + 1 into v_numero from public.sal_subappaltatori s where s.contratto_id = p_contratto;
    end if;
  end if;
  perform pg_catalog.set_config('eic.sal_origine', p_origine, true);
  v := public.sal_sub_registra_con_garanzia(p_company, p_contratto, p_id, v_numero, p_data, p_lordo, p_ritenuta, p_stato, p_note);
  perform pg_catalog.set_config('eic.sal_origine', '', true);
  return v || jsonb_build_object('numero_sal', v_numero);
end $$;
revoke all on function public.sal_sub_prepara(uuid, uuid, uuid, date, numeric, numeric, text, text, integer, text) from public, anon;
grant execute on function public.sal_sub_prepara(uuid, uuid, uuid, date, numeric, numeric, text, text, integer, text) to authenticated, service_role;

commit;

-- Ripristino (prima si torna alla versione precedente dell'app):
--   drop function if exists public.sal_sub_prepara(uuid, uuid, uuid, date, numeric, numeric, text, text, integer, text);
--   drop trigger if exists sal_sub_origine on public.sal_subappaltatori;
--   drop function if exists public.sal_sub_origine();
--   drop function if exists public.affida_righe(uuid, jsonb);
--   drop function if exists public.affida_righe_lette(jsonb);
-- Le colonne origine e creato_da si lasciano: sono vuote o dicono il vero, e toglierle perderebbe la provenienza.
