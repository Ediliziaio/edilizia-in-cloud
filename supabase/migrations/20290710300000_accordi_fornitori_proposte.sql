-- ============================================================================
-- L'accordo di pagamento del fornitore: proposto, non inventato (30/11/2026)
-- ----------------------------------------------------------------------------
-- Quando l'XML di una fattura ricevuta non dichiara la scadenza, la riserva è
-- l'accordo del fornitore (`suppliers.termini_giorni`, `termini_fine_mese`,
-- `payment_method`), che `crea_rate_fornitore` usa attraverso
-- `scadenza_accordo_fornitore`. Il 30/11/2026 si è scoperto che su Impresa
-- Vulcano quell'accordo non è compilato per NESSUNO dei 504 fornitori: la
-- riserva non ha niente da leggere, e il risultato sono 98 rate aperte senza
-- scadenza per 147.424,82 €, che non cadono in nessun mese dello scadenzario.
--
-- Il campo e la schermata esistono da sempre. Quello che manca è il modo di
-- compilarli senza aprire 504 schede — e quello che NON si può fare è
-- riempirli a macchina.
--
-- La lezione che ha scritto questa funzione: per CANDIANI, dai pagamenti
-- registrati si deduceva «90 giorni fine mese». Le sue fatture, in causale,
-- dichiarano DUE rate a 60 e 90 giorni. Scrivere l'accordo a macchina avrebbe
-- messo una data finta su 81 mila euro. Quindi:
--
--  · le prove sono le scadenze che il fornitore DICHIARA nell'XML, non i
--    pagamenti registrati (su questo progetto sono spesso tardivi: danno
--    numeri come 311 giorni);
--  · una fattura con più scadenze dichiarate è una prova CONTRARIA, non una
--    media da fare: se il fornitore spezza il pagamento, nessun «tot giorni»
--    lo descrive;
--  · la regola proposta è quella che AZZECCA più scadenze, non la media di
--    niente, e si dice quante ne azzecca su quante;
--  · con poche prove o prove discordi non si propone niente e si scrive il
--    perché: «3 fatture, non concordi: chiedi al fornitore».
--
-- La proposta non si scrive da sé. La conferma una persona, con un clic — e
-- può sempre cambiarla: è lei che conosce il fornitore.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- Due funzioni, non una: `accordo_da_scadenze` è il giudizio — prende le
-- osservazioni e non sa niente di tabelle, quindi si prova da sola, con i casi
-- veri, su PGlite. `accordi_fornitori_proposte` raccoglie le prove e gliele
-- passa. Il motivo per cui una proposta non si dà si legge sempre nel giudizio.
-- ----------------------------------------------------------------------------

create or replace function public.accordo_da_scadenze(
  p_osservazioni jsonb,
  p_rateizzate   integer default 0
) returns jsonb
language plpgsql
immutable
set search_path to ''
as $$
declare
  v_tondi    int[] := array[0,7,10,14,15,20,21,30,45,60,75,90,120];
  v_df       date[];
  v_scad     date[];
  v_prove    int;
  v_rateiz   int := greatest(coalesce(p_rateizzate, 0), 0);
  v_med      int;
  v_min      int;
  v_max      int;
  v_fm       int;
  v_giorni   int;
  v_finemese boolean;
  v_centrate int;
  v_concordi boolean;
  v_regola   text;
  v_motivo   text;
