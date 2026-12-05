-- Focused reconstruction from exact checked-in historical patches; no business calls/data.
-- source: 20290704600000_quattro_funzioni_che_non_potevano_funzionare.sql; exact email fragment
DO $email_history$ DECLARE oid_f oid;def text;BEGIN
  -- 2. La colonna generata non si scrive.
  oid_f := null;  -- `select into` senza righe lascia il valore di prima: si riparte da zero.
  select p.oid into oid_f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'email_scadenza_conferma';
  if oid_f is not null then
    def := pg_get_functiondef(oid_f);
    if position('company_id, tipo, direction, description' in def) > 0 then
      def := replace(def, 'company_id, tipo, direction, description', 'company_id, tipo, description');
      def := replace(def, 'VALUES (v_company, v_tipo, v_b.direzione, COALESCE', 'VALUES (v_company, v_tipo, COALESCE');
      execute def;
    end if;
  end if;

END $email_history$;

-- source: 20280926044500_scadenze_e_incassi_col_permesso.sql


-- 3. Le funzioni di scadenze e incassi controllano il permesso -----------------------
create or replace function pg_temp.aggiungi_controllo(p_firma text, p_segno text, p_ancora text, p_aggiunta text)
 returns void
 language plpgsql
as $function$
declare
  v_def text := pg_catalog.pg_get_functiondef(p_firma::pg_catalog.regprocedure);
  v_volte integer;
begin
  if position(p_segno in v_def) > 0 then
    return;  -- già applicata
  end if;
  if p_firma='public.mark_scadenza_paid(uuid,numeric,text,date,text,text)' and strpos(v_def,'assert_company_access')=0 and strpos(v_def,E'    RETURN json_build_object(''error'', ''Scadenza non trovata'');\n  END IF;\n')>0 then
    p_ancora:=E'    RETURN json_build_object(''error'', ''Scadenza non trovata'');\n  END IF;\n';
    p_aggiunta:=E'  PERFORM public.assert_company_access(v_scadenza.company_id);\n'||p_aggiunta;
  end if;
  -- Recovered definitions differ only in SQL keyword casing at this anchor.
  if strpos(v_def,p_ancora)=0 and strpos(lower(v_def),lower(p_ancora))>0 then
    p_ancora:=substr(v_def,strpos(lower(v_def),lower(p_ancora)),length(p_ancora));
  end if;
  v_volte := (length(v_def) - length(replace(v_def, p_ancora, ''))) / length(p_ancora);
  if v_volte <> 1 then
    raise exception '%: punto di aggancio trovato % volte invece di una', p_firma, v_volte;
  end if;
  execute replace(v_def, p_ancora, p_ancora || p_aggiunta);
end;
$function$;


select pg_temp.aggiungi_controllo(
  'public.email_scadenza_conferma(uuid)', 'puo_gestire_scadenze(',
  E'  IF v_b.id IS NULL THEN RAISE EXCEPTION ''bozza_not_found''; END IF;\n',
  E'  IF auth.uid() IS NOT NULL AND NOT public.puo_gestire_scadenze(v_company) THEN\n'
  || E'    RAISE EXCEPTION ''Non hai il permesso di aggiungere scadenze.'' USING ERRCODE = ''42501'';\n'
  || E'  END IF;\n');

-- source: 20281019260000_decimo_controllo.sql


create or replace function pg_temp.correggi(p_firma text, p_cerca text, p_metti text, p_atteso text)
returns void language plpgsql as $$
declare v_def text; v_nuova text;
begin
  v_def := pg_get_functiondef(p_firma::regprocedure);
  if position(p_atteso in v_def) > 0 then return; end if;
  v_nuova := regexp_replace(v_def, p_cerca, p_metti);
  if position(p_atteso in v_nuova) = 0 then
    raise exception 'Correzione non applicata a %: il testo della funzione è diverso da quello atteso', p_firma;
  end if;
  execute v_nuova;
end $$;


