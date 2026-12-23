-- Un F24 corretto si sommava a quello di prima: due versamenti e due scadenze da pagare per lo stesso mese, e i
-- contributi del datore contati due volte. Adesso chi lo carica dice quale corregge: il nuovo ne prende il posto, la
-- scadenza vecchia si annulla e il PDF di prima resta in archivio come sostituito. Se quello di prima risulta pagato
-- ci si ferma: prima si toglie il pagamento. Con l'occasione si registra la riga dell'INAIL, e il confronto con le
-- ritenute dei cedolini guarda solo le ritenute del mese (prima contava anche IRES, imposta sul TFR e rate del 730).

set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $patch$
declare v_def text; c record; v_quante int;
begin
  -- Il testo di questa funzione non è uguale dappertutto: in produzione è senza le righe di commento. Si tolgono prima
  -- di cominciare, così i punti da cambiare si trovano sempre e il risultato è lo stesso.
  v_def := pg_get_functiondef('public.paghe_registra_f24_corpo(uuid,text,jsonb)'::regprocedure);
  if strpos(v_def, 'v_corregge') = 0 then
    execute regexp_replace(v_def, '\n[ \t]*--[^\n]*', '', 'g');
  end if;

  for c in select * from (values
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 1,
     $a$  v_vecchio public.f24_versamenti;
$a$,
     $b$  v_vecchio public.f24_versamenti;
  v_corregge uuid[] := array(select x::uuid from jsonb_array_elements_text(coalesce(p_f24->'sostituisce', '[]')) x);
  v_prima uuid[] := '{}';
  v_personale boolean;
$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 2,
     $a$not in ('erario', 'inps', 'regioni', 'locali')$a$,
     $b$not in ('erario', 'inps', 'regioni', 'locali', 'inail')$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 3,
     $a$  select coalesce(sum(debito), 0) into v_erario
    from jsonb_to_recordset(p_f24->'righe') as x(sezione text, codice text, debito numeric)
   where x.sezione = 'erario' and x.codice not like '6%' and x.codice not in ('1038', '1040', '1041', '1012', '1019', '1020');
$a$,
     $b$  -- Solo le ritenute sulle paghe di questo mese: le stesse che stanno nelle buste.
  select coalesce(sum(debito) filter (where x.sezione = 'erario' and x.codice in ('1001', '1002', '1066', '1075')
                                        and coalesce(x.mese, v_mese) = v_mese and coalesce(x.anno, v_anno) = v_anno), 0),
         coalesce(bool_or(private.paghe_tributo_del_personale(x.sezione, x.codice, x.causale)), false)
    into v_erario, v_personale
    from jsonb_to_recordset(p_f24->'righe') as x(sezione text, codice text, causale text, mese int, anno int, debito numeric);
$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 4,
     $a$  select v.* into v_vecchio from public.f24_versamenti v
   where v.company_id = p_company and v.anno = v_anno and v.mese = v_mese
     and v.saldo = v_saldo and v.data_versamento = v_data and v.documento_id is distinct from v_doc.id
   order by v.created_at desc limit 1;
  if v_vecchio.id is not null then
    if exists (select 1 from public.scadenze s where s.id = v_vecchio.scadenza_id and s.status in ('pagata', 'parziale')) then
      return jsonb_build_object('duplicato', true, 'versamento_id', v_vecchio.id, 'scadenza_id', v_vecchio.scadenza_id,
                                'motivo', 'Questo F24 è già stato caricato e risulta pagato.');
    end if;
    update public.scadenze set status = 'annullata' where id = v_vecchio.scadenza_id and status = 'da_pagare';
    delete from public.f24_versamenti where id = v_vecchio.id;
  end if;

  select v.* into v_vecchio from public.f24_versamenti v where v.documento_id = v_doc.id;
  if v_vecchio.id is not null then
    if exists (select 1 from public.scadenze s where s.id = v_vecchio.scadenza_id and s.status in ('pagata', 'parziale')) then
      return jsonb_build_object('duplicato', true, 'versamento_id', v_vecchio.id, 'scadenza_id', v_vecchio.scadenza_id,
                                'motivo', 'Questo F24 è già registrato e risulta pagato.');
    end if;
    update public.scadenze set status = 'annullata' where id = v_vecchio.scadenza_id and status = 'da_pagare';
    delete from public.f24_versamenti where id = v_vecchio.id;
  end if;
$a$,
     $b$  -- Il nuovo prende il posto dello stesso F24 già caricato, dello stesso documento registrato di nuovo e di quelli che
  -- corregge, se sono ancora da pagare. Se risultano pagati non si crea niente.
  for v_vecchio in
    select v.* from public.f24_versamenti v
     where v.company_id = p_company
       and (v.id = any(v_corregge) or v.documento_id = v_doc.id
            or (v.anno = v_anno and v.mese = v_mese and v.saldo = v_saldo and v.data_versamento = v_data))
     order by v.created_at desc for update
  loop
    if v_vecchio.id = any(v_corregge) and (v_vecchio.anno, v_vecchio.mese) is distinct from (v_anno, v_mese) then
      raise exception 'L''F24 da correggere è di un altro mese' using errcode = 'P0001';
    end if;
    if exists (select 1 from public.scadenze s where s.id = v_vecchio.scadenza_id and s.status in ('pagata', 'parziale')) then
      if v_vecchio.id = any(v_corregge) then
        raise exception 'L''F24 da correggere risulta pagato: togli prima il pagamento dallo Scadenzario' using errcode = 'P0001';
      end if;
      return jsonb_build_object('duplicato', true, 'versamento_id', v_vecchio.id, 'scadenza_id', v_vecchio.scadenza_id,
                                'motivo', case when v_vecchio.documento_id = v_doc.id then 'Questo F24 è già registrato e risulta pagato.'
                                               else 'Questo F24 è già stato caricato e risulta pagato.' end);
    end if;
    v_prima := v_prima || v_vecchio.id;
  end loop;
  if not v_corregge <@ v_prima then
    raise exception 'L''F24 da correggere non c''è più: ricarica la pagina e riprova' using errcode = 'P0001';
  end if;
  -- Prima si annulla la scadenza vecchia, poi nasce la nuova: così la previsione di cassa segue quella giusta.
  update public.scadenze s set status = 'annullata',
         notes = concat_ws(' ', nullif(s.notes, ''), 'Annullata: al suo posto c''è l''F24 caricato il ' || to_char(now() at time zone 'Europe/Rome', 'DD/MM/YYYY') || '.')
    from public.f24_versamenti v
   where v.id = any(v_prima) and s.id = v.scadenza_id and s.company_id = p_company and s.status = 'da_pagare';
  -- Un documento ha un solo versamento: quello registrato di nuovo lo lascia al nuovo.
  update public.f24_versamenti set documento_id = null where id = any(v_prima) and documento_id = v_doc.id;
$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 5,
     $a$          case when v_rit_ced > 0 then round(v_rit_ced, 2) end, round(v_erario, 2),
          case when v_rit_ced > 0 then abs(v_rit_ced - v_erario) < 0.01 end,
          v_quadra, v_avvisi)
  returning id into v_vers;