begin
  select array_agg((e->>'data')::date     order by ord),
         array_agg((e->>'scadenza')::date order by ord)
    into v_df, v_scad
    from jsonb_array_elements(case when jsonb_typeof(coalesce(p_osservazioni, 'null'::jsonb)) = 'array'
                                   then p_osservazioni else '[]'::jsonb end)
         with ordinality as t(e, ord)
   where nullif(e->>'data', '') is not null
     and nullif(e->>'scadenza', '') is not null;

  v_prove := coalesce(array_length(v_scad, 1), 0);

  -- Nessuna fattura con UNA scadenza dichiarata: non c'è niente da proporre,
  -- e il perché dipende da cos'altro abbiamo visto.
  if v_prove = 0 then
    return jsonb_build_object(
      'prove', 0, 'rateizzate', v_rateiz, 'concordi', false,
      'motivo', case when v_rateiz > 0
                  then format('%s fatture, tutte a più rate: il piano cambia da fattura a fattura — non concordi: chiedi al fornitore',
                              v_rateiz)
                  else 'nessuna fattura dichiara una scadenza — non concordi: chiedi al fornitore' end);
  end if;

  select round(percentile_cont(0.5) within group (order by g))::int,
         min(g), max(g),
         count(*) filter (where s = (date_trunc('month', s) + interval '1 month - 1 day')::date)::int
    into v_med, v_min, v_max, v_fm
    from (select v_scad[i] s, (v_scad[i] - v_df[i])::int g
            from generate_subscripts(v_scad, 1) i) q;

  -- La regola che AZZECCA più scadenze, non la media di niente. A pari
  -- merito: prima quella semplice (giorni secchi), poi un termine commerciale
  -- tondo, poi quella più vicina alla mediana osservata. È quello che
  -- scriverebbe una persona guardando le stesse fatture.
  with candidati as (
    select distinct g.giorni, f.fine_mese
      from (select unnest(array(select (v_scad[i] - v_df[i])::int
                                  from generate_subscripts(v_scad, 1) i) || v_tondi) giorni) g
      cross join (select false fine_mese union all select true) f
     where g.giorni between 0 and 365
  ), punteggi as (
    select c.giorni, c.fine_mese,
           (select count(*)
              from generate_subscripts(v_scad, 1) i
             where v_scad[i] = case when c.fine_mese
                     then (date_trunc('month', v_df[i] + c.giorni) + interval '1 month - 1 day')::date
                     else v_df[i] + c.giorni end)::int centrate
      from candidati c
  )
  select p.giorni, p.fine_mese, p.centrate
    into v_giorni, v_finemese, v_centrate
    from punteggi p
   order by p.centrate desc, p.fine_mese asc,
            (p.giorni = any(v_tondi)) desc, abs(p.giorni - v_med) asc, p.giorni asc
   limit 1;

  -- Serve tutto: almeno tre fatture, quasi nessuna a più rate, e una regola
  -- che spiega almeno quattro scadenze su cinque. Chi non arriva qui non
  -- riceve una proposta: riceve il motivo.
  v_concordi := v_prove >= 3
                and v_rateiz * 4 < v_prove
                and v_centrate::numeric >= 0.8 * v_prove;

  v_regola := case when v_giorni = 0 and not v_finemese then 'alla data della fattura'
                   when v_giorni = 0 then 'fine mese'
                   else format('%s giorni%s', v_giorni,
                               case when v_finemese then ' fine mese' else '' end) end;

  v_motivo := concat(
    format('mediana %s giorni su %s fattur%s', v_med, v_prove,
           case when v_prove = 1 then 'a' else 'e' end),
    case when v_fm = 0 then ''
         when v_fm = v_prove and v_prove = 1 then ', a fine mese'
         when v_fm = v_prove then ', tutte a fine mese'
         else format(', %s su %s a fine mese', v_fm, v_prove) end,
    format(' — la regola «%s» azzecca %s scadenz%s su %s', v_regola, v_centrate,
           case when v_centrate = 1 then 'a' else 'e' end, v_prove),
    case when v_rateiz > 0
         then format(' · %s fattur%s con più rate', v_rateiz,
                     case when v_rateiz = 1 then 'a' else 'e' end)
         else '' end,
    case when v_concordi then '' else ' — non concordi: chiedi al fornitore' end);

  return jsonb_build_object(
    'prove', v_prove,
    'rateizzate', v_rateiz,
    'mediana', v_med,
    'giorni_minimi', v_min,
    'giorni_massimi', v_max,
    'a_fine_mese', v_fm,
    'giorni', v_giorni,
    'fine_mese', v_finemese,
    'azzeccate', v_centrate,
    'concordi', v_concordi,
    'motivo', v_motivo);
end
$$;

comment on function public.accordo_da_scadenze(jsonb, integer) is
  'Il giudizio su un accordo di pagamento, dalle scadenze che le fatture di un fornitore dichiarano: [{data, scadenza}] più il numero di fatture a più rate. Sceglie la regola (giorni, fine mese) che azzecca più scadenze e dice quante ne azzecca; propone solo con almeno 3 fatture, quasi nessuna rateizzata e 4 scadenze su 5 spiegate. Senza prove concordi non propone niente e scrive il perché.';

revoke all on function public.accordo_da_scadenze(jsonb, integer) from public, anon;
grant execute on function public.accordo_da_scadenze(jsonb, integer) to authenticated, service_role;

