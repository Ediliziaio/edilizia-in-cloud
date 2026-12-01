-- Le uscite di banca senza documento diventano una coda di lavoro (01/12/2026).
--
-- Il contatore `uscite_banca_non_abbinate` della quadratura dice quante sono e
-- quanto valgono — su Impresa Vulcano 109 movimenti per 687.367,06 € — ma da un
-- numero in una striscia gialla non si lavora: l'unico modo di affrontarle era
-- aprirle una per una in Tesoreria, senza sapere da dove cominciare.
--
-- Qui si danno i FATTI, ordinati per importo (si parte dai pezzi grossi), e la
-- decisione resta a chi guarda:
--   · la natura del movimento, letta dalla causale: una distinta Ri.Ba. non si
--     chiude contro una fattura, si chiude nel banco delle distinte; un F24 non
--     ha una fattura e non l'avrà mai;
--   · il fornitore dedotto. La banca di Vulcano non manda MAI il nome della
--     controparte (`creditor_name` nullo su tutti i 109 movimenti): il nome sta
--     dentro la causale. Qui lo si riconosce confrontando i nomi dei fornitori
--     dell'azienda con la causale ripulita, non con le forme delle causali —
--     così vale per ogni banca. Su Vulcano copre 32 movimenti su 109;
--   · i documenti candidati: le scadenze aperte, le rate e le fatture ricevute
--     ancora senza pagamento con QUELL'importo, al centesimo, e i gruppi di rate
--     della stessa fattura la cui somma fa quell'importo.
--
-- Due regole che tengono onesta la coda:
--
-- 1. **Un candidato trovato col solo importo non è una proposta.** Su Vulcano
--    102,29 € pagati al TAMOIL combaciano al centesimo con una fattura qualunque:
--    è una coincidenza, e spacciarla per proposta è peggio del silenzio. I
--    candidati trovati senza riconoscere il fornitore si mostrano marcati
--    `origine = 'importo'`, e il client non li conta mai fra i chiudibili.
-- 2. **La funzione non decide niente.** Non scrive, non segna «chiudibile»:
--    restituisce i fatti e li conta il client (`src/lib/finance/usciteSenzaDocumento.ts`),
--    dove la regola si può provare da sola.
--
-- L'ordine dei candidati rispetta la catena che `riconcilia_movimento_su_documenti`
-- impone: dove c'è una scadenza aperta sul costo si passa da quella, altrimenti
-- dalla rata, altrimenti dalla fattura. Chiudere un pagamento resta compito di
-- quella funzione: qui non si scrive una riga.
--
-- Due scogli di prestazione, misurati su Vulcano (109 movimenti, 3.088 rate,
-- 1.352 fatture ricevute) impersonando un amministratore vero:
--   · `private.fornitore_residuo_rata` chiama `anticipi_compensati_costo` a ogni
--     riga — 4,8 secondi dei 10,5 iniziali. È lo stesso scoglio che
--     `bank_candidati_movimento` ha superato il 28/11/2026, e si supera allo
--     stesso modo: gli anticipi aggregati per costo una volta per azienda, e
--     `fornitore_residuo_rata_con_anticipi` che li riceve già fatti;
--   · le liste per movimento vanno costruite una volta e agganciate con una
--     join: una CTE non materializzata dentro una sottoquery correlata viene
--     rieseguita per ogni riga.
-- Risultato: 1,0 secondo, con la stessa risposta.

-- Il nome di un'azienda ridotto a confronto: minuscolo, senza accenti, senza
-- punteggiatura e senza forma societaria, tutto attaccato. «Rossi S.r.l.» e
-- «ROSSI SRL» diventano lo stesso `rossi`. È il gemello in SQL di `chiave()` in
-- `src/components/tesoreria/controparteDaCausale.ts`.
create or replace function private.nome_chiave(p_nome text)
returns text
language sql
immutable
parallel safe
set search_path to ''
as $$
  select replace(
    regexp_replace(
      regexp_replace(
        ' ' || regexp_replace(
                 lower(translate(coalesce(p_nome, ''),
                   'àáâãäåèéêëìíîïòóôõöùúûüçñ', 'aaaaaaeeeeiiiiooooouuuucn')),
                 '[^a-z0-9]+', ' ', 'g') || ' ',
        '\m(s r l s|s r l|s p a|s n c|s a s|s c a r l|s c r l)\M', ' ', 'g'),
      '\m(srls|srl|spa|snc|sas|scarl|scrl)\M', ' ', 'g'),
    ' ', '');
$$;

comment on function private.nome_chiave(text) is
  'Nome societario ridotto a confronto (minuscolo, senza accenti, punteggiatura e forma societaria). Gemello SQL di chiave() in controparteDaCausale.ts.';