$a$,
     $b$          case when v_personale and v_rit_ced > 0 then round(v_rit_ced, 2) end, round(v_erario, 2),
          case when v_personale and v_rit_ced > 0 then abs(v_rit_ced - v_erario) < 0.01 end,
          v_quadra, v_avvisi)
  returning id into v_vers;

  if v_prima <> '{}' then
    update public.paghe_prospetti set versamento_id = v_vers where versamento_id = any(v_prima);
    update public.hr_paghe_documenti d set sostituito_da = v_doc.id
      from public.f24_versamenti v where v.id = any(v_prima) and d.id = v.documento_id and d.company_id = p_company and d.id <> v_doc.id;
    delete from public.f24_versamenti where id = any(v_prima);
  end if;
$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 6,
     $a$when 'regioni' then 'regione' else 'tributi locali' end)$a$,
     $b$when 'regioni' then 'regione' when 'inail' then 'INAIL' else 'tributi locali' end)$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 7,
     $a$jsonb_build_object('f24', p_f24, 'f24_versamento_id', v_vers)$a$,
     $b$jsonb_build_object('f24', p_f24 - 'sostituisce', 'f24_versamento_id', v_vers)$b$),
    ('public.paghe_registra_f24_corpo(uuid,text,jsonb)', 8,
     $a$  return jsonb_build_object('duplicato', false, 'versamento_id', v_vers,$a$,
     $b$  return jsonb_build_object('duplicato', false, 'sostituiti', cardinality(v_prima), 'versamento_id', v_vers,$b$),
    -- I contributi del datore sono quelli del mese: un arretrato pagato con lo stesso F24 non li aumenta.
    ('private.stipendio_contributi_datore_ripartisci(uuid,integer,integer)', 1,
     $a$ and r.sezione = 'inps' and r.causale = 'DM10';$a$,
     $b$ and r.sezione = 'inps' and r.causale = 'DM10'
     and coalesce(r.mese, p_mese) = p_mese and coalesce(r.anno, p_anno) = p_anno;$b$)
  ) z(funzione, n, prima, dopo) order by funzione, n loop
    v_def := pg_get_functiondef(c.funzione::regprocedure);
    if strpos(v_def, c.dopo) > 0 then continue; end if;
    v_quante := (length(v_def) - length(replace(v_def, c.prima, ''))) / length(c.prima);
    if v_quante <> 1 then raise exception '%: il punto % c''è % volte invece di una', c.funzione, c.n, v_quante; end if;
    execute replace(v_def, c.prima, c.dopo);
  end loop;
end $patch$;
