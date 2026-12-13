-- Affidamenti distinti per attività: mantiene i wrapper e le quote storiche.
-- Non sostituire i wrapper pubblici dei permessi con funzioni SECURITY DEFINER.
-- Si conservano firma, owner, ACL, security e controlli dei corpi realmente presenti.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';
alter table public.subappalto_affidamenti add column if not exists attivita text not null default '';
alter table public.subappalto_affidamenti drop constraint if exists affidamenti_attivita_valida;
alter table public.subappalto_affidamenti add constraint affidamenti_attivita_valida
  check (length(attivita) <= 120 and attivita = trim(regexp_replace(attivita, '\s+', ' ', 'g')));
comment on column public.subappalto_affidamenti.attivita is
  'Attività sulla voce: le quote della stessa attività condividono il limite di quantità. Vuoto mantiene il comportamento precedente.';

-- crea: applica la stessa regola sia al percorso ordinario sia a quello RLS.
do $patch$
declare f record; d text; n integer := 0; prezzo_privato boolean;
begin
  for f in select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname in ('public','private') and p.prosrc like '%' || $old$v_gia from public.subappalto_affidamenti$old$ || '%'
  loop
    d := pg_get_functiondef(f.oid);
    if position($done$v_attivita text;$done$ in d)>0 then n := n + 1; continue; end if;
    prezzo_privato := position('private.affidamento_prezzo_proposto' in d) > 0;
    d := replace(d, 'private.affidamento_prezzo_proposto', 'public.affidamento_prezzo_proposto');
    if position($old$  n_affidate int := 0;$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$  n_affidate int := 0;$old$, $new$  v_attivita text;
  n_affidate int := 0;$new$);
    if position($old$  for r in select value from jsonb_array_elements(p_voci) loop$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$  for r in select value from jsonb_array_elements(p_voci) loop$old$, $new$  for r in select value from jsonb_array_elements(p_voci) order by value->>'voce_id' loop
    v_attivita := trim(regexp_replace(coalesce(r->>'attivita', ''), '\s+', ' ', 'g'));
    if length(v_attivita) > 120 then
      raise exception using errcode = '22023', message = 'L’attività può contenere al massimo 120 caratteri.';
    end if;$new$);
    if position($old$where a.voce_id = v_voce.id;$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$where a.voce_id = v_voce.id;$old$, $new$where a.voce_id = v_voce.id and lower(a.attivita) = lower(v_attivita);$new$);
    if position($old$    select * into v_prezzo from public.affidamento_prezzo_proposto(v_voce.id, p_subappaltatore);$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$    select * into v_prezzo from public.affidamento_prezzo_proposto(v_voce.id, p_subappaltatore);$old$, $new$    if v_attivita = '' then
      select * into v_prezzo from public.affidamento_prezzo_proposto(v_voce.id, p_subappaltatore);
    else
      select null::numeric as prezzo, 'manuale'::text as origine, null::uuid as variante into v_prezzo;
    end if;$new$);
    if position($old$and a.stato = 'bozza';$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$and a.stato = 'bozza';$old$, $new$and a.stato = 'bozza' and lower(a.attivita) = lower(v_attivita);$new$);
    if position($old$variante_id, comprende)
      values$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$variante_id, comprende)
      values$old$, $new$variante_id, comprende, attivita)
      values$new$);
    if position($old$v_prezzo.variante, p_comprende);$old$ in d) = 0 then raise exception 'Corpo crea inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$v_prezzo.variante, p_comprende);$old$, $new$v_prezzo.variante, p_comprende, v_attivita);$new$);
    if prezzo_privato then d := replace(d, 'public.affidamento_prezzo_proposto', 'private.affidamento_prezzo_proposto'); end if;
    execute d;
    n := n + 1;
  end loop;
  if n < 1 then raise exception 'Nessuna funzione crea aggiornata: verificare lo schema corrente'; end if;
end $patch$;

