-- Chi non vede i costi riapre Lavorazioni, materiali e ordini (22/12/2026).
--
-- Due guasti sulle viste «senza prezzi», che l'app usa al posto delle tabelle per chi non ha «Costi».
--
-- 1. Colonne mancanti. La pagina Lavorazioni chiede `ce_contratto_id` (dal 21/12) e
--    `ddt_riga_origine_id`, il controllo ordini della bolla chiede `destinazioni_previste`: le viste
--    non le avevano, la lettura rispondeva 400 e la pagina diceva «Impossibile caricare le lavorazioni».
--    Lo stesso in Materiali, che chiede `prezzo_da_definire`: «Articoli non caricati». Qui entrano
--    tutte le colonne che mancavano: importi e sconti vuoti, il resto com'è. In fondo c'è il controllo.
-- 2. Righe vuote. 20290801124900 ha riacceso `security_invoker` su ogni vista che legge una tabella
--    commerciale, comprese quattro di queste (articoli, personale, ditte, ordini). Con i diritti di chi
--    legge, `costi_solo_con_permesso` nasconde le righe proprio a chi la vista deve servire: era il
--    guasto già corretto da 20290331090000.
--
-- Le quattro viste tornano ai diritti del proprietario, ma quello che 20290801124900 voleva garantire
-- resta: le regole restrittive della tabella (accesso ristretto alle commesse, righe del personale) sono
-- scritte nella WHERE, coi controlli stessi delle regole. Resta fuori solo quella sui costi, perché la
-- vista i costi li dà già vuoti. Le condizioni di prima restano identiche. Nessuna riga scritta.
set local lock_timeout = '3s';
set local statement_timeout = '60s';
set local search_path = public, pg_catalog;

do $viste$
declare
  r record; col text; voce text; mancanti text; corpo text; colonne text; condizione text; origine text; taglio int; aggiunte text;
begin
  for r in select * from (values
    ('order_items', 'order_items', array['ddt_riga_origine_id', 'prezzo_da_definire', '-preparazione_prezzo'],
      'private.order_items_antenato_visibile(order_items.order_id, order_items.survey_id, order_items.section_id)'),
    ('order_external_teams', 'order_external_teams', array['ce_contratto_id', '-cost_preventivo_manuale'],
      'public.commercial_ancestor_access(null::uuid, to_jsonb(order_external_teams.*))'),
    ('order_employees', 'order_employees', array[]::text[],
      'public.commercial_ancestor_access(null::uuid, to_jsonb(order_employees.*)) and coalesce((private.office_order_rights(order_employees.order_id) ->> ''personal'')::boolean, false)'),
    ('purchase_orders', 'x', array['-order_discount_type', '-order_discount_value', '-creation_request_id',
      '-creation_fingerprint', '-source_document_sha256'],
      'public.commercial_ancestor_access(x.company_id, to_jsonb(x.*))'),
    ('purchase_order_items', 'x', array['destinazioni_previste', 'discount_excluded', '-discount_fixed',
      '-global_discount_amount'], null)
  ) as v(tabella, nome, nuove, protezione)
  loop
    corpo := rtrim(btrim(pg_get_viewdef(format('public.%I', r.tabella || '_senza_prezzi')::regclass, true)), ';');
    origine := E'\n   FROM ' || r.tabella || case when r.nome = r.tabella then '' else ' ' || r.nome end || E'\n  WHERE ';
    taglio := strpos(corpo, origine);
    if taglio = 0 then -- alcune versioni ripetono il nome come alias
      origine := E'\n   FROM ' || r.tabella || ' ' || r.nome || E'\n  WHERE ';
      taglio := strpos(corpo, origine);
    end if;
    if taglio = 0 then raise exception 'Vista % diversa dal previsto', r.tabella || '_senza_prezzi'; end if;
    colonne := left(corpo, taglio - 1);
    condizione := substr(corpo, taglio + length(origine));

    aggiunte := '';
    foreach voce in array r.nuove loop
      -- Il meno davanti: la colonna c'è, ma vuota.
      col := ltrim(voce, '-');
      if not exists (select 1 from pg_attribute where attrelid = format('public.%I', r.tabella || '_senza_prezzi')::regclass
                      and attname = col and not attisdropped) then
        aggiunte := aggiunte || case when voce = col then format(E',\n    %I.%I', r.nome, col)
          else format(E',\n    NULL::%s AS %I', (select format_type(atttypid, atttypmod) from pg_attribute
            where attrelid = format('public.%I', r.tabella)::regclass and attname = col), col) end;
      end if;
    end loop;

    if r.protezione is not null and strpos(condizione, split_part(split_part(r.protezione, '(', 1), '.', 2)) = 0 then
      condizione := '(' || condizione || E')\n  AND ' || r.protezione;
    end if;

    execute format('create or replace view public.%I with (security_barrier = true, security_invoker = false) as %s%s%s%s',
      r.tabella || '_senza_prezzi', colonne, aggiunte, origine, condizione);
  end loop;

  select string_agg(c.relname || '.' || a.attname, ', ') into mancanti
    from pg_class c join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace
     and c.relname in ('order_items', 'order_external_teams', 'order_employees', 'purchase_orders',
                       'purchase_order_items', 'supplier_rfq_quotes', 'supplier_rfq_suppliers')
     and not exists (select 1 from pg_attribute v
       where v.attrelid = format('public.%I', c.relname || '_senza_prezzi')::regclass and v.attname = a.attname and not v.attisdropped);
  if mancanti is not null then raise exception 'Colonne assenti dalle viste senza prezzi: %', mancanti; end if;
end
$viste$;
