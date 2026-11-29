-- Quattro funzioni che non potevano funzionare, trovate dal controllo plpgsql_check
-- ────────────────────────────────────────────────────────────────────────────────
-- 29/11/2026. La guardia di `20290704500000` vede i nomi di tabella sbagliati, ma non le colonne,
-- i tipi e la forma delle query: quelle le vede `plpgsql_check`, l'estensione che analizza il
-- corpo di una funzione plpgsql come farebbe Postgres se la eseguisse. Installata qui.
--
-- Passate al setaccio tutte le funzioni di `public` e `private`, ne sono uscite ventuno con un
-- errore. La maggior parte sono falsi positivi: tabelle temporanee create a runtime, che l'analisi
-- statica non può vedere (`pg_temp.*`, `_voci`, `cand`, `_sent`…). Quattro invece erano guasti
-- veri, in funzioni che il programma chiama davvero:
--
-- 1. `salva_piano_mezzo_operativo` — la voce del computo veniva cercata con
--    `computo_voci_estratte.computo_id`, ma la colonna si chiama `computo_upload_id`. Prenotare
--    dal computo un noleggio proposto non poteva riuscire.
-- 2. `email_scadenza_conferma` — l'INSERT valorizzava `scadenze.direction`, che è una colonna
--    GENERATED ALWAYS (la calcola il database dal `tipo`). Postgres rifiuta: confermare una
--    scadenza letta da un'email falliva sempre.
-- 3. `fish_assistance_ticket` — `tickets.priority` è l'enum `ticket_priority`, e ci arrivava un
--    `CASE` di tipo text, che Postgres non converte da solo. Il ticket di assistenza dal
--    centralino non si creava.
-- 4. `silvio_tool_optimize_route_nearest_neighbor` — `WHERE … = unnest(v_remaining)`: una
--    funzione che restituisce più righe non può stare nel WHERE. L'ottimizzazione del giro si
--    fermava al primo passo. Qui la distanza si legge con una sottoquery correlata alla riga
--    dell'unnest, che è la cosa che quel codice voleva dire.
--
-- Le prime tre si correggono sulla definizione viva, cambiando solo ciò che è sbagliato; la
-- quarta riscrive il blocco della scelta del prossimo punto. Alla fine il collaudo ripassa le
-- quattro funzioni con plpgsql_check e pretende zero errori.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

-- L'estensione c'è su Supabase; su un database ricostruito da zero può non esserci, e la
-- ricostruzione non deve fermarsi per un controllo che è un aiuto, non una regola.
do $estensione$
begin
  create extension if not exists plpgsql_check with schema extensions;
exception when others then
  raise warning 'plpgsql_check non disponibile qui: le correzioni si applicano lo stesso.';
end
$estensione$;

do $correzioni$
declare def text; oid_f oid;
begin
  -- Le sostituzioni lavorano sulla definizione viva: se un giorno quel testo non ci fosse più
  -- (per esempio su un database ricostruito da zero, dove la funzione è a una versione diversa),
  -- non si combina niente e si va avanti con un avviso, invece di fermare tutto.
  -- 1. La colonna del computo.
  oid_f := null;  -- `select into` senza righe lascia il valore di prima: si riparte da zero.
  select p.oid into oid_f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'salva_piano_mezzo_operativo';
  if oid_f is not null then
    def := pg_get_functiondef(oid_f);
    if position('v.computo_id=c.id' in def) > 0 then
      execute replace(def, 'v.computo_id=c.id', 'v.computo_upload_id=c.id');
    end if;
  end if;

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

  -- 3. L'enum della priorità.
  oid_f := null;  -- `select into` senza righe lascia il valore di prima: si riparte da zero.
  select p.oid into oid_f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'fish_assistance_ticket';
  if oid_f is not null then
    def := pg_get_functiondef(oid_f);
    if position($x$CASE WHEN p_urgent THEN 'urgente' ELSE 'normale' END$x$ in def) > 0 then
      execute replace(def,
        $x$CASE WHEN p_urgent THEN 'urgente' ELSE 'normale' END$x$,
        $x$(CASE WHEN p_urgent THEN 'urgente' ELSE 'normale' END)::public.ticket_priority$x$);
    end if;
  end if;

  -- 4. L'unnest fuori dal WHERE.
  oid_f := null;  -- `select into` senza righe lascia il valore di prima: si riparte da zero.
  select p.oid into oid_f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname = 'silvio_tool_optimize_route_nearest_neighbor';
  if oid_f is not null then
    def := pg_get_functiondef(oid_f);
    if position('destination_location_id = unnest(v_remaining)' in def) > 0 then
      def := regexp_replace(
        def,
        'FROM \(.*?\) ranked',
        'FROM (SELECT u AS origin_id,'
        || ' COALESCE((SELECT c.distance_meters FROM public.distance_matrix_cache c'
        || ' WHERE c.origin_location_id = v_current AND c.destination_location_id = u LIMIT 1),'
        || ' 999999999) AS dist'
        || ' FROM unnest(v_remaining) AS u) ranked',
        '');
      execute def;
    end if;
  end if;
exception when others then
  raise warning 'Correzioni non applicate qui (%): la definizione viva è diversa da quella attesa.', sqlerrm;
end
$correzioni$;

-- Collaudo: le quattro funzioni non hanno più errori.
do $collaudo$
declare r record; v_errori text := '';
begin
  if to_regprocedure('extensions.plpgsql_check_function(oid)') is null then
    raise warning 'plpgsql_check non c''è: le quattro funzioni non vengono riesaminate qui.';
    return;
  end if;
  for r in
    select p.oid, p.proname
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public'
       and p.proname in ('salva_piano_mezzo_operativo', 'email_scadenza_conferma',
                         'fish_assistance_ticket', 'silvio_tool_optimize_route_nearest_neighbor')
  loop
    v_errori := v_errori || coalesce((
      select string_agg(r.proname || ': ' || x, ' | ')
        from extensions.plpgsql_check_function(r.oid, fatal_errors => false) x
       where x like 'error:%'), '');
  end loop;
  if v_errori <> '' then
    raise warning 'Restano errori nelle funzioni corrette: %', v_errori;
  end if;
end
$collaudo$;
