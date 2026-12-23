-- Fotovoltaico, dalla firma alla commessa (23/12/2026). Da applicare a mano, si può rilanciare.
--
-- 1. Rate della commessa come sul documento firmato: con il finanziamento sono l'anticipo (se c'è)
--    e la riga «Finanziamento»; con noleggio o leasing nessuna rata, nemmeno quelle di partenza
--    dell'azienda; in contanti le tranche, e se non fanno 100 la differenza va sull'ultima.
-- 2. Servizi e manodopera portano nella commessa il costo previsto, come gli altri mestieri.
-- 3. La commessa di un'azienda o di un ente porta la ragione sociale.
-- 4. Annullare un preventivo, o registrarne la firma su carta, chiude i link di firma ancora aperti;
--    la firma congiunta rifiuta un preventivo annullato.
-- 5. fv_duplica_progetto: p_come_revisione = false crea un preventivo nuovo, slegato dall'originale.
--    La copia non eredita più i dati della firma su carta.
-- 6. Con il prezzo scritto a mano la commessa vale quel prezzo meno lo sconto applicato, come il documento.
--
-- I corpi delle funzioni in produzione stanno nelle copie interne dell'involucro di sicurezza:
-- si sostituiscono solo i pezzi che cambiano e si riallinea il registro dei lettori di importi.
set local lock_timeout = '3s';

