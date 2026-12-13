-- ============================================================================
-- Gli insoluti, l'export del periodo e chi ha corretto (07/12/2026)
-- ----------------------------------------------------------------------------
-- Tre mancanze del registro delle distinte, in una migrazione sola perché sono
-- tre letture della stessa pagina.
--
-- 1. GLI INSOLUTI. «Una Ri.Ba. che torna indietro costa soldi due volte: la
--    spesa bancaria e il credito che resta aperto — e oggi nessuna riga la
--    grida.» Il classificatore ha la famiglia `insoluto`, ma la riconosce solo
--    dentro un avviso CARICATO (`distinta_effetti.genere = 'insoluto'`), e in
--    produzione i documenti delle distinte non sono caricati: quella strada dà
--    sempre zero. L'insoluto vero sta nell'estratto conto, e lo dice la banca:
--
--      01/09/2026  −1.107,15 €  «INSOLUTO RIBA PER NR. 2 EFFETTI»
--      01/12/2026  −8.326,50 €  «Insoluti ri.ba. 30/11/26 … P.M. COSTRUZIONI SRL»
--      01/12/2026      −8,40 €  «Comm.su insoluti ri.ba 30/11/26 …»
--
--    Il secondo **cita la distinta del 30/11**, cioè proprio quella che non
--    quadra: l'insoluto non è una curiosità, è la spiegazione. Quindi
--    `distinte_insoluti` legge i movimenti, separa la commissione dal capitale
--    e, quando la descrizione porta una data (`30/11/26`), la risolve nella
--    distinta di quel giorno — così dalla riga dell'insoluto si arriva alla
--    distinta e viceversa.
--
--    Attenzione a non allargare la rete: `description ilike '%insolut%'` prende
--    anche un bonifico che ha «insoluto» in una nota. Si guarda la sola
--    descrizione della banca e si pretende la parola accanto a «ri.ba»/«rid» o
--    all'inizio della causale.
--
--    E attenzione al legame: il 30/11/2026 Impresa Vulcano ha CINQUE distinte
--    (una Ri.Ba. da 45.774,09 € e quattro RID da poche centinaia). Un semplice
--    join sulla data moltiplicava i due insoluti per cinque: 8.326,50 €
--    diventavano 41.632,50 € nel totale. Quindi una sola distinta per riga,
--    scelta per lo strumento che la causale nomina e per importo, e il numero
--    di distinte di quel giorno scritto accanto: se sono più di una, la riga lo
--    dice invece di far finta di saperlo.
--
-- 2. L'EXPORT DEL PERIODO. Oggi il CSV è di UNA distinta: per dare al
--    commercialista il trimestre si scaricano dodici file. `distinte_export`
--    dà tutte le righe del periodo in un colpo, ognuna con la sua distinta,
--    con lo stesso giro di `distinte_fornitori` (le due funzioni private unite
--    sulla `chiave`), così i numeri non possono divergere dal registro.
--
-- 3. CHI HA CORRETTO. `distinta_correzioni.fatta_da` c'è da sempre e non si
--    vedeva: la pagina mostrava quando, non chi. In un'azienda con tre persone
--    in amministrazione «quando» non basta a chiedere conto di una decisione.
-- ============================================================================

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ── 1. Gli insoluti del periodo ─────────────────────────────────────────────

