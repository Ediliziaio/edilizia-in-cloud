-- Registrazione automatica delle fatture ricevute, solo quando non c'è niente da decidere.
-- Lotto 7 di docs/automazioni-acquisti.md (30/11/2026).
--
-- Perché: su Impresa Vulcano 41 fatture per 123.925,61 € non erano mai state «registrate»
-- (due IMBERTI LEGNAMI del 31/12/2025 per 69.300 € ferme in «letta» da undici mesi). Il
-- pagamento di una fattura non registrata entra comunque nello scadenzario (quarto blocco di
-- scadenzario_fonti, 30/11), ma il COSTO no: contabilità, commessa e controllo di gestione
-- restano indietro. Registrare è sempre stato un gesto a mano: se nessuno lo fa, nessuno lo vede.
--
-- Cosa fa questa migrazione: un giro che chiama contabilizza_fattura_ricevuta da sé, SOLO sulle
-- fatture dove ogni dato è già determinato — fornitore riconosciuto dalla P.IVA o dal codice
-- fiscale (mai dal nome), conto di costo dichiarato (del fornitore o il suo tipo: niente ripiego
-- su «materiali»), commessa certa (ordine scelto da una persona, o la catena confermata) oppure
-- nessuna commessa con il fornitore dichiarato di spese generali, nessuna anomalia, nessuna
-- verifica in attesa, importi che tornano. Tutto il resto resta a mano, com'è oggi.
--
-- Spenta per tutte le aziende (registrazione_automatica_fatture = false): la accende il titolare
-- dopo aver guardato l'anteprima (fatture_registrazione_anteprima), che dice quante fatture
-- passerebbero il controllo e, per le altre, il motivo del no.
--
-- La via di ritorno: fattura_registrazione_disfa cancella il costo, riporta la fattura a «letta»
-- e annulla la traccia col motivo. Da lì in avanti il giro non la rifà più (una regola non
-- contraddice una persona). Funziona identica su una registrazione fatta a mano.
--
-- Niente bonifica dentro la migrazione: non registra nessuna fattura. Il recupero dello storico
-- si fa a lotti, con fatture_registra_automatiche, quando il titolare dice di sì.

set local lock_timeout = '3s';
set local statement_timeout = '120s';

-- ---------------------------------------------------------------------------
-- 1. L'interruttore per azienda, sullo stampo di collegamento_automatico.
-- ---------------------------------------------------------------------------

alter table public.company_governance_settings
  add column if not exists registrazione_automatica_fatture boolean not null default false;
comment on column public.company_governance_settings.registrazione_automatica_fatture is
  'Se true, le fatture ricevute dove ogni dato è già determinato si registrano da sole (contabilizza_fattura_ricevuta). Spento di base: registrare è sempre a mano.';

-- Si legge solo lato server, come azienda_collegamento_automatico: false a chi non vede l'azienda,
-- così una lettura da fuori non può accendere niente.
create or replace function public.azienda_registrazione_automatica(p_company uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select g.registrazione_automatica_fatture from public.company_governance_settings g
                    where g.company_id = p_company), false)
     and (coalesce(auth.jwt() ->> 'role', '') = 'service_role' or auth.uid() is null
          or public.user_can_access_company(p_company))
