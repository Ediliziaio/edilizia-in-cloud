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
  v_esito jsonb;
begin
  perform private.bank_operativa_access(p_company_id, false);
  if public.puo_gestire_scadenze(p_company_id) is not true then
    raise exception 'Non hai il permesso di vedere i pagamenti ai fornitori' using errcode = '42501';
  end if;

  select private.nome_chiave(c.name) into v_proprio
    from public.companies c where c.id = p_company_id;

  with movimenti as materialized (
    select b.id, b.booking_date, round(abs(b.amount), 2) importo,
           b.description, b.category, b.account_id,
           private.nome_chiave(b.description) causale_chiave,
           left(regexp_replace(private.nome_chiave(b.description), '[0-9]+', '', 'g'), 40) scheletro
      from public.bank_transactions b
     where b.company_id = p_company_id
       and b.amount < 0
       and coalesce(b.reconciliation_status, '') = 'pending'
       and coalesce(b.currency, 'EUR') = 'EUR'
     order by abs(b.amount) desc, b.id
     limit v_limite
  ), chiavi as materialized (
    select s.id, s.name, z.k
      from public.suppliers s
      cross join lateral (select private.nome_chiave(s.name) k) z
     where s.company_id = p_company_id
       and length(z.k) >= 6
       and z.k <> coalesce(v_proprio, '\x00')
  ), dedotto as materialized (
    select id, fornitore_id, nome, chiave
      from (select m.id, c.id fornitore_id, c.name nome, c.k chiave,
                   row_number() over (partition by m.id order by length(c.k) desc, c.id) rn
              from movimenti m
              join chiavi c on strpos(m.causale_chiave, c.k) > 0) x
     where x.rn = 1
  ), aperte as materialized (
    select s.id doc_id, 'scadenza'::text tipo,
           coalesce(s.supplier_id, f.fornitore_id) fornitore_id,
           round(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 2) residuo,
           s.fattura_ricevuta_id fattura_id,
           coalesce(nullif(btrim(s.description), ''), 'Scadenza') titolo,
           concat_ws(' · ', coalesce(sup.name, f.cedente_ragione_sociale), s.due_date) sottotitolo,
           null::integer numero_rata
      from public.scadenze s
      left join public.fatture_ricevute f on f.id = s.fattura_ricevuta_id and f.company_id = s.company_id
      left join public.suppliers sup on sup.id = coalesce(s.supplier_id, f.fornitore_id) and sup.company_id = s.company_id
     where s.company_id = p_company_id
       and s.direction = 'uscita'
       and s.status in ('da_pagare', 'parziale')
       and coalesce(s.is_previsionale, false) = false
    union all
    select r.id, 'rata_fornitore',
           coalesce(c.supplier_id, f.fornitore_id),
           private.fornitore_residuo_rata(r),
           r.fattura_ricevuta_id,
           'Rata ' || r.numero || ' · ' || coalesce(f.numero_fattura, c.name),
           concat_ws(' · ', coalesce(sup.name, f.cedente_ragione_sociale), r.scadenza),
           r.numero
      from public.rate_fornitori r
      join public.company_costs c on c.id = r.company_cost_id and c.company_id = r.company_id and c.annullato_il is null
      left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id and f.company_id = r.company_id
      left join public.suppliers sup on sup.id = coalesce(c.supplier_id, f.fornitore_id) and sup.company_id = r.company_id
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
  ), candidati as (
    select m.id movimento, a.tipo, a.doc_id, a.titolo, a.sottotitolo, a.residuo,
           a.fattura_id, 'fornitore'::text origine,
           row_number() over (partition by m.id order by a.tipo, a.doc_id) rn
      from movimenti m
      join dedotto d on d.id = m.id
      join aperte_vive a on a.fornitore_id = d.fornitore_id and a.residuo = m.importo
    union all
    select m.id, a.tipo, a.doc_id, a.titolo, a.sottotitolo, a.residuo,
           a.fattura_id, 'importo',
           row_number() over (partition by m.id order by a.tipo, a.doc_id)
      from movimenti m
      join aperte_vive a on a.residuo = m.importo
     where not exists (select 1 from dedotto d where d.id = m.id)
  ), somme_rate as (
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
  ), gruppi as (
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
      'candidati', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'tipo', k.tipo, 'id', k.doc_id, 'titolo', k.titolo,
                 'sottotitolo', k.sottotitolo, 'residuo', k.residuo,
                 'fattura_id', k.fattura_id, 'origine', k.origine)
               order by k.origine, k.tipo, k.doc_id)
          from candidati k where k.movimento = m.id and k.rn <= 8), '[]'::jsonb),
      'somme_rate', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'fattura_id', s.fattura_id, 'totale', s.totale,
                 'quante', s.quante, 'rate', s.rate)
               order by s.fattura_id)
          from somme_rate s where s.movimento = m.id), '[]'::jsonb)
    ) riga
      from movimenti m
      left join dedotto d on d.id = m.id
      left join gruppi g on g.id = m.id
  ) r;

  return v_esito;
end
$function$;

comment on function public.uscite_senza_documento(uuid, integer) is
  'Le uscite di banca non abbinate come coda di lavoro, dall''importo più alto: natura del movimento, fornitore dedotto dalla causale e documenti candidati (importo esatto o somma di rate della stessa fattura). Non scrive e non decide: conta il client. 01/12/2026.';

revoke all on function public.uscite_senza_documento(uuid, integer) from public, anon;
grant execute on function public.uscite_senza_documento(uuid, integer) to authenticated, service_role;