-- modifica: applica la stessa regola sia al percorso ordinario sia a quello RLS.
do $patch$
declare f record; d text; n integer := 0;
begin
  for f in select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname in ('public','private') and (p.prosrc like '%' || $old$where voce_id = v_a.voce_id and id <> p_id;$old$ || '%' or position($done$where voce_id = v_a.voce_id and id <> p_id and lower(attivita) = lower(v_a.attivita);$done$ in p.prosrc)>0)
  loop
    d := pg_get_functiondef(f.oid);
    if position($done$where voce_id = v_a.voce_id and id <> p_id and lower(attivita) = lower(v_a.attivita);$done$ in d)>0 then n := n + 1; continue; end if;
    if position($old$where voce_id = v_a.voce_id and id <> p_id;$old$ in d) = 0 then raise exception 'Corpo modifica inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$where voce_id = v_a.voce_id and id <> p_id;$old$, $new$where voce_id = v_a.voce_id and id <> p_id and lower(attivita) = lower(v_a.attivita);$new$);
    execute d;
    n := n + 1;
  end loop;
  if n < 1 then raise exception 'Nessuna funzione modifica aggiornata: verificare lo schema corrente'; end if;
end $patch$;

-- contratto: applica la stessa regola sia al percorso ordinario sia a quello RLS.
do $patch$
declare f record; d text; n integer := 0;
begin
  for f in select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname in ('public','private') and (p.prosrc like '%' || $old$where a.voce_id = v_a.voce_id and a.id <> v_a.id;$old$ || '%' or position($done$where a.voce_id = v_a.voce_id and a.id <> v_a.id and lower(a.attivita) = lower(v_a.attivita);$done$ in p.prosrc)>0)
  loop
    d := pg_get_functiondef(f.oid);
    if position($done$where a.voce_id = v_a.voce_id and a.id <> v_a.id and lower(a.attivita) = lower(v_a.attivita);$done$ in d)>0 then n := n + 1; continue; end if;
    if position($old$where a.voce_id = v_a.voce_id and a.id <> v_a.id;$old$ in d) = 0 then raise exception 'Corpo contratto inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$where a.voce_id = v_a.voce_id and a.id <> v_a.id;$old$, $new$where a.voce_id = v_a.voce_id and a.id <> v_a.id and lower(a.attivita) = lower(v_a.attivita);$new$);
    execute d;
    n := n + 1;
  end loop;
  if n < 1 then raise exception 'Nessuna funzione contratto aggiornata: verificare lo schema corrente'; end if;
end $patch$;

-- variante: applica la stessa regola sia al percorso ordinario sia a quello RLS.
do $patch$
declare f record; d text; n integer := 0;
begin
  for f in select p.oid from pg_proc p join pg_namespace ns on ns.oid=p.pronamespace
    where ns.nspname in ('public','private') and (p.prosrc like '%' || $old$where x.voce_id = a.voce_id and x.id <> a.id;$old$ || '%' or position($done$where x.voce_id = a.voce_id and x.id <> a.id and lower(x.attivita) = lower(a.attivita);$done$ in p.prosrc)>0)
  loop
    d := pg_get_functiondef(f.oid);
    if position($done$where x.voce_id = a.voce_id and x.id <> a.id and lower(x.attivita) = lower(a.attivita);$done$ in d)>0 then n := n + 1; continue; end if;
    if position($old$where x.voce_id = a.voce_id and x.id <> a.id;$old$ in d) = 0 then raise exception 'Corpo variante inatteso: %', f.oid::regprocedure; end if;
    d := replace(d, $old$where x.voce_id = a.voce_id and x.id <> a.id;$old$, $new$where x.voce_id = a.voce_id and x.id <> a.id and lower(x.attivita) = lower(a.attivita);$new$);
    if position($old$select v.quantita, v.descrizione, v.unita, v.phase_id into$old$ in d) = 0 then raise exception 'Descrizione variante inattesa'; end if;
    d := replace(d, $old$select v.quantita, v.descrizione, v.unita, v.phase_id into$old$,
      $new$select v.quantita, concat_ws(' · ', v.descrizione, nullif(a.attivita, '')), v.unita, v.phase_id into$new$);
    execute d;
    n := n + 1;
  end loop;
  if n < 1 then raise exception 'Nessuna funzione variante aggiornata: verificare lo schema corrente'; end if;
end $patch$;

commit;
