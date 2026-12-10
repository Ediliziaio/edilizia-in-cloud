-- F24 del consulente: il confronto con le ritenute dei cedolini include i collaboratori (senza scheda dipendente).
-- Solo la funzione; idempotente (CREATE OR REPLACE).

-- ── Registrazione di un F24 letto dal PDF ──────────────────────────────────
-- p_f24: { righe: [{sezione, codice, causale, ente, rateazione, mese, anno, debito, credito, pagina}],
--          dataVersamento, mese, anno, avvisi[], quadra }
-- I totali si ricalcolano qui dalle righe: quelli del browser non si prendono per buoni.
create or replace function public.paghe_registra_f24(p_company uuid, p_file_path text, p_f24 jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc public.hr_paghe_documenti;
  r jsonb;
  v_anno int;
  v_mese int;
  v_data date;
  v_deb numeric(14,2) := 0;
  v_cred numeric(14,2) := 0;
  v_saldo numeric(14,2);
  v_rit_ced numeric(14,2);
  v_erario numeric(14,2);
  v_avvisi jsonb := coalesce(p_f24->'avvisi', '[]'::jsonb);
  v_quadra boolean := coalesce((p_f24->>'quadra')::boolean, false);
  v_vers uuid;
  v_scad uuid;
  v_vecchio public.f24_versamenti;
  v_sezioni text[];
  v_desc text;
  v_nomi_mese text[] := '{gennaio,febbraio,marzo,aprile,maggio,giugno,luglio,agosto,settembre,ottobre,novembre,dicembre}';
begin
  if p_company is null or not (public.e_amministratore_di(p_company) or public.has_role(auth.uid(), 'super_admin'::public.app_role)) then
    raise exception 'Solo il titolare può registrare un F24' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_f24->'righe') is distinct from 'array' or jsonb_array_length(p_f24->'righe') not between 1 and 200 then
    raise exception 'F24 senza righe leggibili' using errcode = 'P0001';
  end if;

  select * into v_doc from public.hr_paghe_documenti
   where company_id = p_company and file_path = p_file_path and tipo = 'f24';
  if v_doc.id is null then
    raise exception 'Documento F24 non trovato in questa azienda' using errcode = 'P0001';
  end if;

  for r in select value from jsonb_array_elements(p_f24->'righe') loop
    if (r->>'sezione') not in ('erario', 'inps', 'regioni', 'locali')
       or coalesce((r->>'debito')::numeric, 0) < 0 or coalesce((r->>'credito')::numeric, 0) < 0
       or coalesce((r->>'debito')::numeric, 0) > 1000000000 or coalesce((r->>'credito')::numeric, 0) > 1000000000 then
      raise exception 'Riga F24 non valida' using errcode = 'P0001';
    end if;
    v_deb := v_deb + coalesce((r->>'debito')::numeric, 0);
    v_cred := v_cred + coalesce((r->>'credito')::numeric, 0);
  end loop;
  v_saldo := round(v_deb - v_cred, 2);
  v_deb := round(v_deb, 2);
  v_cred := round(v_cred, 2);

  v_anno := coalesce(nullif(p_f24->>'anno', '')::int, v_doc.anno);
  v_mese := coalesce(nullif(p_f24->>'mese', '')::int, v_doc.mese);
  if v_anno is null or v_mese is null or v_mese not between 1 and 12 then
    raise exception 'Periodo dell''F24 non riconosciuto' using errcode = 'P0001';
  end if;

  -- La data stampata nel riquadro della banca è il giorno del versamento; se manca o è
  -- fuori da un intorno ragionevole del periodo, vale la regola di sempre (16 del mese dopo).
  v_data := nullif(p_f24->>'dataVersamento', '')::date;
  if v_data is null or v_data < make_date(v_anno, v_mese, 1) or v_data > make_date(v_anno, v_mese, 1) + interval '4 months' then
    v_data := public.giorno_lavorativo_successivo((make_date(v_anno, v_mese, 1) + interval '1 month')::date + 15);
    v_avvisi := v_avvisi || to_jsonb('Data di versamento non letta: presa la scadenza ordinaria (16 del mese dopo).'::text);
  end if;

  select coalesce(sum(debito), 0) into v_erario
    from jsonb_to_recordset(p_f24->'righe') as x(sezione text, codice text, debito numeric)
   where x.sezione = 'erario' and x.codice not like '6%' and x.codice not in ('1038', '1040', '1041', '1012', '1019', '1020');
  select coalesce(sum(ritenute_irpef), 0) into v_rit_ced from public.hr_cedolini
   where company_id = p_company and anno = v_anno and mese = v_mese;
  -- Anche i collaboratori (nessuna scheda dipendente) entrano nelle ritenute del 1001: le loro
  -- ritenute stanno nel documento della busta, non in hr_cedolini.
  v_rit_ced := v_rit_ced + coalesce((
    select sum(nullif(d.dati->>'ritenute_irpef', '')::numeric) from public.hr_paghe_documenti d
     where d.company_id = p_company and d.tipo = 'cedolino' and d.anno = v_anno and d.mese = v_mese
       and d.cedolino_id is null and d.sostituito_da is null), 0);

  -- Lo stesso F24 caricato due volte: se il precedente è ancora da pagare lo si sostituisce,
  -- se è già pagato non si crea niente.
  select v.* into v_vecchio from public.f24_versamenti v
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

  -- Stesso documento registrato di nuovo (riprova): si rifà da capo, se non è già pagato.
  select v.* into v_vecchio from public.f24_versamenti v where v.documento_id = v_doc.id;
  if v_vecchio.id is not null then
    if exists (select 1 from public.scadenze s where s.id = v_vecchio.scadenza_id and s.status in ('pagata', 'parziale')) then
      return jsonb_build_object('duplicato', true, 'versamento_id', v_vecchio.id, 'scadenza_id', v_vecchio.scadenza_id,
                                'motivo', 'Questo F24 è già registrato e risulta pagato.');
    end if;
    update public.scadenze set status = 'annullata' where id = v_vecchio.scadenza_id and status = 'da_pagare';
    delete from public.f24_versamenti where id = v_vecchio.id;
  end if;

  insert into public.f24_versamenti (company_id, documento_id, anno, mese, data_versamento, totale_debiti, totale_crediti, saldo,
                                     ritenute_cedolini, erario_ritenute, quadra_cedolini, quadra_letto, avvisi)
  values (p_company, v_doc.id, v_anno, v_mese, v_data, v_deb, v_cred, v_saldo,
          case when v_rit_ced > 0 then round(v_rit_ced, 2) end, round(v_erario, 2),
          case when v_rit_ced > 0 then abs(v_rit_ced - v_erario) < 0.01 end,
          v_quadra, v_avvisi)
  returning id into v_vers;

  insert into public.f24_versamenti_righe (versamento_id, company_id, sezione, codice, causale, ente, rateazione, mese, anno, debito, credito, pagina)
  select v_vers, p_company, x.sezione, x.codice, nullif(x.causale, ''), nullif(x.ente, ''), nullif(x.rateazione, ''),
         x.mese, x.anno, round(coalesce(x.debito, 0), 2), round(coalesce(x.credito, 0), 2), x.pagina
    from jsonb_to_recordset(p_f24->'righe') as x(sezione text, codice text, causale text, ente text, rateazione text,
                                                  mese int, anno int, debito numeric, credito numeric, pagina int);

  -- Una sola scadenza per il saldo, nello Scadenzario e nell'abbinamento bancario.
  if v_saldo > 0 then
    select array_agg(distinct case x.sezione when 'erario' then 'erario' when 'inps' then 'INPS'
                                              when 'regioni' then 'regione' else 'tributi locali' end)
      into v_sezioni from jsonb_to_recordset(p_f24->'righe') as x(sezione text);
    v_desc := format('F24 %s %s — %s', v_nomi_mese[v_mese], v_anno, array_to_string(v_sezioni, ', '));
    -- direction è una colonna generata dal tipo: per una scadenza fiscale vale «uscita».
    insert into public.scadenze (company_id, tipo, description, amount, due_date, status, is_auto_generated, auto_source, notes)
    values (p_company, 'scadenza_fiscale', v_desc, v_saldo, v_data, 'da_pagare', true, 'f24_documento',
            'Da F24 del consulente (' || v_doc.titolo || '). Versamento ' || to_char(v_data, 'DD/MM/YYYY') || '.')
    returning id into v_scad;
    update public.f24_versamenti set scadenza_id = v_scad where id = v_vers;
  else
    v_avvisi := v_avvisi || to_jsonb('Saldo a zero o a credito: non c''è niente da versare.'::text);
    update public.f24_versamenti set avvisi = v_avvisi where id = v_vers;
  end if;

  update public.hr_paghe_documenti set dati = coalesce(dati, '{}'::jsonb) || jsonb_build_object('f24', p_f24, 'f24_versamento_id', v_vers)
   where id = v_doc.id;

  return jsonb_build_object('duplicato', false, 'versamento_id', v_vers, 'scadenza_id', v_scad, 'saldo', v_saldo,
                            'data_versamento', v_data, 'quadra_letto', v_quadra, 'avvisi', v_avvisi,
                            'ritenute_cedolini', v_rit_ced, 'erario_ritenute', v_erario);
end;
$$;

comment on function public.paghe_registra_f24(uuid, text, jsonb) is
  'Registra un F24 letto dal PDF del consulente: righe, scadenza fiscale per il saldo, confronto con le ritenute dei cedolini. Solo titolare; idempotente.';

revoke all on function public.paghe_registra_f24(uuid, text, jsonb) from public, anon;
grant execute on function public.paghe_registra_f24(uuid, text, jsonb) to authenticated, service_role;