$$;
revoke all on function public.azienda_registrazione_automatica(uuid) from public, anon;
grant execute on function public.azienda_registrazione_automatica(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. «Costo generale» dichiarato per un fornitore.
-- Sta dove sta già il conto scelto da una persona (Impostazioni → Conti di costo → Conto
-- predefinito per fornitore): una fattura senza commessa si registra da sé solo se per quel
-- fornitore è scritto che i suoi costi sono spese generali. Senza la dichiarazione la fattura
-- senza commessa resta a mano: nessun costo finisce «da nessuna parte» per difetto.
-- ---------------------------------------------------------------------------

alter table public.fornitori_conti_costo
  add column if not exists costo_generale boolean not null default false;
comment on column public.fornitori_conti_costo.costo_generale is
  'Dichiarato da una persona: i costi di questo fornitore sono spese generali, non vanno su una commessa. Serve alla registrazione automatica per le fatture senza commessa.';

-- ---------------------------------------------------------------------------
-- 3. La riga di costo dice chi l'ha fatta e perché.
-- ---------------------------------------------------------------------------

alter table public.company_costs
  add column if not exists registrata_dal_sistema boolean not null default false,
  add column if not exists registrazione_motivo text;
comment on column public.company_costs.registrata_dal_sistema is
  'true se la riga l''ha creata la registrazione automatica delle fatture ricevute, non una persona.';
comment on column public.company_costs.registrazione_motivo is
  'Perché il sistema ha registrato da sé: «fornitore riconosciuto da P.IVA 01234567890, conto del fornitore «Materiali edili», commessa dall''ordine ODA-2026-0039».';

-- ---------------------------------------------------------------------------
-- 4. Il giudizio: questa fattura si può registrare da sola?
-- Non scrive niente. Restituisce certa = true/false, i motivi del no (uno per controllo, così
-- l'anteprima li può raggruppare) e, se è certa, la frase che finisce sulla riga di costo.
-- ---------------------------------------------------------------------------

create or replace function public.fattura_registrazione_valuta(p_fattura uuid)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  f            record;
  v_motivi     text[] := '{}';
  v_piva       text;
  v_cf         text;
  v_forn       uuid;
  v_n_forn     integer := 0;
  v_forn_nome  text;
  v_forn_tipo  text;
  v_conto      text;
  v_conto_desc text;
  v_generale   boolean := false;
  v_order      uuid;
  v_dest       text;
  v_commessa   text;      -- la frase sulla commessa
  v_oda        text;
  v_oda_forte  boolean;
  v_n_catena   integer;
  v_regola     text;
  v_imponibile numeric;
begin
  select * into f from public.fatture_ricevute where id = p_fattura;
  if not found then
    return jsonb_build_object('trovata', false, 'certa', false,
                              'motivi_no', jsonb_build_array('fattura non trovata'));
  end if;
  -- Lo stesso permesso di chi registra a mano: il giudizio non dice niente a chi non lo vedrebbe.
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and not public.puo_registrare_costi(f.company_id) then
    raise exception 'Non puoi vedere le registrazioni dei costi di questa azienda.' using errcode = '42501';
  end if;

  -- 4.1 Già fatta, o fuori strada: non è un «no», è che non c'è niente da fare.
  if f.stato = 'contabilizzata' and f.company_cost_id is not null then
    return jsonb_build_object('trovata', true, 'certa', false, 'gia_registrata', true,
                              'motivi_no', jsonb_build_array('già registrata'));
  end if;
  if f.stato = 'rifiutata' then
    v_motivi := array_append(v_motivi, 'fattura rifiutata');
  end if;

  -- 4.2 Documenti con una strada loro: note di credito (riducono il debito di un'altra fattura,
  -- e la fattura da stornare la scegli tu) e autofatture (reverse charge, estero, omaggi).
  if public.e_nota_credito_ricevuta(f.tipo_documento) then
    v_motivi := array_append(v_motivi, 'nota di credito: la colleghi tu alla fattura che storna');
  end if;
  if public.e_autofattura_ricevuta(f.tipo_documento) then
    v_motivi := array_append(v_motivi, 'autofattura: ha una strada sua');
  end if;
  if f.contratto_subappalto_id is not null or f.sal_subappaltatore_id is not null then
    v_motivi := array_append(v_motivi, 'fattura di subappalto: passa dal suo contratto e dal SAL');
  end if;

  -- 4.3 Importi presenti e coerenti. Lo stesso imponibile che userebbe contabilizza_fattura_ricevuta.
  v_imponibile := abs(coalesce(f.imponibile_totale,
                               case when f.totale_documento is not null and f.iva_totale is not null
                                    then f.totale_documento - f.iva_totale end));
  if v_imponibile is null or v_imponibile <= 0 then
    v_motivi := array_append(v_motivi, 'senza imponibile: il costo sarebbe zero');
  elsif f.imponibile_totale is not null and f.iva_totale is not null and f.totale_documento is not null
        and abs(abs(f.imponibile_totale) + abs(f.iva_totale) - abs(f.totale_documento)) > 0.01 then
    v_motivi := array_append(v_motivi, 'imponibile, IVA e totale non tornano');
  end if;

  -- 4.4 Il fornitore, riconosciuto dalla P.IVA o dal codice fiscale. Mai dal nome: due «Rossi
  -- Costruzioni» sono due aziende diverse, e il nome in fattura è scritto come capita.
  v_piva := public.partner_tax_key(f.cedente_piva);
  v_cf   := public.partner_tax_key(f.cedente_cf);
  if coalesce(v_piva, '') = '' and coalesce(v_cf, '') = '' then
    v_motivi := array_append(v_motivi, 'la fattura non porta né P.IVA né codice fiscale');
  else
    select count(*), min(s.id::text)::uuid into v_n_forn, v_forn
      from public.suppliers s
     where s.company_id = f.company_id
       and ((v_piva <> '' and public.partner_tax_key(s.vat_number) = v_piva)
         or (v_cf   <> '' and public.partner_tax_key(s.fiscal_code) = v_cf))
       and not (v_piva <> '' and coalesce(public.partner_tax_key(s.vat_number), '') <> ''
                and public.partner_tax_key(s.vat_number) <> v_piva)
       and not (v_cf <> '' and coalesce(public.partner_tax_key(s.fiscal_code), '') <> ''
                and public.partner_tax_key(s.fiscal_code) <> v_cf);
    if v_n_forn = 0 then
      v_forn := null;
      v_motivi := array_append(v_motivi, 'fornitore non in rubrica: la P.IVA o il codice fiscale della fattura non corrispondono a nessuno');
    elsif v_n_forn > 1 then
      v_forn := null;
      v_motivi := array_append(v_motivi, 'più fornitori con gli stessi identificativi: scegli tu quale');
    elsif f.fornitore_id is not null and f.fornitore_id <> v_forn then
      v_motivi := array_append(v_motivi, 'il fornitore collegato a mano non è quello della P.IVA della fattura');
      v_forn := null;
    end if;
  end if;

  if v_forn is not null then
    select nullif(btrim(s.name), ''), nullif(btrim(s.tipo), '') into v_forn_nome, v_forn_tipo
      from public.suppliers s where s.id = v_forn;
  end if;

  -- 4.5 Il conto di costo. Determinato = scelto da una persona sulla fattura («manuale»), o il
  -- conto predefinito del fornitore, o il tipo del fornitore. Non basta la categoria indovinata
  -- dall'AI, e soprattutto non va bene il ripiego su «materiali», che fa risultare merce i noli
  -- e i subappalti.
  if v_forn is not null then
    v_conto := private.conto_costo_del_fornitore(f.company_id, v_forn);
    select fc.costo_generale into v_generale
      from public.fornitori_conti_costo fc
     where fc.company_id = f.company_id and fc.fornitore_id = v_forn;
    v_generale := coalesce(v_generale, false);
  end if;
  if f.conto_costo_origine in ('fornitore', 'manuale') and nullif(btrim(f.categoria_ai), '') is not null then
    v_conto_desc := 'conto ' || case f.conto_costo_origine when 'manuale' then 'scelto a mano' else 'del fornitore' end
                    || ' «' || btrim(f.categoria_ai) || '»';
  elsif v_conto is not null then
    v_conto_desc := 'conto del fornitore «' || v_conto || '»';
  elsif v_forn_tipo is not null then
    v_conto_desc := 'conto dal tipo del fornitore «' || v_forn_tipo || '»';
  elsif v_forn is not null then
    v_motivi := array_append(v_motivi, 'nessun conto per questo fornitore: il costo cadrebbe su «materiali»');
  end if;

  -- 4.6 La commessa. Certa in tre modi, e in nessun altro:
  --   a) l'ordine d'acquisto, se è una persona ad averlo scelto o se la traccia è stata verificata
  --      (l'aggancio per solo importo uguale non identifica: vedi docs/automazioni-acquisti.md §6);
  --   b) la catena, con il collegamento fattura → commessa già confermato (stato collegato o oltre);
  --   c) nessuna commessa, e per quel fornitore è dichiarato «costo generale».
  if exists (select 1 from public.fattura_ricevuta_ordini q where q.fattura_id = f.id) then
    v_motivi := array_append(v_motivi, 'fattura divisa fra più ordini: la registri tu');
  elsif f.purchase_order_id is not null then
    select po.order_id, po.oda_number into v_order, v_oda
      from public.purchase_orders po where po.id = f.purchase_order_id and po.company_id = f.company_id;
    v_oda_forte := coalesce(f.aggancio_oda_manuale, false)
                   or exists (select 1 from public.acquisti_collegamenti x
                               where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
                                 and x.a_tipo = 'ordine' and x.a_id = f.purchase_order_id
                                 and (x.stato in ('verificato', 'approvato_pagamento', 'pagato')
                                      or (x.stato = 'collegato' and x.regola not like 'oda_importo%')));
    if not v_oda_forte then
      v_motivi := array_append(v_motivi, 'ordine agganciato solo perché l''importo coincide: conferma l''ordine e la commessa è certa');
    elsif v_order is null then
      v_motivi := array_append(v_motivi, 'l''ordine ' || coalesce(v_oda, 'collegato') || ' non è di nessuna commessa');
    else
      v_dest := 'commessa';
      v_commessa := 'commessa dall''ordine ' || coalesce(v_oda, 'collegato');
    end if;
  else
    select count(distinct x.a_id), min(x.a_id::text)::uuid, min(x.regola)
      into v_n_catena, v_order, v_regola
      from public.acquisti_collegamenti x
     where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
       and x.a_tipo = 'commessa' and x.stato in ('collegato', 'verificato', 'approvato_pagamento', 'pagato');
    if v_n_catena > 1 then
      v_order := null;
      v_motivi := array_append(v_motivi, 'più commesse collegate a questa fattura: la ripartizione la decidi tu');
    elsif v_n_catena = 1 then
      v_dest := 'commessa';
      v_commessa := 'commessa dalla catena (' || v_regola || ')';
      -- Il percorso, se c'è: «DDT 1068 → ordine ODA-2026-0039». Elementi che non sono oggetti o
      -- non hanno «testo» si ignorano: la frase non deve mai far fallire il giudizio.
      v_commessa := v_commessa || coalesce(
        (select ' — ' || string_agg(e->>'testo', ' → ')
           from public.acquisti_collegamenti x
           cross join lateral jsonb_array_elements(case when jsonb_typeof(x.percorso) = 'array'
                                                        then x.percorso else '[]'::jsonb end) e
          where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
            and x.a_tipo = 'commessa' and x.a_id = v_order
            and jsonb_typeof(e) = 'object' and e->>'testo' is not null), '');
    else
      v_order := null;
      if exists (select 1 from public.acquisti_collegamenti x
                  where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
                    and x.a_tipo = 'commessa' and x.stato = 'proposto')
         or f.order_id_suggerito is not null then
        v_motivi := array_append(v_motivi, 'la commessa è soltanto proposta: confermala e la fattura si registra da sé');
      elsif v_generale then
        v_dest := 'generale';
        v_commessa := 'nessuna commessa: per questo fornitore i costi sono dichiarati spese generali';
      elsif v_forn is not null then
        v_motivi := array_append(v_motivi, 'nessuna commessa, e per questo fornitore non è dichiarato che i costi sono spese generali');
      end if;
    end if;
  end if;

  -- 4.7 Anomalie e verifiche in attesa: se qualcuno ha segnato che c'è da guardare, si guarda.
  if jsonb_array_length(coalesce(f.anomalie_rilevate, '[]'::jsonb)) > 0 then
    v_motivi := array_append(v_motivi, 'anomalie da guardare: ' || jsonb_array_length(f.anomalie_rilevate));
  end if;
  if f.verifica_manuale = 'da_verificare' then
    v_motivi := array_append(v_motivi, 'verifica manuale in attesa');
  end if;

  -- 4.8 Una persona aveva disfatto questa registrazione: non si rifà da sola.
  if exists (select 1 from public.acquisti_collegamenti x
              where x.company_id = f.company_id and x.da_tipo = 'fattura_ricevuta' and x.da_id = f.id
                and x.regola = 'registrazione_automatica' and x.stato in ('annullato', 'rifiutato')) then
    v_motivi := array_append(v_motivi, 'una persona aveva disfatto questa registrazione: non si rifà da sola');
  end if;

  return jsonb_build_object(
    'trovata', true,
    'fattura_id', f.id,
    'company_id', f.company_id,
    'numero', f.numero_fattura,
    'data', f.data_fattura,
    'cedente', f.cedente_ragione_sociale,
    'imponibile', v_imponibile,
    'certa', cardinality(v_motivi) = 0,
    'motivi_no', to_jsonb(v_motivi),
    'fornitore_id', v_forn,
    'conto', v_conto_desc,
    'order_id', v_order,
    'destinazione', v_dest,
    'motivo', case when cardinality(v_motivi) = 0 then concat_ws(', ',
        'fornitore riconosciuto da ' || case when coalesce(v_piva, '') <> '' then 'P.IVA ' || v_piva else 'codice fiscale ' || v_cf end
          || coalesce(' (' || v_forn_nome || ')', ''),
        v_conto_desc,
        v_commessa) end);
