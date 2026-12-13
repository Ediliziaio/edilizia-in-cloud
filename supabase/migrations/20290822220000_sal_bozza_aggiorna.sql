-- La bozza di un SAL si modifica (07/12/2026).
--
-- Finora una bozza si poteva solo emettere o cancellare: per cambiare una percentuale si buttava il
-- verbale e lo si rifaceva da capo. Il database le voci di una bozza le lasciava già cambiare
-- (private.sal_voci_controlla blocca solo i SAL emessi); mancava un modo di farlo tutto insieme.
--
-- sal_bozza_aggiorna sostituisce in UNA transazione note, rata, voci e dettaglio per sottofase, e
-- ricalcola il totale con la stessa formula della colonna generata (round(importo × % / 100, 2) voce
-- per voce). Se una voce non passa, non cambia niente: niente bozza rimasta senza voci.
--
-- SECURITY INVOKER: valgono le regole di chi chiama (private.puo_scrivere_sal su sal_records,
-- sal_voci e sal_voci_sottofasi) e i trigger di blindatura. Nessuna RETURNING sulle righe appena
-- inserite (vedi CLAUDE.md, «La riga appena creata non esiste ancora»).

create or replace function public.sal_bozza_aggiorna(
  p_sal_id uuid,
  p_note text,
  p_installment_id uuid,
  p_voci jsonb
) returns numeric
language plpgsql
security invoker
set search_path = ''
as $$
declare
  s record;
  v jsonb;
  d jsonb;
  v_voce_id uuid;
  v_importo numeric;
  v_pct numeric;
  v_totale numeric := 0;
  i int := 0;
  j int;
begin
  if p_voci is null or jsonb_typeof(p_voci) <> 'array' or jsonb_array_length(p_voci) = 0 then
    raise exception 'Aggiungi almeno una voce di avanzamento.' using errcode = '22023';
  end if;

  select r.id, r.stato, r.numero_sal, r.order_id into s
    from public.sal_records r where r.id = p_sal_id for update;
  if not found then
    raise exception 'SAL non trovato o non modificabile.' using errcode = '42501';
  end if;
  if s.stato <> 'bozza' then
    raise exception 'Il SAL n. % è %: si modifica solo una bozza.', s.numero_sal, s.stato using errcode = '42501';
  end if;

  delete from public.sal_voci where sal_id = p_sal_id;  -- il dettaglio per sottofase va in cascata

  for v in select * from jsonb_array_elements(p_voci) loop
    i := i + 1;
    v_importo := (v->>'importo_contrattuale')::numeric;
    v_pct := (v->>'percentuale_avanzamento')::numeric;
    if coalesce(btrim(v->>'descrizione'), '') = '' then
      raise exception 'Voce %: scrivi la descrizione o rimuovi la riga.', i using errcode = '22023';
    end if;
    if v_importo is null or v_importo < 0 then
      raise exception 'Voce %: inserisci l''importo contrattuale netto, anche zero se previsto.', i using errcode = '22023';
    end if;
    if v_pct is null or v_pct < 0 or v_pct > 100 then
      raise exception 'Voce %: l''avanzamento deve essere tra 0 e 100%%.', i using errcode = '22023';
    end if;
    v_voce_id := gen_random_uuid();
    insert into public.sal_voci (id, sal_id, descrizione, importo_contrattuale, percentuale_avanzamento, note, fase_id)
    values (v_voce_id, p_sal_id, btrim(v->>'descrizione'), v_importo, v_pct,
            nullif(btrim(coalesce(v->>'note', '')), ''), nullif(v->>'fase_id', '')::uuid);
    v_totale := v_totale + round(v_importo * v_pct / 100, 2);

    j := 0;
    for d in select * from jsonb_array_elements(coalesce(v->'sottofasi', '[]'::jsonb)) loop
      insert into public.sal_voci_sottofasi (voce_id, sottofase_id, posizione, descrizione, unita,
        quantita_contratto, quantita_a_oggi, importo_contrattuale, percentuale_avanzamento)
      values (v_voce_id, nullif(d->>'sottofase_id', '')::uuid, coalesce((d->>'posizione')::int, j),
        btrim(d->>'descrizione'), nullif(d->>'unita', ''),
        (d->>'quantita_contratto')::numeric, (d->>'quantita_a_oggi')::numeric,
        (d->>'importo_contrattuale')::numeric, (d->>'percentuale_avanzamento')::numeric);
      j := j + 1;
    end loop;
  end loop;

  update public.sal_records
     set importo_totale = v_totale,
         note = nullif(btrim(coalesce(p_note, '')), ''),
         installment_id = p_installment_id
   where id = p_sal_id;

  return v_totale;
end
$$;

revoke all on function public.sal_bozza_aggiorna(uuid, text, uuid, jsonb) from public, anon;
grant execute on function public.sal_bozza_aggiorna(uuid, text, uuid, jsonb) to authenticated;