-- ── Le rate del contratto ─────────────────────────────────────────────────────────────────────
create or replace function public.fv_a_canone(q jsonb)
returns boolean language sql immutable set search_path to 'public' as $$
  select coalesce(case when q->>'cliente_tipo' = 'azienda' then nullif(q#>>'{economia_azienda,parametri,modo}', '') end,
    q->>'scenario_finanziamento', '') in ('noleggio', 'leasing')
$$;

create or replace function public.fv_rate_contratto(q jsonb, p_netto numeric, p_lordo numeric)
returns jsonb language plpgsql stable set search_path to 'public' as $$
declare
  modo text := coalesce(case when q->>'cliente_tipo' = 'azienda' then nullif(q#>>'{economia_azienda,parametri,modo}', '') end,
    q->>'scenario_finanziamento', 'rate');
  aziendale boolean := q->>'cliente_tipo' = 'azienda' and nullif(q#>>'{economia_azienda,parametri,modo}', '') is not null;
  piano jsonb := q->'modalita_pagamento';
  tranche jsonb;
  n integer;
  altre numeric;
  ultima numeric;
  pct numeric;
  anticipo numeric;
  finanziato numeric;
  etichetta text := 'Anticipo';
begin
  if coalesce(p_lordo, 0) <= 0 or public.fv_a_canone(q) then return '[]'::jsonb; end if;

  if modo in ('rate', 'zero') and (aziendale
     or (coalesce((q->>'finanziamento_rata_eur')::numeric, 0) > 0 and coalesce((q->>'finanziamento_durata_mesi')::numeric, 0) > 0)
     -- Preventivi vecchi: la rata sta solo nel calcolo, e il documento la stampa da lì.
     or exists (select 1 from public.fv_calcolo_finanziario c
                 where c.progetto_id = (q->>'id')::uuid and c.attivo
                   and coalesce((c.scenario_completo#>>'{finanziamento,rata_mensile}')::numeric, 0) > 0
                   and coalesce((c.scenario_completo#>>'{finanziamento,durata_mesi}')::numeric, 0) > 0)) then
    if aziendale then
      -- Prospetto aziendale: si finanzia l'imponibile meno l'anticipo; l'IVA la paga il cliente.
      pct := least(greatest(coalesce((q#>>'{economia_azienda,parametri,anticipoFinanziamentoPct}')::numeric, 0), 0), 100);
      finanziato := round(p_netto * (1 - pct / 100), 2);
      etichetta := case when pct > 0 and p_lordo > p_netto then 'Anticipo e IVA' when pct > 0 then 'Anticipo' else 'IVA' end;
      anticipo := p_lordo - finanziato;
    else
      -- L'anticipo è all'euro intero, come lo stampa il documento.
      pct := least(greatest(coalesce((piano->>'anticipo_pct')::numeric, 0), 0), 100);
      anticipo := least(p_lordo, round(p_lordo * pct / 100));
      finanziato := p_lordo - anticipo;
    end if;
    return (select coalesce(jsonb_agg(jsonb_build_object(
        'position', posizione - 1, 'label', nome, 'type', tipo, 'amount', importo, 'is_paid', false,
        'trigger_evento', evento, 'trigger_numero', null, 'giorni_preavviso', 7, 'importo_da_misurare', false,
        'termine_giorni', 0, 'termine_fine_mese', false) order by posizione), '[]'::jsonb)
      from (select v.*, row_number() over (order by v.ordine) as posizione
              from (values (1, etichetta, 'deposit', anticipo, 'firma_contratto'),
                           (2, 'Finanziamento', 'financing', finanziato, 'data_fissa')) v(ordine, nome, tipo, importo, evento)
             where v.importo > 0) righe);
  end if;

  -- Tranche che non fanno 100: la differenza va sull'ultima, come nel documento.
  tranche := piano->'tranche';
  if jsonb_typeof(tranche) = 'array' and jsonb_array_length(tranche) > 0 then
    n := jsonb_array_length(tranche);
    begin
      select coalesce(sum(round(coalesce(nullif(x->>'pct', ''), '0')::numeric, 2)) filter (where i < n), 0),
             coalesce(sum(round(coalesce(nullif(x->>'pct', ''), '0')::numeric, 2)) filter (where i = n), 0)
        into altre, ultima from jsonb_array_elements(tranche) with ordinality a(x, i);
      if abs(altre + ultima - 100) > 0.01 and altre < 100 then
        piano := jsonb_set(piano, array['tranche', (n - 1)::text, 'pct'], to_jsonb(100 - altre));
      end if;
    exception when others then null; -- Percentuali illeggibili: decide rate_da_piano_preventivo.
    end;
  end if;
  return public.rate_da_piano_preventivo(piano, p_lordo);
end $$;

-- ── Servizi e manodopera col costo previsto ───────────────────────────────────────────────────
-- p_fasi arriva già pronta (prima i servizi, poi la manodopera, senza le quantità a zero).
create or replace function public.fv_fasi_con_costi(p_fasi jsonb, p_componenti jsonb, p_servizi jsonb, p_ore jsonb, p_netto numeric, p_azienda uuid)
returns jsonb language plpgsql stable set search_path to 'public' as $$
declare
  -- Chi non vede costi o importi crea la commessa come prima, senza questi dati.
  vede_costi boolean := current_user <> 'authenticated' or public.puo_vedere_costi(auth.uid(), p_azienda);
  vede_importi boolean := current_user <> 'authenticated' or public.has_permission_for_company(auth.uid(), 'can_view_order_amounts', p_azienda);
  righe jsonb;
  somma numeric;
  torna boolean;
begin
  select coalesce(jsonb_agg(v order by gruppo, i), '[]') into righe from (
    select 1 as gruppo, i, jsonb_build_object(
        'descrizione', coalesce(nullif(x->>'descrizione', ''), nullif(x->>'tipo', ''), 'Servizio'),
        'unita', null, 'quantita', coalesce((x->>'quantita')::numeric, 1),
        'costo_manodopera', greatest(coalesce((x->>'prezzo_netto')::numeric, 0), 0), 'costo_materiali', 0,
        'importo', round(coalesce((x->>'quantita')::numeric, 1) * coalesce((x->>'prezzo_vendita')::numeric, 0), 2),
        'tariffa_id', null, 'origine_id', x->>'id') as v
      from jsonb_array_elements(p_servizi) with ordinality a(x, i) where coalesce((x->>'quantita')::numeric, 1) > 0
    union all
    select 2, i, jsonb_build_object(
        'descrizione', coalesce(nullif(x->>'descrizione', ''), 'Manodopera'),
        'unita', 'h', 'quantita', (x->>'ore')::numeric,
        'costo_manodopera', greatest(coalesce((x->>'tariffa_oraria_netta')::numeric, 0), 0), 'costo_materiali', 0,
        'importo', round((x->>'ore')::numeric * coalesce((x->>'tariffa_oraria_vendita')::numeric, 0), 2),
        'tariffa_id', x->>'tariffa_id', 'origine_id', x->>'id')
      from jsonb_array_elements(p_ore) with ordinality a(x, i) where coalesce((x->>'ore')::numeric, 0) > 0) r;
  if jsonb_array_length(righe) <> jsonb_array_length(p_fasi) then return p_fasi; end if;

  -- Il venduto della lavorazione si scrive solo se le righe fanno il prezzo del contratto
  -- (con sconto o prezzo fissato a mano non sarebbe più quello).
  select coalesce(sum(round((x->>'quantita')::numeric * coalesce((x->>'prezzo_unitario_vendita')::numeric, 0), 2)), 0) into somma
    from jsonb_array_elements(p_componenti) x where coalesce((x->>'quantita')::numeric, 0) > 0;
  select somma + coalesce(sum((x->>'importo')::numeric), 0) into somma from jsonb_array_elements(righe) x;
  torna := abs(somma - p_netto) < 0.01;

  return (select coalesce(jsonb_agg(f
      || case when vede_importi and torna then jsonb_build_object('importo_venduto', (righe->(i::integer - 1)->>'importo')::numeric) else '{}'::jsonb end
      || case when vede_costi then jsonb_build_object('voci', jsonb_build_array(
           (righe->(i::integer - 1)) || case when vede_importi then '{}'::jsonb else jsonb_build_object('importo', null) end))
         else '{}'::jsonb end order by i), '[]'::jsonb)
    from jsonb_array_elements(p_fasi) with ordinality a(f, i));
end $$;

revoke all on function public.fv_a_canone(jsonb) from public, anon;
revoke all on function public.fv_rate_contratto(jsonb, numeric, numeric) from public, anon;
revoke all on function public.fv_fasi_con_costi(jsonb, jsonb, jsonb, jsonb, numeric, uuid) from public, anon;
grant execute on function public.fv_a_canone(jsonb) to authenticated, service_role;
grant execute on function public.fv_rate_contratto(jsonb, numeric, numeric) to authenticated, service_role;
grant execute on function public.fv_fasi_con_costi(jsonb, jsonb, jsonb, jsonb, numeric, uuid) to authenticated, service_role;

-- ── Aggiorna i corpi e il registro dei lettori di importi ─────────────────────────────────────
do $corpi$
declare
  passo record;
  pezzo jsonb;
  instradamento text;
  suffisso text;
  firma regprocedure;
  firme regprocedure[];
  vecchio text;
  nuovo text;
  lettore text;
  registrato text;
  registro boolean := to_regclass('private.commessa_importi_lettori_verificati') is not null;
begin
  for passo in
    select * from (values
      ('public.converti_modulo_commessa_atomic', '(text,uuid,boolean,boolean,text,uuid[])', '(text,uuid,boolean,boolean,text)', 'fv_rate_contratto', jsonb_build_array(
        jsonb_build_array(
          $a$      then round((q->>'prezzo_vendita_manuale')::numeric,2)$a$,
          $a$      then round((q->>'prezzo_vendita_manuale')::numeric
        - case when coalesce((q->>'sconto_valore')::numeric,0)>0 then coalesce((q->>'sconto_eur_applicato')::numeric,0) else 0 end,2)$a$),
        jsonb_build_array(
          $a$    rate := public.rate_da_piano_preventivo(q->'modalita_pagamento', lordo);$a$,
          $a$    fasi := public.fv_fasi_con_costi(fasi, componenti, servizi, ore, netto, azienda);
    rate := public.fv_rate_contratto(q, netto, lordo);$a$),
        jsonb_build_array(
          $a$    client_name=nullif(trim(concat_ws(' ',q->>'cliente_nome',q->>'cliente_cognome')),''),$a$,
          $a$    client_name=coalesce(case when chiave='fv' and q->>'cliente_tipo' in ('azienda','pa') then nullif(btrim(q->>'cliente_ragione_sociale'),'') end,
      nullif(trim(concat_ws(' ',q->>'cliente_nome',q->>'cliente_cognome')),'')),$a$),
        jsonb_build_array(
          $a$        case when chiave='sr' then 'preventivo' else coalesce(origine,'computo_rst') end,$a$,
          $a$        case when chiave in ('sr','fv') then 'preventivo' else coalesce(origine,'computo_rst') end,$a$))),
      ('public.commessa_avvia', '(uuid)', null, 'fv_a_canone', jsonb_build_array(
        jsonb_build_array(
          $a$  if v_piano is not null and not exists (select 1 from public.order_installments i where i.order_id = p_order_id) then$a$,
          $a$  if v_piano is not null and not exists (select 1 from public.order_installments i where i.order_id = p_order_id)
     -- A noleggio o leasing il cliente paga i canoni alla finanziaria: niente rate della commessa.
     and not exists (select 1 from public.fv_progetti f where f.ordine_id = p_order_id and public.fv_a_canone(to_jsonb(f))) then$a$))),
      ('public.fea_registra_firma_congiunta', '(uuid,text,timestamptz,jsonb)', null, 'fv_annullato_non_si_firma', jsonb_build_array(
        jsonb_build_array(
          $a$  v_prova := jsonb_populate_record(null::public.signature_requests, p_firma);$a$,
          $a$  -- fv_annullato_non_si_firma: il preventivo si blocca prima della richiesta, come fa l'annullo.
  perform 1 from public.fv_progetti p join public.signature_requests r on r.fv_progetto_id = p.id
    where r.id = p_richiesta for update of p;
  if exists (select 1 from public.fv_progetti p join public.signature_requests r on r.fv_progetto_id = p.id
              where r.id = p_richiesta and (coalesce(p.annullato, false) or p.stato = 'annullato' or p.deleted_at is not null)) then
    raise exception 'Questo preventivo è stato annullato dall''impresa e non si può più firmare. Chiedile quello aggiornato.' using errcode = 'PT409';
  end if;

  v_prova := jsonb_populate_record(null::public.signature_requests, p_firma);$a$)))
    ) as v(api, argomenti, argomenti_vecchi, segno, pezzi)
  loop
    firma := coalesce(to_regprocedure(passo.api || passo.argomenti), to_regprocedure(passo.api || passo.argomenti_vecchi));
    if firma is null then raise exception 'Funzione assente: %', passo.api; end if;
    select prosrc into strict instradamento from pg_proc where oid = firma;
    suffisso := substring(instradamento from 'private[.]commercial_rls_rpc_([0-9]+)');
    if suffisso is not null then
      firme := array[
        ('private.commercial_raw_rpc_' || suffisso || passo.argomenti)::regprocedure,
        ('private.commercial_rls_rpc_' || suffisso || passo.argomenti)::regprocedure];
    elsif instradamento like '%commercial_guard_rpc_%' then
      raise exception 'Instradamento non riconosciuto per %', passo.api;
    else
      firme := array[firma];
    end if;

    foreach firma in array firme loop
      select prosrc into strict vecchio from pg_proc where oid = firma;
      if position(passo.segno in vecchio) > 0 then continue; end if;
      nuovo := vecchio;
      for pezzo in select value from jsonb_array_elements(passo.pezzi) loop
        if (length(nuovo) - length(replace(nuovo, pezzo->>0, ''))) <> length(pezzo->>0) then
          raise exception 'Versione inattesa di %: %', firma, left(pezzo->>0, 80);
        end if;
        nuovo := replace(nuovo, pezzo->>0, pezzo->>1);
      end loop;
      -- Il corpo di prima deve essere quello verificato; quello nuovo cambia solo i pezzi qui sopra.
      lettore := null;
      if registro then
        select n.nspname || '.' || p.proname into lettore from pg_proc p join pg_namespace n on n.oid = p.pronamespace where p.oid = firma;
        select body_md5 into registrato from private.commessa_importi_lettori_verificati where funzione = lettore for update;
        if not found or registrato is null then lettore := null;
        elsif registrato is distinct from md5(vecchio) then raise exception 'Il lettore % ha altre modifiche da verificare', lettore;
        end if;
      end if;
      execute replace(pg_get_functiondef(firma), vecchio, nuovo);
      if (select prosrc from pg_proc where oid = firma) is distinct from nuovo then
        raise exception 'Corpo non aggiornato per %', firma;
      end if;
      if lettore is not null then
        update private.commessa_importi_lettori_verificati
           set body_md5 = md5(nuovo), verificato_il = current_date,
               motivo = '20291231350000: prezzo scontato, rate, costi e nome cliente dal preventivo fotovoltaico; nessuna nuova lettura di importi della commessa.'
         where funzione = lettore;
      end if;
    end loop;
  end loop;
  if to_regclass('private.commessa_importi_lettori_scoperti') is not null then
    if exists (select 1 from private.commessa_importi_lettori_scoperti) then
      raise exception 'Restano lettori di importi non verificati';
    end if;
  end if;
end
$corpi$;

-- ── Annullare o firmare su carta chiude i link di firma ancora aperti ─────────────────────────
create or replace function public.fv_chiudi_firme_aperte()
returns trigger language plpgsql security definer set search_path to '' as $$
begin
  update public.signature_requests
     set status = 'cancelled', updated_at = now()
   where fv_progetto_id = new.id and company_id = new.company_id and status in ('pending', 'otp_verified');
  return null;
end $$;
revoke all on function public.fv_chiudi_firme_aperte() from public, anon, authenticated;

drop trigger if exists fv_chiudi_firme_aperte on public.fv_progetti;
create trigger fv_chiudi_firme_aperte
  after update on public.fv_progetti for each row
  when ((new.annullato is true and old.annullato is distinct from true)
     or (new.stato = 'annullato' and old.stato is distinct from 'annullato')
     or (new.firma_modo in ('carta', 'importato') and old.firma_modo is distinct from new.firma_modo))
  execute function public.fv_chiudi_firme_aperte();

-- ── Copia: revisione (come oggi) o preventivo nuovo ───────────────────────────────────────────
-- Una funzione sola: con il vecchio parametro unico la chiamata resta una revisione.
drop function if exists public.fv_duplica_progetto(uuid);
CREATE OR REPLACE FUNCTION public.fv_duplica_progetto(p_progetto_id uuid, p_come_revisione boolean DEFAULT true)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_utente uuid := auth.uid();
  v_src    public.fv_progetti%ROWTYPE;
  v_nuovo  uuid := gen_random_uuid();
BEGIN
  IF v_utente IS NULL OR public.utente_bloccato() OR public.utente_e_cliente_esterno() THEN
    RAISE EXCEPTION 'Non autorizzato' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_src
    FROM public.fv_progetti
   WHERE id = p_progetto_id
     AND deleted_at IS NULL
     AND company_id = public.get_effective_company_id()
     AND public.check_staff_visibility(v_utente, created_by);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Progetto non trovato' USING ERRCODE = 'P0002';
  END IF;

  -- Due duplicazioni insieme non devono prendere lo stesso numero.
  PERFORM pg_advisory_xact_lock(hashtext('fv_numero_progetto_' || v_src.company_id::text));

  INSERT INTO public.fv_progetti
  SELECT (jsonb_populate_record(
    NULL::public.fv_progetti,
    to_jsonb(v_src) || jsonb_build_object(
      'id', v_nuovo,
      'numero', public.fv_genera_numero_progetto(v_src.company_id),
      'stato', 'bozza',
      'versione', CASE WHEN coalesce(p_come_revisione, true) THEN coalesce(v_src.versione, 1) + 1 ELSE 1 END,
      'versione_padre_id', CASE WHEN coalesce(p_come_revisione, true) THEN v_src.id END,
      'created_at', now(),
      'updated_at', now(),
      'created_by', v_utente,
      'ultima_modifica_by', v_utente,
      'updated_by', v_utente,
      'emesso_il', NULL,
      'firmato_il', NULL,
      'firma_modo', NULL,
      'firmato_da', NULL,
      'contratto_firmato', NULL,
      'annullato', false,
      'annullato_il', NULL,
      'annullato_motivo', NULL,
      'pdf_vendita_url', NULL,
      'pdf_tecnico_url', NULL,
      'pdf_mobile_url', NULL,
      'pdf_vendita_con_condizioni', NULL,
      'ordine_id', NULL
    )
  )).*;

  INSERT INTO public.fv_componenti_progetto
        (progetto_id, articolo_id, categoria, descrizione, marca, modello, quantita, unita_misura,
         prezzo_unitario_netto, prezzo_unitario_vendita, margine_pct, potenza_unitaria_w,
         potenza_unitaria_kw, capacita_kwh, garanzia_anni, ordinamento)
  SELECT v_nuovo, articolo_id, categoria, descrizione, marca, modello, quantita, unita_misura,
         prezzo_unitario_netto, prezzo_unitario_vendita, margine_pct, potenza_unitaria_w,
         potenza_unitaria_kw, capacita_kwh, garanzia_anni, ordinamento
    FROM public.fv_componenti_progetto
   WHERE progetto_id = v_src.id;

  INSERT INTO public.fv_manodopera_progetto
        (progetto_id, tariffa_id, descrizione, ore, tariffa_oraria_netta, tariffa_oraria_vendita,
         margine_pct, ordinamento)
  SELECT v_nuovo, tariffa_id, descrizione, ore, tariffa_oraria_netta, tariffa_oraria_vendita,
         margine_pct, ordinamento
    FROM public.fv_manodopera_progetto
   WHERE progetto_id = v_src.id;

  INSERT INTO public.fv_servizi_progetto
        (progetto_id, tipo, descrizione, quantita, prezzo_netto, prezzo_vendita, ordinamento, note_operative)
  SELECT v_nuovo, tipo, descrizione, quantita, prezzo_netto, prezzo_vendita, ordinamento, note_operative
    FROM public.fv_servizi_progetto
   WHERE progetto_id = v_src.id;

  INSERT INTO public.fv_pannelli_layout
        (progetto_id, segment_index, centro_lat, centro_lng, azimuth_deg, tilt_deg, orientamento,
         larghezza_m, altezza_m, produzione_annua_kwh, attivo, origine)
  SELECT v_nuovo, segment_index, centro_lat, centro_lng, azimuth_deg, tilt_deg, orientamento,
         larghezza_m, altezza_m, produzione_annua_kwh, attivo, origine
    FROM public.fv_pannelli_layout
   WHERE progetto_id = v_src.id;

  INSERT INTO public.fv_calcolo_finanziario
  SELECT (jsonb_populate_record(
    NULL::public.fv_calcolo_finanziario,
    to_jsonb(c) || jsonb_build_object('id', gen_random_uuid(), 'progetto_id', v_nuovo, 'created_at', now())
  )).*
    FROM public.fv_calcolo_finanziario c
   WHERE c.progetto_id = v_src.id
     AND c.attivo;

  RETURN v_nuovo;
END;
$function$;
REVOKE ALL ON FUNCTION public.fv_duplica_progetto(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fv_duplica_progetto(uuid, boolean) TO authenticated, service_role;

notify pgrst, 'reload schema';