create or replace function public.distinte_insoluti(
  p_company_id uuid,
  p_dal date default null,
  p_al date default null
) returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), movimenti as (
    -- La parola della banca, non una nota di qualcuno: «INSOLUTO RIBA…»,
    -- «Insoluti ri.ba. 30/11/26…», «Comm.su insoluti ri.ba…». Il filtro
    -- pretende insoluto accanto a ri.ba/rid oppure in testa alla causale.
    select t.id, t.booking_date, t.amount, t.description,
           t.description ~* 'comm' as commissione
      from public.bank_transactions t
     cross join permesso
     where permesso.puo
       and t.company_id = p_company_id
       and t.amount < 0
       and (t.description ~* 'insolut[io]?\s*(ri\.?\s*ba|rid)'
            or t.description ~* '^\s*insolut'
            or t.description ~* '(ri\.?\s*ba|rid)[^a-z]{0,12}insolut')
       and (p_dal is null or t.booking_date >= p_dal)
       and (p_al is null or t.booking_date <= p_al)
  ), con_data as (
    -- La data che la banca scrive nella causale («30/11/26») è la distinta a
    -- cui l'insoluto si riferisce. Due cifre d'anno: 26 → 2026. Lo strumento
    -- lo nomina la causale stessa: «insoluti ri.ba.» → riba.
    select m.*,
           (select to_date(regexp_replace(g[1], '/(\d\d)$', '/20\1'), 'DD/MM/YYYY')
              from regexp_matches(m.description, '(\d{2}/\d{2}/(?:\d{4}|\d{2}))') g
             limit 1) as data_citata,
           case when m.description ~* 'rid' and m.description !~* 'ri\.?\s*ba' then 'rid' else 'riba' end as strumento_citato
      from movimenti m
  ), quel_giorno as (
    select a.data_addebito, a.strumento, a.movimento_id, a.importo_banca
      from private.distinte_addebiti(p_company_id) a
     cross join permesso
     where permesso.puo
  ), legate as (
    -- UNA distinta per riga: quella dello strumento nominato, la più grande di
    -- quel giorno. E quante sono in tutto, per non spacciare una scelta per
    -- l'unica possibile.
    select c.*, d.movimento_id as distinta_movimento, d.data_addebito as distinta_data,
           d.strumento as distinta_strumento,
           (select count(*) from quel_giorno g where g.data_addebito = c.data_citata) as distinte_quel_giorno
      from con_data c
      left join lateral (
        select g.* from quel_giorno g
         where g.data_addebito = c.data_citata
         order by (g.strumento = c.strumento_citato) desc, g.importo_banca desc
         limit 1
      ) d on true
  )
  select jsonb_build_object(
    'permesso', (select puo from permesso),
    'totali', (
      select jsonb_build_object(
               'quanti', count(*) filter (where not commissione),
               'importo', coalesce(round(sum(abs(amount)) filter (where not commissione), 2), 0),
               'commissioni', coalesce(round(sum(abs(amount)) filter (where commissione), 2), 0))
        from legate
    ),
    'righe', coalesce((
      select jsonb_agg(jsonb_build_object(
               'movimento_id', l.id,
               'data', l.booking_date,
               'importo', round(abs(l.amount), 2),
               'commissione', l.commissione,
               'causale', l.description,
               'distinta_movimento', l.distinta_movimento,
               'distinta_data', l.distinta_data,
               'distinta_strumento', l.distinta_strumento,
               'distinte_quel_giorno', coalesce(l.distinte_quel_giorno, 0))
             order by l.booking_date desc, l.commissione, abs(l.amount) desc)
        from legate l), '[]'::jsonb));
$function$;

revoke all on function public.distinte_insoluti(uuid, date, date) from public, anon;
grant execute on function public.distinte_insoluti(uuid, date, date) to authenticated, service_role;

comment on function public.distinte_insoluti(uuid, date, date) is
  'Le Ri.Ba./RID tornate indietro nel periodo, lette dall''estratto conto (la parola della banca, non un avviso caricato: in produzione i documenti delle distinte non ci sono). Separa la commissione dal capitale e, quando la causale cita una data, la lega alla distinta di quel giorno. Permesso: puo_vedere_costi.';

-- ── 2. L'export dell'intero periodo in un file solo ─────────────────────────

create or replace function public.distinte_export(
  p_company_id uuid,
  p_dal date default null,
  p_al date default null,
  p_strumento text default null
) returns jsonb
language sql
stable
security definer
set search_path to ''
as $function$
  with permesso as (
    select public.ai_is_service_role()
        or public.has_role(auth.uid(), 'super_admin'::public.app_role)
        or public.puo_vedere_costi(p_company_id) as puo
  ), rate as (
    select r.rata_id, r.chiave
      from private.distinte_rate(p_company_id) r
     cross join permesso
     where permesso.puo and r.riga = 'distinta'
  ), addebiti as (
    select a.chiave, a.movimento_id, a.data_addebito, a.strumento, a.importo_banca, a.causale
      from private.distinte_addebiti(p_company_id) a
     cross join permesso
     where permesso.puo
       and (p_dal is null or a.data_addebito >= p_dal)
       and (p_al is null or a.data_addebito <= p_al)
       and (p_strumento is null or a.strumento = p_strumento)
  )
  select jsonb_build_object(
    'permesso', (select puo from permesso),
    'righe', coalesce((
      select jsonb_agg(x order by x->>'data_distinta' desc, x->>'fornitore', (x->>'importo')::numeric desc)
        from (
          select jsonb_build_object(
                   'data_distinta', a.data_addebito,
                   'strumento', a.strumento,
                   'movimento_id', a.movimento_id,
                   'importo_distinta', round(a.importo_banca, 2),
                   'fornitore', v.fornitore,
                   'numero_fattura', v.numero_fattura,
                   'data_fattura', v.data_fattura,
                   'numero_rata', v.numero_rata,
                   'scadenza', v.scadenza,
                   'importo', round(v.importo, 2),
                   'commessa', v.order_code,
                   'iban', v.iban) as x
            from rate r
            join addebiti a on a.chiave = r.chiave
            join public.v_riba_fornitori v on v.rata_id = r.rata_id
           where v.company_id = p_company_id
           limit 5000
        ) g), '[]'::jsonb),
    'distinte', coalesce((
      select jsonb_agg(jsonb_build_object(
               'movimento_id', a.movimento_id,
               'data', a.data_addebito,
               'strumento', a.strumento,
               'importo_banca', round(a.importo_banca, 2),
               'causale', a.causale)
             order by a.data_addebito desc)
        from addebiti a), '[]'::jsonb));
