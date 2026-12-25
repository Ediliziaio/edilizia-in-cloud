DO $capocantiere$
DECLARE
  v_oid   oid;
  v_def   text;
  v_da    integer;
  v_a     integer;
  c_inizio CONSTANT text := '  with voluti as (';
  c_fine   CONSTANT text := '  select count(*) into v_accessi from scritti;';
  c_nuovo  CONSTANT text := $nuovo$  -- capocantiere_segue_il_capo (20291226100000)
  -- Il capocantiere messo dalla programmazione segue il capo del giorno; quello messo a mano resta.
  with capi as (
    select distinct on (i.order_id) i.order_id, h.user_id
      from public.programmazione_interventi i
      join public.programmazione_persone p on p.intervento_id = i.id
      join public.hr_profili h on h.id = p.hr_profilo_id and h.id = i.capo_hr_profilo_id and h.user_id is not null
     where i.giornata_id = v_g.id and i.order_id is not null and private.programmazione_scope_cantiere(p_company_id,i.order_id,h.user_id)and private.programmazione_scope_fonte(p_company_id,to_jsonb(i),h.user_id)
     order by i.order_id, i.inizio nulls last, i.posizione, h.user_id
  )
  update public.order_campo_assignments a
     set is_capocantiere = false
    from capi c
   where a.order_id = c.order_id and a.company_id = p_company_id
     and a.is_capocantiere and a.da_programmazione and a.user_id <> c.user_id
     and not exists (select 1 from public.order_campo_assignments m
                      where m.order_id = c.order_id and m.user_id = c.user_id and not m.da_programmazione);

  with capi as (
    select distinct on (i.order_id) i.order_id, h.user_id
      from public.programmazione_interventi i
      join public.programmazione_persone p on p.intervento_id = i.id
      join public.hr_profili h on h.id = p.hr_profilo_id and h.id = i.capo_hr_profilo_id and h.user_id is not null
     where i.giornata_id = v_g.id and i.order_id is not null and private.programmazione_scope_cantiere(p_company_id,i.order_id,h.user_id)and private.programmazione_scope_fonte(p_company_id,to_jsonb(i),h.user_id)
     order by i.order_id, i.inizio nulls last, i.posizione, h.user_id
  ), voluti as (
    select distinct on (i.order_id, h.user_id)
           i.order_id, h.user_id,
           exists (select 1 from capi c where c.order_id = i.order_id and c.user_id = h.user_id)
           and not exists (select 1 from public.order_campo_assignments x
                            where x.order_id = i.order_id and x.is_capocantiere and x.user_id <> h.user_id) as capo
      from public.programmazione_interventi i
      join public.programmazione_persone p on p.intervento_id = i.id
      join public.hr_profili h on h.id = p.hr_profilo_id and h.user_id is not null
     where i.giornata_id = v_g.id and i.order_id is not null and private.programmazione_scope_cantiere(p_company_id,i.order_id,h.user_id)and private.programmazione_scope_fonte(p_company_id,to_jsonb(i),h.user_id)
     order by i.order_id, h.user_id
  ), scritti as (
    insert into public.order_campo_assignments
      (company_id, order_id, user_id, role_type, assigned_by, data_inizio, data_fine_prevista, is_capocantiere, note, da_programmazione)
    select p_company_id, v.order_id, v.user_id, 'employee', auth.uid(), p_giorno, p_giorno, v.capo,
           'Dalla programmazione del ' || to_char(p_giorno, 'DD/MM'), true
      from voluti v
    on conflict (order_id, user_id) do update
       set data_fine_prevista = greatest(coalesce(order_campo_assignments.data_fine_prevista, excluded.data_fine_prevista), excluded.data_fine_prevista),
           data_inizio = least(coalesce(order_campo_assignments.data_inizio, excluded.data_inizio), excluded.data_inizio),
           is_capocantiere = coalesce(order_campo_assignments.is_capocantiere, false) or excluded.is_capocantiere
     where order_campo_assignments.da_programmazione
    returning 1
  )
  select count(*) into v_accessi from scritti;$nuovo$;
BEGIN
  -- Gli OID variano tra ricostruzioni e database già installati.
  v_oid := private.programmazione_sorgente_nativa('public.programmazione_pubblica(uuid,date,integer)');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'capocantiere: programmazione_pubblica(uuid,date,integer) non trovata';
  END IF;
  v_def := pg_get_functiondef(v_oid);

  IF strpos(v_def, 'capocantiere_segue_il_capo (20291226100000)') > 0 THEN
    RAISE NOTICE 'capocantiere: già applicata';
    RETURN;
  END IF;

  IF (length(v_def) - length(replace(v_def, c_inizio, ''))) / length(c_inizio) <> 1
     OR (length(v_def) - length(replace(v_def, c_fine, ''))) / length(c_fine) <> 1 THEN
    RAISE EXCEPTION 'capocantiere: il blocco degli accessi non c''è una volta sola: la funzione viva non è quella letta';
  END IF;
  v_da := strpos(v_def, c_inizio);
  v_a  := strpos(v_def, c_fine) + length(c_fine);
  IF v_a <= v_da OR strpos(substr(v_def, v_da, v_a - v_da), 'on conflict (order_id, user_id) do update') = 0 THEN
    RAISE EXCEPTION 'capocantiere: il blocco degli accessi non ha la forma attesa';
  END IF;

  v_def := substr(v_def, 1, v_da - 1) || c_nuovo || substr(v_def, v_a);
  EXECUTE v_def;
  RAISE NOTICE 'capocantiere: programmazione_pubblica aggiornata';
END
$capocantiere$;
