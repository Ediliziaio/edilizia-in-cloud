-- La regola è «chi DICHIARA deve dire quanto», non «questo rapportino non si tocca più».
--
-- Com'era scritta in 20290830160000 bloccava anche l'ufficio che corregge le ore di un rapportino
-- scritto PRIMA che l'interruttore si accendesse: quel rapportino non ha il «quanto», non può
-- averlo, e la correzione riscrive `fasi_lavorate` (vedi `CorreggiRapportino.tsx`, che rinormalizza
-- ogni fase). Una regola nuova avrebbe reso incorreggibile tutto lo storico, e nessun test lo
-- diceva: l'ho visto leggendo chi altro scrive quella colonna, non il mio codice.
--
-- Quindi l'ufficio vero — un utente con `can_edit_orders` sulla sua azienda — passa. NON passa il
-- service role: WhatsApp, Silvio e gli script scrivono AL POSTO del cantiere, ed è esattamente il
-- caso per cui il controllo sta nel database e non nello schermo.
--
-- Provato il 09/12/2026 in transazioni annullate, su DEMO2-0025:
--   service role, senza il «quanto»                → ancora rifiutato
--   ufficio che corregge le ore di un vecchio      → passa
set local lock_timeout = '3s';
set local statement_timeout = '60s';

create or replace function public.campo_rapportino_avanzamento_regole()
returns trigger language plpgsql security definer set search_path to '' as $$
declare
  v_obbligatoria boolean;
  v_voce jsonb;
  v_nome text;
  v_voci integer;
  v_dette integer;
begin
  if new.fasi_lavorate is null or jsonb_typeof(new.fasi_lavorate) <> 'array'
     or jsonb_array_length(new.fasi_lavorate) = 0 then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.fasi_lavorate is not distinct from old.fasi_lavorate then
    return new;
  end if;

  -- L'ufficio corregge; il cantiere dichiara. La regola vale su chi dichiara.
  if auth.uid() is not null and coalesce(auth.role(), '') <> 'service_role'
     and coalesce(public.has_permission_for_company(auth.uid(), 'can_edit_orders', new.company_id), false) then
    return new;
  end if;

  select coalesce((m.schema->'avanzamento'->>'quantita_obbligatoria')::boolean, false)
    into v_obbligatoria
    from public.moduli_cantiere m
   where m.id = private.modulo_cantiere_risolvi(new.order_id, 'rapportino');
  if not coalesce(v_obbligatoria, false) then return new; end if;

  for v_voce in select value from jsonb_array_elements(new.fasi_lavorate) loop
    if jsonb_typeof(v_voce) <> 'object' or coalesce(v_voce->>'phase_id', '') = '' then continue; end if;

    -- Quante voci ha questa lavorazione sulla commessa: zero vuol dire niente da misurare.
    select count(*) into v_voci
      from public.order_work_subphases s
     where s.phase_id = (v_voce->>'phase_id')::uuid;
    if coalesce(v_voci, 0) = 0 then continue; end if;

    -- Quante ne ha dichiarate: finita, o avanzata di una quantità o di una percentuale.
    select coalesce(jsonb_array_length(case when jsonb_typeof(v_voce->'sottofasi_fatte') = 'array'
                                            then v_voce->'sottofasi_fatte' else '[]'::jsonb end), 0)
         + coalesce((select count(*) from jsonb_array_elements(
                       case when jsonb_typeof(v_voce->'sottofasi_avanzate') = 'array'
                            then v_voce->'sottofasi_avanzate' else '[]'::jsonb end) a
                      where coalesce((nullif(btrim(coalesce(a.value->>'quantita', '')), ''))::numeric, 0) > 0
                         or coalesce((nullif(btrim(coalesce(a.value->>'percentuale', '')), ''))::numeric, 0) > 0), 0)
      into v_dette;
    if coalesce(v_dette, 0) > 0 then continue; end if;

    select w.name into v_nome from public.order_work_phases w where w.id = (v_voce->>'phase_id')::uuid;
    raise exception 'Su questo cantiere bisogna dichiarare quanto si è fatto: «%» non lo dice.',
      coalesce(nullif(btrim(coalesce(v_voce->>'nome', v_nome, '')), ''), 'una lavorazione')
      using errcode = '23514';
  end loop;

  return new;
end $$;