end $$;
revoke all on function public.fattura_registrazione_valuta(uuid) from public, anon;
grant execute on function public.fattura_registrazione_valuta(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. L'anteprima: quante fatture passerebbero il controllo e, per le altre, il motivo del no.
-- È quella che il titolare guarda prima di accendere l'interruttore. Non scrive niente.
-- Guarda le fatture non ancora registrate, dalla più vecchia (le dimenticate contano più delle
-- nuove), fino a p_limite; dice quante ha guardato e quante sono restate fuori dal conteggio.
-- ---------------------------------------------------------------------------

create or replace function public.fatture_registrazione_anteprima(p_company uuid, p_limite integer default 2000)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_limite integer := greatest(1, least(coalesce(p_limite, 2000), 20000));
  v_giudizi jsonb;
  v_tot    integer := 0;
  v_certe  integer := 0;
  v_importo numeric := 0;
  v_motivi jsonb;
  v_esempi jsonb;
  v_resto  integer;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and not public.puo_registrare_costi(p_company) then
    raise exception 'Non puoi vedere le registrazioni dei costi di questa azienda.' using errcode = '42501';
  end if;

  -- Un giudizio per fattura non registrata, tutto in memoria: la funzione è di sola lettura
  -- (PostgREST esegue le STABLE in una transazione read only, dove una temporanea non si crea).
  select coalesce(jsonb_agg(g), '[]'::jsonb) into v_giudizi
    from (select public.fattura_registrazione_valuta(c.id) g
            from (select fr.id from public.fatture_ricevute fr
                   where fr.company_id = p_company
                     and fr.company_cost_id is null
                     and fr.stato is distinct from 'contabilizzata'
                   order by fr.data_fattura nulls last, fr.created_at
                   limit v_limite) c) s
   where coalesce((g->>'gia_registrata')::boolean, false) = false;

  select count(*), count(*) filter (where (g->>'certa')::boolean),
         coalesce(sum((g->>'imponibile')::numeric) filter (where (g->>'certa')::boolean), 0)
    into v_tot, v_certe, v_importo
    from jsonb_array_elements(v_giudizi) g;

  -- Un motivo per riga: una fattura può averne più d'uno, e il titolare vuole sapere quale
  -- ostacolo è il più comune (se è «nessun conto», si dichiarano i conti e il grosso passa).
  select coalesce(jsonb_agg(jsonb_build_object('motivo', m, 'fatture', n, 'importo', round(coalesce(i, 0), 2))
                            order by n desc, m), '[]'::jsonb)
    into v_motivi
    from (select x.m, count(*) n, sum((a.g->>'imponibile')::numeric) i
            from jsonb_array_elements(v_giudizi) a(g)
            cross join lateral jsonb_array_elements_text(a.g->'motivi_no') x(m)
           where not (a.g->>'certa')::boolean
           group by x.m) t;

  select coalesce(jsonb_agg(jsonb_build_object('fattura_id', e.g->>'fattura_id', 'numero', e.g->>'numero',
                                               'data', e.g->>'data', 'cedente', e.g->>'cedente',
                                               'imponibile', (e.g->>'imponibile')::numeric,
                                               'motivo', e.g->>'motivo')), '[]'::jsonb)
    into v_esempi
    from (select a.g from jsonb_array_elements(v_giudizi) a(g)
           where (a.g->>'certa')::boolean
           order by (a.g->>'imponibile')::numeric desc nulls last limit 20) e;

  select greatest(0, count(*) - v_limite) into v_resto
    from public.fatture_ricevute fr
   where fr.company_id = p_company and fr.company_cost_id is null
     and fr.stato is distinct from 'contabilizzata';

  return jsonb_build_object(
    'company_id', p_company,
    'interruttore_acceso', public.azienda_registrazione_automatica(p_company),
    'guardate', v_tot,
    'passerebbero', v_certe,
    'importo_passerebbero', round(v_importo, 2),
    'restano_a_mano', v_tot - v_certe,
    'non_guardate', coalesce(v_resto, 0),
    'motivi_no', v_motivi,
    'esempi_certe', v_esempi);
end $$;
revoke all on function public.fatture_registrazione_anteprima(uuid, integer) from public, anon;
grant execute on function public.fatture_registrazione_anteprima(uuid, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. La registrazione di una fattura, con la traccia.
-- Chiama contabilizza_fattura_ricevuta (la funzione di sempre: un costo registrato dal sistema è
-- identico a uno registrato a mano) e segna sulla riga di costo che l'ha fatto il sistema e perché.
-- ---------------------------------------------------------------------------

create or replace function public.fattura_registra_automatica(p_fattura uuid)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  f        record;
  v_g      jsonb;
  v_esito  jsonb;
  v_costo  uuid;
  v_chiave text;
  v_utente uuid := auth.uid();
begin
  select fr.id, fr.company_id, fr.numero_fattura into f
    from public.fatture_ricevute fr where fr.id = p_fattura for update;
  if not found then return jsonb_build_object('esito', 'saltata', 'motivo', 'fattura non trovata'); end if;
  -- Il giro lo fa il servizio (cron); la stessa funzione la può lanciare una persona col permesso
  -- sui costi, per recuperare lo storico. Chi registra una fattura qualunque usa il pulsante di
  -- sempre: qui si passa solo se la regola dice che non c'è niente da decidere.
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and not public.puo_registrare_costi(f.company_id) then
    raise exception 'Registrare i costi di questa azienda lo fa chi ne ha il permesso.' using errcode = '42501';
  end if;
  if not public.azienda_registrazione_automatica(f.company_id) then
    return jsonb_build_object('esito', 'spenta', 'motivo', 'la registrazione automatica è spenta per questa azienda');
  end if;

  v_g := public.fattura_registrazione_valuta(p_fattura);
  if coalesce((v_g->>'gia_registrata')::boolean, false) then
    return jsonb_build_object('esito', 'saltata', 'motivo', 'già registrata');
  end if;
  if not coalesce((v_g->>'certa')::boolean, false) then
    return jsonb_build_object('esito', 'a_mano', 'motivi', v_g->'motivi_no');
  end if;

  v_esito := public.contabilizza_fattura_ricevuta(p_fattura);
  v_costo := (v_esito->>'company_cost_id')::uuid;
  if v_costo is null then
    return jsonb_build_object('esito', 'saltata', 'motivo', 'contabilizza non ha restituito un costo', 'contabilizza', v_esito);
  end if;

  -- La riga dice che l'ha fatta il sistema e perché. Solo se il costo è nato adesso: un costo che
  -- una persona aveva già creato dall'arrivo della merce resta suo.
  update public.company_costs
     set registrata_dal_sistema = registrata_dal_sistema or (v_esito->>'esito') = 'costo_creato',
         registrazione_motivo = v_g->>'motivo',
         updated_at = now()
   where id = v_costo and company_id = f.company_id;

  -- La traccia: la stessa di tutti gli altri collegamenti, così la misura la conta e una persona
  -- la può annullare. Esito «automatico» e stato «collegato»: la registrazione è avvenuta, non è
  -- una proposta — per questo non passa da acquisti_collegamento_registra, che applicherebbe
  -- l'interruttore del collegamento automatico (un altro interruttore, un'altra decisione).
  v_chiave := f.company_id || '|fattura_ricevuta:' || f.id || '|costo:' || v_costo || '|registrazione_automatica';
  insert into public.acquisti_collegamenti (company_id, da_tipo, da_id, a_tipo, a_id, regola, versione_regola,
                                            esito, prove, stato, autore_tipo, autore_id, autore_processo, importo, chiave)
  values (f.company_id, 'fattura_ricevuta', f.id, 'costo', v_costo, 'registrazione_automatica', 1,
          'automatico',
          jsonb_build_array(
            jsonb_build_object('campo', 'fornitore', 'ruolo', 'identifica', 'esito', 'uguale',
                               'testo', 'fornitore riconosciuto da P.IVA o codice fiscale'),
            jsonb_build_object('campo', 'conto_costo', 'ruolo', 'essenziale', 'esito', 'uguale',
                               'testo', coalesce(v_g->>'conto', 'conto determinato')),
            jsonb_build_object('campo', 'destinazione', 'ruolo', 'essenziale', 'esito', 'uguale',
                               'testo', coalesce(v_g->>'destinazione', 'destinazione certa')),
            jsonb_build_object('campo', 'motivo', 'ruolo', 'conferma', 'esito', 'uguale',
                               'testo', coalesce(v_g->>'motivo', ''))),
          'collegato',
          case when v_utente is null then 'processo' else 'utente' end, v_utente,
          case when v_utente is null
               then coalesce(nullif(current_setting('acquisti.processo', true), ''), 'fattura_registra_automatica') end,
          (v_g->>'imponibile')::numeric, v_chiave)
  on conflict (company_id, chiave) do nothing;

  return jsonb_build_object('esito', 'registrata', 'company_cost_id', v_costo,
                            'contabilizza', v_esito->>'esito', 'motivo', v_g->>'motivo');
end $$;
revoke all on function public.fattura_registra_automatica(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. Il giro, a lotti. Lo lancia il servizio (cron) oppure una persona col permesso sui costi,
-- per recuperare lo storico. Un tetto per giro, e timeout corti: meglio fallire che bloccare.
-- Restituisce una riga per fattura esaminata: così si vede cosa ha fatto e cosa no.
-- ---------------------------------------------------------------------------

create or replace function public.fatture_registra_automatiche(p_company uuid, p_limite integer default 25)
returns table (fattura_id uuid, numero text, esito text, company_cost_id uuid, motivo text)
language plpgsql security definer set search_path = public as $$
declare r record; v_r jsonb; v_limite integer := greatest(1, least(coalesce(p_limite, 25), 500));
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and not public.puo_registrare_costi(p_company) then
    raise exception 'Registrare i costi di questa azienda lo fa chi ne ha il permesso.' using errcode = '42501';
  end if;
  if not public.azienda_registrazione_automatica(p_company) then
    raise exception 'La registrazione automatica è spenta per questa azienda: accendila in Impostazioni → Automazioni.' using errcode = 'P0001';
  end if;
  -- Scrive righe su tabelle grandi (company_costs, rate_fornitori): meglio fallire in fretta
  -- che prendersi un lock e fermare la produzione (note del 5 settembre 2026).
  set local lock_timeout = '3s';
  set local statement_timeout = '120s';

  for r in
    select fr.id, fr.numero_fattura
      from public.fatture_ricevute fr
     where fr.company_id = p_company
       and fr.company_cost_id is null
       and fr.stato is distinct from 'contabilizzata'
       and fr.stato is distinct from 'rifiutata'
       and not public.e_nota_credito_ricevuta(fr.tipo_documento)
       and not public.e_autofattura_ricevuta(fr.tipo_documento)
     order by fr.data_fattura nulls last, fr.created_at
     limit v_limite
  loop
    -- Una fattura che non si può registrare non deve fermare le altre.
    begin
      v_r := public.fattura_registra_automatica(r.id);
    exception when others then
      v_r := jsonb_build_object('esito', 'errore', 'motivo', sqlerrm);
    end;
    fattura_id := r.id; numero := r.numero_fattura;
    esito := v_r->>'esito';
    company_cost_id := (v_r->>'company_cost_id')::uuid;
    motivo := coalesce(v_r->>'motivo',
                       (select string_agg(m, ' · ') from jsonb_array_elements_text(coalesce(v_r->'motivi', '[]'::jsonb)) x(m)));
    return next;
  end loop;
end $$;
revoke all on function public.fatture_registra_automatiche(uuid, integer) from public, anon;
grant execute on function public.fatture_registra_automatiche(uuid, integer) to authenticated, service_role;

-- Il giro di tutte le aziende che l'hanno accesa. Oggi nessuna: è un no-op finché il titolare
-- non accende l'interruttore. Pensato per pg_cron, dentro il database: nessun pg_net, nessuna
-- edge function, quindi non tocca la coda di nessun altro cron.
create or replace function public.fatture_registra_automatiche_giro(p_per_azienda integer default 25)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare a record; v_registrate integer := 0; v_guardate integer := 0; v_aziende integer := 0; n integer; m integer;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' and auth.uid() is not null then
    raise exception 'Il giro di tutte le aziende lo fa il servizio.' using errcode = '42501';
  end if;
  for a in select g.company_id from public.company_governance_settings g
            where g.registrazione_automatica_fatture
            order by g.company_id
  loop
    v_aziende := v_aziende + 1;
    begin
      select count(*), count(*) filter (where x.esito = 'registrata')
        into n, m
        from public.fatture_registra_automatiche(a.company_id, p_per_azienda) x;
      v_guardate := v_guardate + coalesce(n, 0);
      v_registrate := v_registrate + coalesce(m, 0);
    exception when others then
      raise log 'fatture_registra_automatiche_giro %: %', a.company_id, sqlerrm;
    end;
  end loop;
  return jsonb_build_object('aziende', v_aziende, 'guardate', v_guardate, 'registrate', v_registrate);
end $$;
revoke all on function public.fatture_registra_automatiche_giro(integer) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. La via di ritorno. Disfa una registrazione — automatica o fatta a mano, non cambia —
-- riportando la fattura a «letta» e annullando la traccia col motivo. Rifiuta se qualcuno ha già
-- pagato qualcosa su quel costo: lì non si torna indietro da soli.
-- ---------------------------------------------------------------------------

create or replace function public.fattura_registrazione_disfa(p_fattura uuid, p_motivo text)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare f record; v_costo uuid; v_altre integer; v_prima boolean;
begin
  select fr.id, fr.company_id, fr.company_cost_id, fr.stato, fr.created_at into f
    from public.fatture_ricevute fr where fr.id = p_fattura for update;
  if not found then raise exception 'Fattura non trovata.' using errcode = 'P0002'; end if;
  if not public.puo_registrare_costi(f.company_id) then
    raise exception 'Disfare una registrazione lo fa chi registra i costi.' using errcode = '42501';
  end if;
  if btrim(coalesce(p_motivo, '')) = '' then
    raise exception 'Scrivi perché la disfi: resta nella storia del collegamento.' using errcode = '22023';
  end if;
  v_costo := f.company_cost_id;
  if v_costo is null then
    return jsonb_build_object('esito', 'niente_da_disfare', 'motivo', 'questa fattura non ha un costo registrato');
  end if;

  -- Il costo era già lì prima che la fattura arrivasse: l'ha creato l'arrivo della merce, e
  -- contabilizzare l'ha solo aggiornato (esito «costo_aggiornato»). Cancellarlo butterebbe via il
  -- lavoro di una persona: si scollega la fattura dall'ordine, non si cancella il costo.
  select c.created_at < f.created_at - interval '1 second' into v_prima
    from public.company_costs c where c.id = v_costo;
  if coalesce(v_prima, false) then
    raise exception 'Questo costo esisteva prima della fattura (l''ha creato l''arrivo della merce): contabilizzare l''ha solo aggiornato. Sistemalo dai costi dell''ordine.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.company_costs c where c.id = v_costo and coalesce(c.is_paid, false)) then
    raise exception 'Il costo è segnato pagato: togli prima il pagamento.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.rate_fornitori r
              where r.company_cost_id = v_costo and (r.stato = 'pagata' or r.pagata_il is not null)) then
    raise exception 'Una rata di questo costo è già pagata: togli prima il pagamento.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.prima_nota_entries p where p.cost_id = v_costo)
     or exists (select 1 from public.effetti_pagamento e where e.company_cost_id = v_costo) then
    raise exception 'Su questo costo c''è già un movimento registrato: sistemalo prima.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.note_credito_storni s where s.company_cost_id = v_costo) then
    raise exception 'Una nota di credito ha già ridotto questo costo: sistemala prima.' using errcode = 'P0001';
  end if;
  select count(*) into v_altre from public.fatture_ricevute fr
   where fr.company_cost_id = v_costo and fr.id <> f.id;
  if v_altre > 0 then
    raise exception 'Il costo è di più fatture: non si disfa da qui.' using errcode = 'P0001';
  end if;

  -- La traccia prima: annullata da una persona, col motivo. Dopo, il giro non la rifà più.
  perform set_config('acquisti.motivo', p_motivo, true);
  update public.acquisti_collegamenti
     set stato = 'annullato', updated_at = now()
   where company_id = f.company_id and da_tipo = 'fattura_ricevuta' and da_id = f.id
     and regola = 'registrazione_automatica' and stato not in ('annullato', 'rifiutato');

  update public.fatture_ricevute
     set stato = case when stato = 'contabilizzata' then 'letta' else stato end,
         company_cost_id = null,
         note_interne = concat_ws(E'\n', note_interne,
                                  'Registrazione disfatta il ' || to_char(now(), 'DD/MM/YYYY') || ': ' || p_motivo),
         updated_at = now()
   where id = f.id;

  delete from public.company_costs where id = v_costo and company_id = f.company_id;

  return jsonb_build_object('esito', 'disfatta', 'company_cost_id', v_costo, 'motivo', p_motivo);
end $$;
revoke all on function public.fattura_registrazione_disfa(uuid, text) from public, anon;
grant execute on function public.fattura_registrazione_disfa(uuid, text) to authenticated, service_role;

notify pgrst, 'reload schema';