$function$;

revoke all on function public.distinte_export(uuid, date, date, text) from public, anon;
grant execute on function public.distinte_export(uuid, date, date, text) to authenticated, service_role;

comment on function public.distinte_export(uuid, date, date, text) is
  'Tutte le righe delle distinte di un periodo in una chiamata, per il foglio o il PDF da dare a un terzo: prima si scaricava una distinta per volta. Stessa strada del registro (distinte_rate + distinte_addebiti sulla chiave), tetto 5000 righe. Permesso: puo_vedere_costi.';

-- ── 3. Chi ha corretto, e chi ha disfatto ───────────────────────────────────

CREATE OR REPLACE FUNCTION public.distinta_dettaglio_registro(p_movimento uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_company uuid;
  v_chiave text;
  v_testa jsonb;
begin
  select t.company_id into v_company from public.bank_transactions t where t.id = p_movimento;
  if v_company is null then
    return jsonb_build_object('trovata', false, 'motivo', 'movimento non trovato');
  end if;

  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.puo_vedere_costi(v_company)) then
    raise exception 'Non hai il permesso di vedere le distinte di questa azienda' using errcode = '42501';
  end if;

  select r into v_testa
    from jsonb_array_elements(public.distinte_registro(v_company) -> 'righe') r
   where (r->>'movimento_id')::uuid = p_movimento;

  if v_testa is null then
    return jsonb_build_object('trovata', false, 'motivo', 'il movimento non è un addebito Ri.Ba. o RID');
  end if;

  select a.chiave into v_chiave
    from private.distinte_addebiti(v_company) a
   where a.movimento_id = p_movimento;

  return jsonb_build_object(
    'trovata', true,
    'testa', v_testa,
    'effetti', coalesce((
      select jsonb_agg(jsonb_build_object(
          'rata_id', r.rata_id,
          'scadenza', r.data,
          'importo', round(rf.importo, 2),
          'stato', rf.stato,
          'pagata_il', rf.pagata_il,
          'numero_rata', rf.numero,
          'fornitore', coalesce(nullif(fr.cedente_ragione_sociale, ''), s.name),
          'fattura', nullif(fr.numero_fattura, ''),
          'data_fattura', fr.data_fattura,
          'commessa', o.order_code,
          'costo', nullif(cc.name, ''))
        order by coalesce(nullif(fr.cedente_ragione_sociale, ''), s.name), rf.importo desc)
      from private.distinte_rate(v_company) r
      join public.rate_fornitori rf on rf.id = r.rata_id
      left join public.company_costs cc on cc.id = rf.company_cost_id
      left join public.suppliers s on s.id = cc.supplier_id
      left join public.orders o on o.id = cc.order_id
      left join public.fatture_ricevute fr on fr.id = coalesce(rf.fattura_ricevuta_id,
                 (select f2.id from public.fatture_ricevute f2
                   where f2.company_cost_id = cc.id order by f2.data_fattura limit 1))
     where r.riga = 'distinta' and r.chiave = v_chiave), '[]'::jsonb),
    'documenti', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', d.id, 'nome_file', d.nome_file, 'genere', d.genere,
          'via_lettura', d.via_lettura, 'importo_totale', d.importo_totale,
          'effetti', coalesce(d.effetti, 0),
          'caricato_il', d.caricato_il, 'nota', d.nota)
        order by d.caricato_il desc)
      from public.distinta_documenti d
     where d.movimento_id = p_movimento and d.rimosso_il is null), '[]'::jsonb),
    -- Chi ha corretto, non solo quando (07/12/2026): `fatta_da` c'era da
    -- sempre e non arrivava alla pagina. Il nome si compone dal profilo e,
    -- se non c'è un nome, resta l'email: meglio un indirizzo che «qualcuno».
    'correzioni', coalesce((
      select jsonb_agg(jsonb_build_object(
          'id', k.id, 'famiglia', k.famiglia, 'azione', k.azione,
          'importo', k.importo, 'nota', k.nota,
          'fatta_il', k.fatta_il, 'disfatta_il', k.disfatta_il,
          'fatta_da_nome', nullif(btrim(coalesce(pf.first_name, '') || ' ' || coalesce(pf.last_name, '')), ''),
          'fatta_da_email', pf.email,
          'disfatta_da_nome', nullif(btrim(coalesce(pd.first_name, '') || ' ' || coalesce(pd.last_name, '')), ''),
          'disfatta_da_email', pd.email)
        order by k.fatta_il desc)
      from public.distinta_correzioni k
      left join public.profiles pf on pf.id = k.fatta_da
      left join public.profiles pd on pd.id = k.disfatta_da
     where k.movimento_id = p_movimento), '[]'::jsonb));
end;
$function$;

NOTIFY pgrst, 'reload schema';