revoke all on function private.nome_chiave(text) from public, anon;

-- La natura di un movimento letta dalla sua causale. Non è una categoria
-- contabile: dice solo da quale porta quel movimento esce, e quindi quale via
-- d'uscita proporre. L'ordine conta: una distinta Ri.Ba. che contiene la parola
-- «bonifico» resta una distinta.
create or replace function private.uscita_natura(p_causale text, p_categoria text)
returns text
language sql
immutable
parallel safe
set search_path to ''
as $$
  select case
    when c ~ '(riba|ri\.ba|disposizione elettronica|insoluto|non pagato e radiato)' then 'riba'
    when c ~ '(anticipo su documenti|anticipo fatture|s\.b\.f)' then 'anticipo'
    when c ~ '(f24|tribut|agenzia delle entrate|erario|inps|inail|cassa edile|contribut|cbill|pagopa|utenze)' then 'tributi'
    when c ~ '(stipend|cedolin|retribuzion|emolument)' then 'stipendi'
    when c ~ '(giroconto|trasferimento tra conti|girofondi)' then 'giroconto'
    when c ~ '(m\.?av|rav\M)' then 'mav'
    when c ~ '(sdd|\mrid\M|addebito diretto|addebito (b2b|core))' then 'sdd'
    when c ~ '(carta|circuito internazionale|viacard|prepagata|\mpos\M|bancomat|prelievo)' then 'carta'
    when c ~ '(rata (prestito|finanziamento|leasing)|finanziament|leasing|mutuo)' then 'finanziamento'
    when c ~ '(commissioni|spese tenuta|bolli|imposta di bollo|canone)' then 'spese_banca'
    when c ~ '(bonifico|disposizione a favore)' then 'bonifico'
    else 'altro'
  end
  from (select lower(coalesce(p_causale, '') || ' ' || coalesce(p_categoria, '')) c) z;
$$;

comment on function private.uscita_natura(text, text) is
  'Natura di un''uscita di banca letta dalla causale: riba, anticipo, tributi, stipendi, giroconto, mav, sdd, carta, finanziamento, spese_banca, bonifico, altro. Dice quale via d''uscita proporre, non una categoria contabile.';

revoke all on function private.uscita_natura(text, text) from public, anon;

-- ---------------------------------------------------------------------------
-- La coda: un movimento per riga, dal più grosso, con i suoi candidati.
-- ---------------------------------------------------------------------------
create or replace function public.uscite_senza_documento(
  p_company_id uuid,
  p_limite integer default 150
)
returns jsonb
language plpgsql
stable
security definer
set search_path to ''
set plan_cache_mode to 'force_custom_plan'
as $function$
declare
  v_limite integer := least(greatest(coalesce(p_limite, 150), 1), 400);
  v_proprio text;
  -- Lo stesso permesso che `anticipi_compensati_costo` chiede a ogni rata,
  -- chiesto una volta.
  v_anticipi boolean;
  v_esito jsonb;
