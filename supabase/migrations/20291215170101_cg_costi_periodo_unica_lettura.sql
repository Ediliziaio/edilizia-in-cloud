-- Si sostituisce solo il calcolo dei costi. I due lettori conservano
-- controlli di accesso, security invoker/definer, proprietari e ACL.
set local lock_timeout = '3s';
do $patch$
declare
  lettore record;
  ddl text;
  inizio int;
  fine int;
begin
  for lettore in select * from (values
    ('raw',true,'45fc89127794c4e250b891842131d84d'),
    ('rls',false,'797530104b10c31e48bfa9ea7cc155d4')
  ) v(tipo,definer,impronta) loop
    -- Il suffisso del nome dipende dall'OID nell'installazione.
    select pg_get_functiondef(p.oid) into strict ddl
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='private' and p.prokind='f' and p.prosecdef=lettore.definer
      and p.proname ~ ('^commercial_'||lettore.tipo||'_rpc_[0-9]+$')
      and (md5(replace(p.prosrc,p.proname,'__ce__'))=lettore.impronta
        or strpos(p.prosrc,'-- cg_costi_periodo_1512')>0);
    if strpos(ddl,'-- cg_costi_periodo_1512')>0 then continue; end if;
    inizio:=strpos(ddl,'WITH costi_base AS (');
    fine:=strpos(ddl,'  v_costo_pers := v_costo_pers + v_costo_pers_cedolini;');
    if inizio=0 or fine<=inizio then raise exception 'Blocco costi CE non riconosciuto'; end if;

    -- Materializzare solo importi aggregati, senza trattenere righe di dettaglio.
    ddl:=overlay(ddl placing $blocco$-- cg_costi_periodo_1512
  WITH per_mese AS MATERIALIZED (
    SELECT mese, macro_voce, sum(importo) importo
    FROM public.v_cg_costi_classificati
    WHERE company_id=v_company_id AND anno=p_anno AND mese BETWEEN p_mese_da AND p_mese_a
    GROUP BY mese, macro_voce
  ), personale AS (
    SELECT coalesce(sum(c.importo - coalesce(b.importo,0)),0) delta, count(*) > 0 presente
    FROM private.cg_personale_da_cedolini(v_company_id,p_anno,p_mese_da,p_mese_a) c
    LEFT JOIN per_mese b ON b.mese=c.mese AND b.macro_voce='costo_personale'
  ), costi_base AS (
    SELECT macro_voce, sum(importo) AS tot
    FROM per_mese WHERE macro_voce IS NOT NULL GROUP BY macro_voce
  ),
  override_anno AS (
    SELECT cv.macro_voce, sum(CASE WHEN o.mese IS NULL THEN round(o.importo_override*p_mese_a/12.0,2) ELSE o.importo_override END) AS tot
    FROM public.ce_riclassificato_overrides o
    JOIN public.cg_classificazione_voci cv ON cv.voce_chiave = o.voce_chiave AND cv.company_id = o.company_id
    WHERE o.company_id = v_company_id AND o.esercizio = p_anno
      AND (o.mese IS NULL OR o.mese BETWEEN p_mese_da AND p_mese_a)
    GROUP BY cv.macro_voce
  ),
  totali AS (
    SELECT cb.macro_voce, cb.tot + COALESCE(oa.tot, 0) AS valore
    FROM costi_base cb LEFT JOIN override_anno oa ON oa.macro_voce = cb.macro_voce
    UNION ALL
    SELECT oa.macro_voce, oa.tot FROM override_anno oa
    LEFT JOIN costi_base cb ON cb.macro_voce = oa.macro_voce WHERE cb.macro_voce IS NULL
  )
  SELECT
    COALESCE(sum(valore) FILTER (WHERE macro_voce='acquisti_materie'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_produttivi'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costo_personale'),     0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_commerciali'),   0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_amministrativi'),0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='oneri_tributari'),     0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='oneri_finanziari'),    0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='proventi_finanziari'), 0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='ricavi_extra'),        0),
    COALESCE(sum(valore) FILTER (WHERE macro_voce='costi_extra'),         0),
    (SELECT coalesce(sum(importo),0) FROM per_mese WHERE macro_voce IS NULL),
    (SELECT delta FROM personale), (SELECT presente FROM personale)
  INTO v_acquisti, v_costi_prod, v_costo_pers, v_costi_comm,
       v_costi_amm, v_oneri_trib, v_oneri_fin, v_prov_fin, v_ricavi_ex, v_costi_ex,
       v_costi_non_class, v_costo_pers_cedolini, v_has_cedolini
  FROM totali;
$blocco$ from inizio for fine-inizio);
    execute ddl;
  end loop;
end $patch$;