select pg_temp.correggi('public.conferma_carico_ddt(uuid,uuid)',
  $re$set stato = 'confermato', confirmed_by = v_utente, confirmed_at = now\(\), movimento_created = true$re$,
  $to$set stato = 'confermato', confirmed_by = v_utente, confirmed_at = now(), movimento_created = true,
         da_abbinare = v_da_abbinare$to$,
  'movimento_created = true,
         da_abbinare = v_da_abbinare');


-- Più righe dell'ordine per una riga di bolla: un solo articolo caricato, con la somma.
select pg_temp.correggi('public.conferma_carico_ddt(uuid,uuid)',
  $re$(  v_mancante numeric; v_completo boolean; v_testo_mancante text; v_data date;)$re$,
  $to$\1
  v_tot_riga numeric := 0;$to$,
  'v_tot_riga numeric := 0;');

select pg_temp.correggi('public.conferma_carico_ddt(uuid,uuid)',
  $re$        v_caricati := v_caricati \|\| jsonb_build_object\('articolo', v_art_nome, 'quantita', v_registrata::int\);\n        v_qta := v_qta - v_registrata;\n      end loop;$re$,
  $to$        v_tot_riga := v_tot_riga + v_registrata;
        v_qta := v_qta - v_registrata;
      end loop;
      if v_tot_riga > 0 then
        v_caricati := v_caricati || jsonb_build_object('articolo', v_art_nome, 'quantita', v_tot_riga::int);
      end if;$to$,
  'v_tot_riga := v_tot_riga + v_registrata;');

select pg_temp.correggi('public.conferma_carico_ddt(uuid,uuid)',
  $re$    if v_c\.purchase_order_id is not null then\n(?:      --[^\n]*\n)*      while v_qta > 0 loop$re$,
  $to$    if v_c.purchase_order_id is not null then
      v_tot_riga := 0;
      while v_qta > 0 loop$to$,
  $at$      v_tot_riga := 0;
      while v_qta > 0 loop$at$);


-- Economia
--  6. Widget: «Top clienti» e fatturato per cliente in ordine di valore (prima 10/20 clienti a
--     caso); fatturato per settimana o giorno e aggregazioni diverse dalla somma tolti dal
--     catalogo: la funzione non li calcolava e i grafici restavano vuoti o sbagliati.
--  7. Silvio (KPI azienda, andamento del mese, migliori clienti, riepilogo commesse): commesse nel
--     cestino escluse e valore con le varianti approvate, dalla vista commesse_valore_pattuito;
--     il «da incassare» viene dalle rate (rate_da_incassare), non dal vecchio campo del saldo.
-- 6 ────────────────────────────────────────────────────────────────────────────────────────
create or replace function pg_temp.correggi_g(p_firma text, p_cerca text, p_metti text, p_atteso text)
returns void language plpgsql as $$
declare v_def text; v_nuova text;
begin
  v_def := pg_get_functiondef(p_firma::regprocedure);
  if position(p_atteso in v_def) > 0 then return; end if;
  v_nuova := regexp_replace(v_def, p_cerca, p_metti, 'g');
  if position(p_atteso in v_nuova) = 0 then
    raise exception 'Correzione non applicata a %: il testo della funzione è diverso da quello atteso', p_firma;
  end if;
  execute v_nuova;
end $$;

-- source: 20281019270000_undicesimo_controllo.sql


create or replace function pg_temp.correggi(p_firma text, p_cerca text, p_metti text, p_atteso text)
returns void language plpgsql as $$
declare v_def text; v_nuova text;
begin
  v_def := pg_get_functiondef(p_firma::regprocedure);
  if position(p_atteso in v_def) > 0 then return; end if;
  v_nuova := regexp_replace(v_def, p_cerca, p_metti);
  if position(p_atteso in v_nuova) = 0 then
    raise exception 'Correzione non applicata a %: il testo della funzione è diverso da quello atteso', p_firma;
  end if;
  execute v_nuova;
end $$;


select pg_temp.correggi('public.conferma_carico_ddt(uuid,uuid)',
  $re$and i\.quantity - coalesce\(i\.quantity_received, 0\) > 0(\s+and \(oi\.stock_item_id = v_art_id)$re$,
  $to$and i.quantity - coalesce(i.quantity_received, 0) >= 1\1$to$,
  'and i.quantity - coalesce(i.quantity_received, 0) >= 1');


create or replace function pg_temp.correggi_g(p_firma text, p_cerca text, p_metti text, p_atteso text)
returns void language plpgsql as $$
declare v_def text; v_nuova text;
begin
  v_def := pg_get_functiondef(p_firma::regprocedure);
  if position(p_atteso in v_def) > 0 then return; end if;
  v_nuova := regexp_replace(v_def, p_cerca, p_metti, 'g');
  if position(p_atteso in v_nuova) = 0 then
    raise exception 'Correzione non applicata a %: il testo della funzione è diverso da quello atteso', p_firma;
  end if;
  execute v_nuova;
end $$;

-- source: 20281019300000_tredicesimo_controllo.sql


create or replace function pg_temp.sostituisci(p_firma text, p_vecchio text, p_nuovo text)
returns void language plpgsql as $$
declare v_def text;
begin
  v_def := pg_get_functiondef(p_firma::regprocedure);
  if position(p_nuovo in v_def) > 0 then return; end if;
  if position(p_vecchio in v_def) = 0 then
    raise exception 'Testo non trovato in %: %', p_firma, left(p_vecchio, 80);
  end if;
  execute replace(v_def, p_vecchio, p_nuovo);
end $$;


-- 2 ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sostituisci('public.conferma_carico_ddt(uuid,uuid)',
  $v$  if auth.uid() is not null and not public.user_can_access_company(v_c.company_id) then$v$,
  $n$  if auth.uid() is not null and (not public.user_can_access_company(v_c.company_id)
       or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_c.company_id), false)) then$n$);