create or replace function public.accordi_fornitori_proposte(
  p_company_id          uuid,
  p_supplier            uuid    default null,
  p_solo_senza_accordo  boolean default true
) returns table(
  fornitore_id        uuid,
  fornitore           text,
  termini_giorni      integer,
  termini_fine_mese   boolean,
  metodo_attuale      text,
  rate_senza_data     integer,
  importo_senza_data  numeric,
  fatture_lette       integer,
  prove               integer,
  fatture_rateizzate  integer,
  mediana_giorni      integer,
  giorni_minimi       integer,
  giorni_massimi      integer,
  a_fine_mese         integer,
  proposta_giorni     integer,
  proposta_fine_mese  boolean,
  proposta_metodo     text,
  azzeccate           integer,
  concordi            boolean,
  motivo              text
)
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.assert_company_access(p_company_id);
  if not (public.ai_is_service_role()
          or public.has_role(auth.uid(), 'super_admin'::public.app_role)
          or public.e_amministratore_di(p_company_id)
          or public.puo_vedere_costi(p_company_id)) then
    raise exception 'Non hai il permesso di vedere gli accordi di pagamento dei fornitori.'
      using errcode = '42501';
  end if;

  return query
  with fatture as (
    -- Le prove si leggono dall'XML, non dalle rate: una data sulla rata può
    -- essere stata messa a mano (`fattura_ricevuta_imposta_scadenza`), e una
    -- data messa a mano non è una dichiarazione del fornitore. Note di
    -- credito e autofatture non dicono niente sui termini di pagamento.
    select f.id, f.fornitore_id fid, f.data_fattura,
           public.rate_pagamento_da_xml(f.xml_raw, f.indice_corpo) piano
      from public.fatture_ricevute f
     where f.company_id = p_company_id
       and f.fornitore_id is not null
       and (p_supplier is null or f.fornitore_id = p_supplier)
       and f.xml_raw is not null
       and f.data_fattura is not null
       and not public.e_nota_credito_ricevuta(f.tipo_documento)
       and not public.e_autofattura_ricevuta(f.tipo_documento)
  ),
  letti as (
    select x.id, x.fid, x.data_fattura,
           count(distinct e->>'scadenza')::int n_date,
           min((e->>'scadenza')::date) prima,
           (array_agg(e->>'modalita') filter (where e->>'modalita' is not null))[1] mp
      from fatture x, jsonb_array_elements(x.piano) e
     group by 1, 2, 3
  ),
  -- Una sola scadenza dichiarata: è l'unica fattura che un accordo a termine
  -- unico può spiegare. Quelle a più rate sono una prova CONTRARIA, non una
  -- media da fare: è il caso di CANDIANI, dove dedurre «90 giorni fine mese»
  -- avrebbe messo una data finta su 81 mila euro di Ri.Ba. a 60 e 90 giorni.
  prove_fornitore as (
    select fid,
           jsonb_agg(jsonb_build_object('data', data_fattura, 'scadenza', prima)
                     order by data_fattura) osservazioni
      from letti where n_date = 1 group by 1
  ),
  conteggi as (
    select fid,
           count(*)::int lette,
           count(*) filter (where n_date > 1)::int rateizzate
      from letti where n_date > 0 group by 1
  ),
  metodi as (
    select fid, public.metodo_da_codice_mp(mp) metodo, count(*) n
      from letti where mp is not null group by 1, 2
  ),
  metodo_scelto as (
    select distinct on (fid) fid, metodo
      from metodi where metodo is not null order by fid, n desc, metodo
  ),
  senza as (
    select coalesce(f.fornitore_id, cc.supplier_id) fid,
           count(*)::int n, sum(r.importo) imp
      from public.rate_fornitori r
      left join public.fatture_ricevute f on f.id = r.fattura_ricevuta_id
      left join public.company_costs cc on cc.id = r.company_cost_id
     where r.company_id = p_company_id and r.stato = 'da_pagare' and r.scadenza is null
     group by 1
  )
  select s.id,
         s.name,
         s.termini_giorni,
         s.termini_fine_mese,
         s.payment_method,
         coalesce(sz.n, 0),
         coalesce(sz.imp, 0),
         coalesce(cg.lette, 0),
         (g.esito->>'prove')::int,
         coalesce(cg.rateizzate, 0),
         (g.esito->>'mediana')::int,
         (g.esito->>'giorni_minimi')::int,
         (g.esito->>'giorni_massimi')::int,
         (g.esito->>'a_fine_mese')::int,
         case when (g.esito->>'concordi')::boolean then (g.esito->>'giorni')::int end,
         case when (g.esito->>'concordi')::boolean then (g.esito->>'fine_mese')::boolean end,
         case when (g.esito->>'concordi')::boolean then ms.metodo end,
         (g.esito->>'azzeccate')::int,
         (g.esito->>'concordi')::boolean,
         g.esito->>'motivo'
    from public.suppliers s
    left join senza sz on sz.fid = s.id
    left join prove_fornitore pf on pf.fid = s.id
    left join conteggi cg on cg.fid = s.id
    left join metodo_scelto ms on ms.fid = s.id
    cross join lateral (
      select public.accordo_da_scadenze(coalesce(pf.osservazioni, '[]'::jsonb),
                                        coalesce(cg.rateizzate, 0)) esito
    ) g
   where s.company_id = p_company_id
     and (p_supplier is null or s.id = p_supplier)
     and (not p_solo_senza_accordo or s.termini_giorni is null)
     and (p_supplier is not null
          or coalesce(sz.n, 0) > 0
          or (g.esito->>'prove')::int > 0)
   order by coalesce(sz.imp, 0) desc, coalesce(sz.n, 0) desc, s.name;
end
$$;

comment on function public.accordi_fornitori_proposte(uuid, uuid, boolean) is
  'La proposta di accordo di pagamento per ogni fornitore dell''azienda: raccoglie le prove (le scadenze che le sue fatture dichiarano nell''XML, mai i pagamenti registrati, che qui sono spesso tardivi) e le passa ad accordo_da_scadenze, che giudica. Dice quante prove ha e quanto sono concordi; dove non bastano non propone niente e scrive il perché. La proposta non si scrive da sé: la conferma una persona.';

revoke all on function public.accordi_fornitori_proposte(uuid, uuid, boolean) from public, anon;
grant execute on function public.accordi_fornitori_proposte(uuid, uuid, boolean) to authenticated, service_role;