begin
  perform private.bank_operativa_access(p_company_id, false);
  -- Gli importi e i documenti verso i fornitori li vede chi gestisce le
  -- scadenze: la coda non deve diventare una finestra sui costi per chi non
  -- ce l'ha.
  if public.puo_gestire_scadenze(p_company_id) is not true then
    raise exception 'Non hai il permesso di vedere i pagamenti ai fornitori' using errcode = '42501';
  end if;

  v_anticipi := public.ai_is_service_role() or public.puo_vedere_scadenze(p_company_id);

  -- Il nome dell'azienda stessa non è mai la controparte: nei giroconti e negli
  -- addebiti compare come ordinante, e in `suppliers` a volte c'è una riga con
  -- il proprio nome.
  select private.nome_chiave(c.name) into v_proprio
    from public.companies c where c.id = p_company_id;

  with movimenti as materialized (
    select b.id, b.booking_date, round(abs(b.amount), 2) importo,
           b.description, b.category, b.account_id,
           private.nome_chiave(b.description) causale_chiave,
           -- Scheletro della causale: senza cifre e senza forma societaria. È
           -- quello che resta identico ogni mese quando cambia solo il numero
           -- del contratto, e serve a riconoscere i ricorrenti dove il nome del
           -- fornitore non c'è (su Vulcano: tre addebiti SDD di leasing da
           -- 1.593,87 € con tre numeri di contratto diversi).
           left(regexp_replace(private.nome_chiave(b.description), '[0-9]+', '', 'g'), 40) scheletro
      from public.bank_transactions b
     where b.company_id = p_company_id
       and b.amount < 0
       and coalesce(b.reconciliation_status, '') = 'pending'
       and coalesce(b.currency, 'EUR') = 'EUR'
     order by abs(b.amount) desc, b.id
     limit v_limite
  ), chiavi as materialized (
    -- I nomi dei fornitori dell'azienda, pronti al confronto. Sotto i sei
    -- caratteri un nome non si cerca dentro una causale: «CBC» comparirebbe
    -- dentro qualunque codice.
    select s.id, s.name, z.k
      from public.suppliers s
      cross join lateral (select private.nome_chiave(s.name) k) z
     where s.company_id = p_company_id
       and length(z.k) >= 6
       and z.k <> coalesce(v_proprio, '\x00')
  ), dedotto as materialized (
    -- Fra più nomi che compaiono nella stessa causale vince il più lungo: è il
    -- più specifico, e un nome corto dentro uno lungo è un caso, non una scelta.
    select id, fornitore_id, nome, chiave
      from (select m.id, c.id fornitore_id, c.name nome, c.k chiave,
                   row_number() over (partition by m.id order by length(c.k) desc, c.id) rn
              from movimenti m
              join chiavi c on strpos(m.causale_chiave, c.k) > 0) x
     where x.rn = 1
  ), anticipi_costo as materialized (
    -- Gli anticipi compensati di tutta l'azienda, una volta sola.
    select a.costo_id, sum(a.importo) saldo
      from private.anticipi_compensazioni_al(p_company_id, current_date) a
     where v_anticipi
     group by a.costo_id
  ), aperte as materialized (
    -- Tutto ciò che verso un fornitore risulta ancora da pagare, nell'ordine
    -- che `riconcilia_movimento_su_documenti` pretende: dove c'è una scadenza
    -- aperta sul costo si passa da quella, mai dalla rata o dalla fattura.
    select s.id doc_id, 'scadenza'::text tipo,
           coalesce(s.supplier_id, f.fornitore_id) fornitore_id,
           round(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 2) residuo,
           s.fattura_ricevuta_id fattura_id,
           coalesce(nullif(btrim(s.description), ''), 'Scadenza') titolo,
           concat_ws(' · ', f.cedente_ragione_sociale, s.due_date) sottotitolo,
           null::integer numero_rata
      from public.scadenze s
      left join public.fatture_ricevute f on f.id = s.fattura_ricevuta_id and f.company_id = s.company_id
     where s.company_id = p_company_id
       and s.direction = 'uscita'
       and s.status in ('da_pagare', 'parziale')
       and coalesce(s.is_previsionale, false) = false
    union all
    select r.id, 'rata_fornitore',
           coalesce(c.supplier_id, f.fornitore_id),
           private.fornitore_residuo_rata_con_anticipi(r, ac.saldo),
           r.fattura_ricevuta_id,
           'Rata ' || r.numero || ' · ' || coalesce(f.numero_fattura, c.name),
           concat_ws(' · ', f.cedente_ragione_sociale, r.scadenza),
           r.numero
      from public.rate_fornitori r
      join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id and c.annullato_il is null
      left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = r.company_id
      left join anticipi_costo ac on ac.costo_id = r.company_cost_id
     where r.company_id = p_company_id
       and r.stato not in ('stornata', 'da_bloccare', 'richiamata')
       and not exists (select 1 from public.scadenze x
                        where x.company_id = r.company_id and x.cost_id = c.id
                          and x.direction = 'uscita' and x.status in ('da_pagare', 'parziale'))
    union all
    select f.id, 'ricevuta', f.fornitore_id, saldi.residuo, f.id,
           'Fattura ' || f.numero_fattura,
           concat_ws(' · ', f.cedente_ragione_sociale, f.data_fattura),
           null
      from private.fatture_ricevute_calcola_saldi(p_company_id, null, null) saldi
      join public.fatture_ricevute f on f.id = saldi.id and f.company_id = p_company_id
     where f.pagata_il is null
       and saldi.residuo > 0
       and saldi.rate_totali = 0
       and not exists (select 1 from public.scadenze x
                        where x.company_id = f.company_id and x.cost_id = f.company_cost_id
                          and x.direction = 'uscita' and x.status in ('da_pagare', 'parziale'))
  ), aperte_vive as materialized (
    select * from aperte where residuo > 0
  ), candidati as materialized (
    select movimento, tipo, doc_id, titolo, sottotitolo, residuo, fattura_id, origine
      from (
        -- Con il fornitore riconosciuto: una proposta vera.
        select m.id movimento, a.tipo, a.doc_id, a.titolo, a.sottotitolo, a.residuo,
               a.fattura_id, 'fornitore'::text origine,
               row_number() over (partition by m.id order by a.tipo, a.doc_id) rn
          from movimenti m
          join dedotto d on d.id = m.id
          join aperte_vive a on a.fornitore_id = d.fornitore_id and a.residuo = m.importo
        union all
        -- Senza fornitore riconosciuto: solo l'importo combacia, e non basta.
        -- Si mostrano (qualche volta sono giusti) ma marcati, e il client non li
        -- conta mai fra i chiudibili.
        select m.id, a.tipo, a.doc_id, a.titolo, a.sottotitolo, a.residuo,
               a.fattura_id, 'importo',
               row_number() over (partition by m.id order by a.tipo, a.doc_id)
          from movimenti m
          join aperte_vive a on a.residuo = m.importo
         where not exists (select 1 from dedotto d where d.id = m.id)
      ) x
     where x.rn <= 8
  ), candidati_per_movimento as materialized (
    select k.movimento,
           jsonb_agg(jsonb_build_object(
             'tipo', k.tipo, 'id', k.doc_id, 'titolo', k.titolo,
             'sottotitolo', k.sottotitolo, 'residuo', k.residuo,
             'fattura_id', k.fattura_id, 'origine', k.origine)
             order by k.origine, k.tipo, k.doc_id) elenco
      from candidati k group by k.movimento
  ), somme_rate as materialized (
    -- L'importo come somma delle rate di una stessa fattura: è il caso CAME
    -- (43.871,20 € pagati in tre Ri.Ba. da 14.623,73) visto dall'altra parte,
    -- un unico bonifico che ne chiude più di una.
    select m.id movimento, a.fattura_id,
           round(sum(a.residuo), 2) totale,
           count(*) quante,
           jsonb_agg(jsonb_build_object('id', a.doc_id, 'numero', a.numero_rata, 'residuo', a.residuo)
                     order by a.numero_rata, a.doc_id) rate
      from movimenti m
      join dedotto d on d.id = m.id
      join aperte_vive a on a.fornitore_id = d.fornitore_id
     where a.tipo = 'rata_fornitore' and a.fattura_id is not null
     group by m.id, a.fattura_id, m.importo
    having count(*) > 1 and round(sum(a.residuo), 2) = m.importo
  ), somme_per_movimento as materialized (
    select s.movimento,
           jsonb_agg(jsonb_build_object(
             'fattura_id', s.fattura_id, 'totale', s.totale,
             'quante', s.quante, 'rate', s.rate) order by s.fattura_id) elenco
      from somme_rate s group by s.movimento
  ), gruppi as materialized (
    -- Un ricorrente identico: stesso fornitore (o stessa causale a meno delle
    -- cifre) e stesso importo, almeno due volte. Si chiudono insieme.
    select m.id, md5(coalesce(d.chiave, m.scheletro) || ':' || m.importo::text) chiave,
           count(*) over (partition by md5(coalesce(d.chiave, m.scheletro) || ':' || m.importo::text)) quanti
      from movimenti m left join dedotto d on d.id = m.id
  )
  select jsonb_build_object(
    'generato_il', (now() at time zone 'Europe/Rome')::date,
    'limite', v_limite,
    'righe', coalesce(jsonb_agg(r.riga order by r.importo desc, r.id), '[]'::jsonb)
  ) into v_esito
  from (
    select m.id, m.importo, jsonb_build_object(
      'id', m.id,
      'data', m.booking_date,
      'importo', m.importo,
      'causale', m.description,
      'categoria', m.category,
      'conto', m.account_id,
      'natura', private.uscita_natura(m.description, m.category),
      'fornitore_id', d.fornitore_id,
      'fornitore', d.nome,
      'gruppo', g.chiave,
      'gruppo_quanti', g.quanti,
      'candidati', coalesce(cp.elenco, '[]'::jsonb),
      'somme_rate', coalesce(sp.elenco, '[]'::jsonb)
    ) riga
      from movimenti m
      left join dedotto d on d.id = m.id
      left join gruppi g on g.id = m.id
      left join candidati_per_movimento cp on cp.movimento = m.id
      left join somme_per_movimento sp on sp.movimento = m.id
  ) r;

  return v_esito;
end
$function$;

comment on function public.uscite_senza_documento(uuid, integer) is
  'Le uscite di banca non abbinate come coda di lavoro, dall''importo più alto: natura del movimento, fornitore dedotto dalla causale e documenti candidati (importo esatto o somma di rate della stessa fattura). Non scrive e non decide: conta il client. 01/12/2026.';

revoke all on function public.uscite_senza_documento(uuid, integer) from public, anon;
grant execute on function public.uscite_senza_documento(uuid, integer) to authenticated, service_role;