-- source: 20281019350000_quindicesimo_controllo_accessi.sql


create or replace function pg_temp.sostituisci(p_firma text, p_vecchio text, p_nuovo text)
returns void language plpgsql as $$
declare v_def text;
begin
  v_def := pg_get_functiondef(p_firma::regprocedure);
  if position(p_nuovo in v_def) > 0 then return; end if;
  if position(p_vecchio in v_def) = 0 then
    raise exception 'Testo non trovato in %: %', p_firma, left(p_vecchio, 80);
  end if;
  execute replace(v_def, p_vecchio, p_nuovo);
end $$;


-- 3 ────────────────────────────────────────────────────────────────────────────────────────
select pg_temp.sostituisci('public.conferma_carico_ddt(uuid,uuid)',
  $v$  if auth.uid() is not null and (not public.user_can_access_company(v_c.company_id)
       or not coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_warehouse', v_c.company_id), false)) then$v$,
  $n$  if auth.uid() is not null and not public.user_can_access_company(v_c.company_id) then
    raise exception 'Non autorizzato' using errcode = '42501';
  end if;
  -- il permesso del magazzino di chi conferma, anche quando chiama il servizio (WhatsApp)
  if not coalesce(public.has_permission_for_company(v_utente, 'can_edit_warehouse', v_c.company_id), false) then$n$);

-- source: 20281029220000_conferma_carico_trova_la_bolla_che_ce_gia.sql


do $migrazione$
declare
  v_def text;
  v_vecchio text;
  v_nuovo text;
  v_def_nuova text;
begin
  v_def := pg_get_functiondef('public.conferma_carico_ddt'::regproc);

  v_vecchio := $vecchio$    select id into v_ricezione from public.ddt_ricezione
     where purchase_order_id = v_c.purchase_order_id
       and numero_ddt = coalesce(v_c.ddt_numero, 's.n.')
     limit 1;
    if v_ricezione is null then
      insert into public.ddt_ricezione (company_id, purchase_order_id, numero_ddt, data_ricezione, stato, source, created_by, note)
      values (v_c.company_id, v_c.purchase_order_id, coalesce(v_c.ddt_numero, 's.n.'),
              v_data, 'ricevuto',
              case when v_c.email_id is null then 'whatsapp' else 'manual' end,
              v_utente, 'Da DDT confermato')
      returning id into v_ricezione;
    end if;$vecchio$;

  v_nuovo := $nuovo$    -- La stessa bolla puo' essere gia' nel sistema anche SENZA questo ordine:
    -- dal 29/10/2026 l'ufficio puo' caricarne una senza ODA. Si cerca per
    -- numero dentro l'azienda, preferendo quella dell'ordine, e ci si attacca.
    select id into v_ricezione from public.ddt_ricezione
     where company_id = v_c.company_id
       and upper(btrim(numero_ddt)) = upper(btrim(coalesce(v_c.ddt_numero, 's.n.')))
       and (purchase_order_id = v_c.purchase_order_id or purchase_order_id is null)
     order by case when purchase_order_id = v_c.purchase_order_id then 0 else 1 end,
              created_at
     limit 1;
    if v_ricezione is not null then
      -- se la bolla trovata non aveva l'ordine, adesso lo si aggancia
      update public.ddt_ricezione
         set purchase_order_id = coalesce(purchase_order_id, v_c.purchase_order_id)
       where id = v_ricezione;
    end if;
    if v_ricezione is null then
      begin
        insert into public.ddt_ricezione (company_id, purchase_order_id, numero_ddt, data_ricezione, stato, source, created_by, note)
        values (v_c.company_id, v_c.purchase_order_id, coalesce(v_c.ddt_numero, 's.n.'),
                v_data, 'ricevuto',
                case when v_c.email_id is null then 'whatsapp' else 'manual' end,
                v_utente, 'Da DDT confermato')
        returning id into v_ricezione;
      exception when unique_violation then
        -- Una bolla dello stesso fornitore ha gia' questo numero: ci si attacca
        -- invece di far fallire tutta la conferma del carico.
        select id into v_ricezione from public.ddt_ricezione
         where company_id = v_c.company_id
           and upper(btrim(numero_ddt)) = upper(btrim(coalesce(v_c.ddt_numero, 's.n.')))
         order by created_at
         limit 1;
      end;
    end if;$nuovo$;

  if position(v_vecchio in v_def) = 0 then
    if position('order by case when purchase_order_id = v_c.purchase_order_id' in v_def) > 0 then
      raise notice 'conferma_carico_ddt: correzione gia applicata, niente da fare';
      return;
    end if;
    raise exception 'conferma_carico_ddt: il blocco da sostituire non e piu quello atteso. Rileggere la funzione prima di rifare la correzione.';
  end if;

  v_def_nuova := replace(v_def, v_vecchio, v_nuovo);
  if v_def_nuova = v_def then
    raise exception 'conferma_carico_ddt: sostituzione non avvenuta';
  end if;
  execute v_def_nuova;
end $migrazione$;


-- Controllo: la funzione nuova deve cercare la bolla anche fuori dall'ordine.
do $$
begin
  if position('purchase_order_id is null' in pg_get_functiondef('public.conferma_carico_ddt'::regproc)) = 0 then
    raise exception 'conferma_carico_ddt: la correzione non e nel corpo della funzione';
  end if;
end $$;

-- source: 20290104110000_su_misura_mai_in_giacenza.sql


create or replace function pg_temp.arrivo_correggi(p_nome text, p_vecchio text, p_nuovo text)
 returns void
 language plpgsql
as $function$
declare
  v_def text;
  v_volte int;
begin
  select pg_get_functiondef(p.oid) into strict v_def
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = p_nome;
  if position(p_nuovo in v_def) > 0 then
    return;
  end if;
  if p_nome='receive_from_oda_via_scans' and position(p_vecchio in v_def)=0 and p_vecchio='      -- CAP (P1c):' then
    p_nuovo:=replace(p_nuovo,p_vecchio,'      SELECT tracking_mode INTO v_tracking');
    p_vecchio:='      SELECT tracking_mode INTO v_tracking';
  end if;
  v_volte := (length(v_def) - length(replace(v_def, p_vecchio, ''))) / length(p_vecchio);
  if v_volte <> 1 then
    raise exception '%: il punto da correggere compare % volte', p_nome, v_volte;
  end if;
  execute replace(v_def, p_vecchio, p_nuovo);
end;
$function$;


-- 5. Email letta dall'AI e WhatsApp dell'ufficio: la riga resta da abbinare, col motivo giusto.
select pg_temp.arrivo_correggi('conferma_carico_ddt',
$v$    v_art_id := null;
    if v_codice is not null then$v$,
$n$    if v_c.purchase_order_id is not null and exists (
         select 1 from public.purchase_order_items i
          where i.purchase_order_id = v_c.purchase_order_id
            and public.riga_e_su_misura(i.order_item_id)
            and ((v_codice is not null and lower(btrim(coalesce(i.sku, ''))) = lower(v_codice))
                 or lower(btrim(coalesce(i.description, ''))) = lower(coalesce(v_descr, '')))) then
      v_da_abbinare := v_da_abbinare || jsonb_build_object(
        'descrizione', v_descr, 'codice', v_codice, 'quantita', v_qta,
        'motivo', 'su misura: va al cantiere e si spunta posizione per posizione');
      continue;
    end if;

    v_art_id := null;
    if v_codice is not null then$n$);


select pg_temp.arrivo_correggi('conferma_carico_ddt',
$v$           and i.quantity - coalesce(i.quantity_received, 0) >= 1
$v$,
$n$           and i.quantity - coalesce(i.quantity_received, 0) >= 1
           and not public.riga_e_su_misura(i.order_item_id)
$n$);

-- source: 20290430141000_riferimenti_certi_ddt_tesoreria.sql


create or replace function pg_temp.tes_inserisci_riferimenti(p_def text, p_prima text, p_dopo text)
returns text language plpgsql as $$
begin
  if position(p_prima in p_def) = 0 then
    raise exception 'Il punto di applicazione della precedenza dei riferimenti è cambiato: %', left(p_prima, 100);
  end if;
  return replace(p_def, p_prima, p_dopo);
end $$;


do $patch$
declare
  d text := pg_get_functiondef('public.conferma_carico_ddt(uuid,uuid)'::regprocedure);
begin
  if position('Verifica il fornitore e rigenera la bozza del carico' in d)>0 then return; end if;
  d := pg_temp.tes_inserisci_riferimenti(d,
    $old$     where po.id = v_c.purchase_order_id and po.company_id = v_c.company_id;
    if not found then
      return jsonb_build_object('ok', false, 'errore', 'Ordine collegato non trovato in questa azienda.');$old$,
    $new$     where po.id = v_c.purchase_order_id and po.company_id = v_c.company_id
       and po.supplier_id = v_c.fornitore_match_id and po.status in ('inviato','confermato','parziale','ricevuto');
    if not found then
      return jsonb_build_object('ok', false, 'errore', 'Ordine non compatibile con il carico. Verifica il fornitore e rigenera la bozza del carico.');$new$);
  execute d;
end $patch$;

-- source:20280926094500_senza_azienda_non_vuol_dire_tutte.sql
-- Same catalog replacement, restricted to the four reconstructed functions.
DO $seq$ DECLARE f record;v_def text;BEGIN
FOR f IN SELECT oid FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname IN('sequenza_approva_attiva','sequenza_enroll','sequenza_esecuzione_stato','sequenza_invio_conferma')LOOP
v_def:=pg_get_functiondef(f.oid);
EXECUTE regexp_replace(v_def,'(\S+) <> public\.(get_my_company_id|get_effective_company_id)\(\)','\1 IS DISTINCT FROM public.\2()');
END LOOP;END $seq$;
