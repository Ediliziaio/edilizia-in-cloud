-- La misura delle automazioni del ciclo acquisti, in un posto solo.
-- Lotto 6 di docs/automazioni-acquisti.md §7: «% fatture chiuse senza AI, correzioni manuali
-- (annullati/rifiutati sul totale), chiamate AI evitate», più quanto resta «da attribuire».
--
-- Perché: senza numeri non si sa se le automazioni migliorano. acquisti_misura_collegamenti (già
-- in opera dal 15/11) misura quanto le regole ci azzeccano, regola per regola; qui si affianca
-- quello che riguarda le FATTURE — quante arrivano, quante si registrano, quante si chiudono
-- senza una sola chiamata AI, quante correzioni ha dovuto fare una persona, quante chiamate AI
-- sono state risparmiate, e quanto costo resta senza una destinazione.
--
-- Solo lettura. La legge chi vede i costi o l'ufficio acquisti, come la traccia.

set local lock_timeout = '3s';

create or replace function public.acquisti_misura(p_company uuid, p_giorni integer default 30)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_giorni integer := greatest(1, least(coalesce(p_giorni, 30), 366));
  v_da     timestamptz := now() - make_interval(days => v_giorni);
  v_fatture jsonb;
  v_corr    jsonb;
  v_attrib  jsonb;
  v_ai      jsonb;
begin
  if public.utente_bloccato() or public.utente_e_cliente_esterno()
     or not (public.e_super_admin_dentro(p_company)
             or p_company = any (public.aziende_con_permesso('can_view_costs')
                                 || public.aziende_con_permesso('can_manage_purchasing'))) then
    raise exception 'Non puoi vedere la misura degli acquisti di questa azienda.' using errcode = '42501';
  end if;

  -- 1. Le fatture arrivate nel periodo: quante si sono registrate, quante da sole, e quante si
  -- sono chiuse senza una sola chiamata AI. «Chiusa» = ha un costo registrato; «senza AI» = per
  -- quella fattura non c'è nessun lavoro segnato «con_ai» (registro di lavori_ai_esiti, dove la
  -- chiave del flusso fattura_* è l'id della fattura).
  select jsonb_build_object(
           'arrivate', count(*),
           'registrate', count(*) filter (where t.registrata),
           'da_sole', count(*) filter (where t.da_sola),
           'chiuse_senza_ai', count(*) filter (where t.registrata and not t.con_ai),
           'pct_senza_ai', round(100.0 * count(*) filter (where t.registrata and not t.con_ai)
                                 / nullif(count(*) filter (where t.registrata), 0), 1),
           'da_registrare', count(*) filter (where not t.registrata),
           'importo_da_registrare', round(coalesce(sum(t.imponibile) filter (where not t.registrata), 0), 2))
    into v_fatture
    from (
      select fr.id,
             fr.company_cost_id is not null as registrata,
             coalesce(c.registrata_dal_sistema, false) as da_sola,
             abs(coalesce(fr.imponibile_totale, fr.totale_documento, 0)) as imponibile,
             exists (select 1 from public.lavori_ai_esiti l
                      where l.company_id = fr.company_id and l.chiave = fr.id::text
                        and l.esito = 'con_ai') as con_ai
        from public.fatture_ricevute fr
        left join public.company_costs c on c.id = fr.company_cost_id
       where fr.company_id = p_company and fr.created_at >= v_da
         and not public.e_nota_credito_ricevuta(fr.tipo_documento)
    ) t;

  -- 2. Le correzioni manuali: quanti collegamenti fatti dalle regole una persona ha annullato o
  -- rifiutato. È il numero che dice se ci si può fidare: se sale, la regola sbaglia.
  select jsonb_build_object(
           'collegamenti', count(*),
           'da_regole', count(*) filter (where esito <> 'manuale'),
           'corretti', count(*) filter (where stato in ('annullato', 'rifiutato')),
           'pct_corretti', round(100.0 * count(*) filter (where stato in ('annullato', 'rifiutato'))
                                 / nullif(count(*) filter (where esito <> 'manuale'), 0), 1),
           'a_mano', count(*) filter (where esito = 'manuale'),
           'in_attesa', count(*) filter (where stato = 'proposto'))
    into v_corr
    from public.acquisti_collegamenti
   where company_id = p_company and created_at >= v_da;

  -- 3. Quanto resta «da attribuire»: costi registrati senza commessa, senza magazzino e senza la
  -- dichiarazione «spese generali» del fornitore. Non è un errore: è lavoro che aspetta qualcuno.
  select jsonb_build_object(
           'costi', count(*),
           'importo', round(coalesce(sum(cc.amount), 0), 2))
    into v_attrib
    from public.company_costs cc
    join public.fatture_ricevute fr on fr.company_cost_id = cc.id
   where cc.company_id = p_company and cc.created_at >= v_da
     and cc.order_id is null
     and jsonb_array_length(coalesce(cc.allocations, '[]'::jsonb)) = 0
     and cc.quota_magazzino is null
     and not exists (select 1 from public.fornitori_conti_costo f
                      where f.company_id = cc.company_id and f.fornitore_id = cc.supplier_id
                        and f.costo_generale);

  -- 4. Le chiamate AI: quelle fatte, e quelle evitate (ogni lavoro chiuso senza AI è una chiamata
  -- che non è partita). Solo i flussi del ciclo acquisti.
  select jsonb_build_object(
           'fatte', coalesce(sum(l.fatte), 0),
           'evitate', coalesce(sum(l.evitate), 0),
           'eccezioni', coalesce(sum(l.eccezioni), 0),
           'per_flusso', coalesce(jsonb_agg(jsonb_build_object(
                           'flusso', l.flusso, 'lavori', l.lavori, 'fatte', l.fatte, 'evitate', l.evitate)
                           order by l.lavori desc), '[]'::jsonb))
    into v_ai
    from (select flusso,
                 count(*) lavori,
                 coalesce(sum(chiamate_ai) filter (where esito = 'con_ai'), 0) fatte,
                 count(*) filter (where esito in ('senza_ai', 'dato_gia_presente')) evitate,
                 count(*) filter (where esito = 'eccezione') eccezioni
            from public.lavori_ai_esiti
           where company_id = p_company and created_at >= v_da
             and flusso in ('fattura_classifica', 'fattura_riconcilia_righe', 'ddt_lettura',
                            'bolletta_lettura', 'generale_da_documenti', 'listino_abbina_voci')
           group by flusso) l;

  return jsonb_build_object(
    'giorni', v_giorni,
    'fatture', v_fatture,
    'correzioni', v_corr,
    'da_attribuire', v_attrib,
    'ai', v_ai,
    -- regola per regola: la misura del 15/11, qui dentro così la pagina fa una sola chiamata.
    'regole', public.acquisti_misura_collegamenti(p_company, v_giorni) -> 'regole');
end $$;
revoke all on function public.acquisti_misura(uuid, integer) from public, anon;
grant execute on function public.acquisti_misura(uuid, integer) to authenticated, service_role;

notify pgrst, 'reload schema';
