-- Le ore di chi non è a registro: la persona a nome libero nel rapportino dell'ufficio
-- ───────────────────────────────────────────────────────────────────────────────────
-- 29/11/2026. Fino a oggi «Chi ha lavorato» accettava solo un dipendente dell'anagrafica o una
-- ditta già agganciata alla commessa: `ufficio_crea_rapportini` rifiutava ogni altra riga con
-- «Ogni presenza è una persona o una ditta». Risultato: l'interinale di una settimana, l'operaio
-- della ditta mandato all'ultimo, il titolare che è andato a dare una mano — nessuno di loro aveva
-- un posto dove mettere le ore, e quelle ore non arrivavano né al giornale né al rendiconto.
--
-- Da qui una presenza può essere anche un nome scritto a mano. Ore sì, costo no: senza anagrafica
-- non c'è un costo orario da applicare, esattamente come per le ditte, e il rapportino lo dice.
-- `rapportino_correggi` già accettava queste righe (controlla gli id solo se ci sono): cambia solo
-- la creazione.
--
-- Il resto della funzione è identico alla versione viva del 29/11/2026, riportato qui perché
-- `CREATE OR REPLACE` vuole il corpo intero.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

create or replace function public.ufficio_crea_rapportini(p_order_id uuid, p_rapportini jsonb)
returns integer
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  c uuid;
  assegnata uuid;
  r jsonb;
  x jsonb;
  v_autore uuid;
  v_giorno date;
  v_fasi jsonb;
  v_presenze jsonb;
  v_foto jsonb;
  v_materiali jsonb;
  v_mezzi jsonb;
  v_campi jsonb;
  v_ore numeric;
  v_prefisso text;
  n integer := 0;
  v_id uuid;
  v_voci jsonb;
begin
  if auth.uid() is null or public.utente_bloccato() or public.utente_e_cliente_esterno() then
    raise exception 'Sessione non autorizzata.' using errcode = '42501';
  end if;
  select company_id, assigned_to into c, assegnata from public.orders where id = p_order_id and deleted_at is null;
  if c is null then
    raise exception 'Commessa non trovata.' using errcode = 'P0002';
  end if;
  perform public.assert_company_access(c);
  if public.has_permission_for_company(auth.uid(), 'can_edit_orders', c) is not true
     or public.has_permission_for_company(auth.uid(), 'can_view_orders', c) is not true
     or public.has_permission_for_company(auth.uid(), 'can_view_giornale_lavori', c) is not true
     or public.check_office_visibility(auth.uid(), assegnata) is not true then
    raise exception 'Non hai il permesso di scrivere rapportini su questa commessa.' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rapportini) is distinct from 'array' or jsonb_array_length(p_rapportini) = 0 or jsonb_array_length(p_rapportini) > 31 then
    raise exception 'Da 1 a 31 rapportini alla volta.' using errcode = '22023';
  end if;
  v_prefisso := '/campo-rapportini/' || c::text || '/' || p_order_id::text || '/';

  for r in select value from jsonb_array_elements(p_rapportini) loop
    v_giorno := nullif(r->>'data_lavoro', '')::date;
    if v_giorno is null or v_giorno > (now() at time zone 'Europe/Rome')::date then
      raise exception 'Ogni rapportino ha una data, non nel futuro.' using errcode = '22023';
    end if;
    if btrim(coalesce(r->>'descrizione', '')) = '' then
      raise exception 'Scrivi cosa si è fatto il %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    v_autore := coalesce(nullif(r->>'autore', '')::uuid, auth.uid());
    if v_autore <> auth.uid() and not exists (
      select 1 from public.order_campo_assignments a where a.order_id = p_order_id and a.user_id = v_autore
    ) then
      raise exception 'La persona scelta non lavora su questa commessa con l''app.' using errcode = '42501';
    end if;

    v_fasi := coalesce(r->'fasi_lavorate', '[]'::jsonb);
    if jsonb_typeof(v_fasi) <> 'array' or exists (
      select 1 from jsonb_array_elements(v_fasi) e
       where not exists (select 1 from public.order_work_phases f where f.id::text = e->>'phase_id' and f.order_id = p_order_id)
    ) then
      raise exception 'Una fase del rapportino del % non è di questa commessa.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    -- Chi ha lavorato e quante ore: dipendenti, ditte dell'azienda, oppure un nome scritto a mano
    -- (29/11/2026). Ore da 0 a 24 per tutti.
    v_presenze := coalesce(r->'presenze', '[]'::jsonb);
    if jsonb_typeof(v_presenze) <> 'array' or jsonb_array_length(v_presenze) > 60 then
      raise exception 'Presenze non valide il %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    for x in select value from jsonb_array_elements(v_presenze) loop
      begin
        v_ore := (x->>'ore')::numeric;
      exception when others then
        v_ore := null;
      end;
      if v_ore is null or v_ore < 0 or v_ore > 24 then
        raise exception 'Le ore di % il % vanno da 0 a 24.', coalesce(x->>'nome', 'una persona'), to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      if nullif(x->>'employee_id', '') is not null then
        if not exists (select 1 from public.employees e where e.id::text = x->>'employee_id' and e.company_id = c) then
          raise exception 'Una persona del % non è della tua azienda.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '42501';
        end if;
      elsif nullif(x->>'subappaltatore_id', '') is not null then
        if not exists (select 1 from public.subappaltatori s where s.id::text = x->>'subappaltatore_id' and s.company_id = c) then
          raise exception 'Una ditta del % non è della tua azienda.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '42501';
        end if;
      -- Nome scritto a mano: chi non è a registro (interinale, operaio di una ditta, chi passa per
      -- un giorno). Le ore si contano, il costo no: non c'è un'anagrafica da cui prenderlo.
      elsif btrim(coalesce(x->>'nome', '')) <> '' then
        if length(btrim(x->>'nome')) > 120 then
          raise exception 'Il nome di una persona del % è troppo lungo.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
        end if;
      else
        raise exception 'Ogni presenza è una persona, una ditta o un nome scritto a mano.' using errcode = '22023';
      end if;
    end loop;
    if (select count(*) from jsonb_array_elements(v_presenze) e where e->>'employee_id' is not null)
       <> (select count(distinct e->>'employee_id') from jsonb_array_elements(v_presenze) e where e->>'employee_id' is not null) then
      raise exception 'Una persona è due volte nel rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    -- Foto: solo quelle caricate nella cartella di questa commessa.
    v_foto := coalesce(r->'foto_urls', '[]'::jsonb);
    if jsonb_typeof(v_foto) <> 'array' or jsonb_array_length(v_foto) > 30 or exists (
      select 1 from jsonb_array_elements_text(v_foto) u where position(v_prefisso in u) = 0
    ) then
      raise exception 'Foto non valide nel rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    v_materiali := coalesce(r->'materiali_usati', '[]'::jsonb);
    if jsonb_typeof(v_materiali) <> 'array' or jsonb_array_length(v_materiali) > 100 or exists (
      select 1 from jsonb_array_elements(v_materiali) m
       where btrim(coalesce(m->>'nome', '')) = ''
          or (m->>'quantita') !~ '^[0-9]+(\.[0-9]+)?$' or (m->>'quantita')::numeric <= 0
          or (nullif(m->>'order_item_id', '') is not null
              and not exists (select 1 from public.order_items i where i.id::text = m->>'order_item_id' and i.order_id = p_order_id))
    ) then
      raise exception 'Materiali non validi nel rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    v_mezzi := coalesce(r->'mezzi_usati', '[]'::jsonb);
    if jsonb_typeof(v_mezzi) <> 'array' or jsonb_array_length(v_mezzi) > 50 or exists (
      select 1 from jsonb_array_elements(v_mezzi) m
       where not exists (select 1 from public.mezzi z where z.id::text = m->>'mezzo_id' and z.company_id = c and z.deleted_at is null)
          or (nullif(m->>'ore', '') is not null and ((m->>'ore') !~ '^[0-9]+(\.[0-9]+)?$' or (m->>'ore')::numeric > 24))
    ) then
      raise exception 'Mezzi non validi nel rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    v_campi := coalesce(r->'campi_extra', '[]'::jsonb);
    if jsonb_typeof(v_campi) <> 'array' or pg_column_size(v_campi) > 32768 then
      raise exception 'Campi non validi nel rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;

    begin
      insert into public.campo_rapportini (company_id, order_id, user_id, role_type, data_lavoro, descrizione_lavori,
                                           ore_lavorate, fasi_lavorate, note, stato, ufficio_created_by,
                                           presenze, foto_urls, materiali_usati, mezzi_usati, meteo, campi_extra)
      values (c, p_order_id, v_autore, 'employee', v_giorno, left(btrim(r->>'descrizione'), 4000),
              0, v_fasi, nullif(left(btrim(coalesce(r->>'note', '')), 4000), ''), 'inviato', auth.uid(),
              case when jsonb_array_length(v_presenze) > 0 then v_presenze else null end,
              array(select jsonb_array_elements_text(v_foto)),
              case when jsonb_array_length(v_materiali) > 0 then v_materiali else null end,
              v_mezzi,
              -- Gli stessi cinque valori del cantiere (campo_rapportini_meteo_check); altro = non detto.
              case when r->>'meteo' in ('soleggiato', 'nuvoloso', 'pioggia', 'neve', 'vento') then r->>'meteo' end,
              v_campi)
      returning id into v_id;
    exception when unique_violation then
      raise exception 'Il % c''è già un rapportino di questa persona: correggi quello invece di crearne un altro.', to_char(v_giorno, 'DD/MM/YYYY')
        using errcode = '23505';
    end;
    v_voci := coalesce(r->'voci_libere', '[]'::jsonb);
    if jsonb_typeof(v_voci) <> 'array' or jsonb_array_length(v_voci) > 50 then
      raise exception 'Voci non valide nel rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
    end if;
    if jsonb_array_length(v_voci) > 0 then
      if public.puo_vedere_costi(c) is not true then
        raise exception 'Le voci con i prezzi le scrive chi può vedere i costi.' using errcode = '42501';
      end if;
      if exists (select 1 from jsonb_array_elements(v_voci) e
                  where btrim(coalesce(e->>'descrizione', '')) = ''
                     or coalesce(e->>'quantita', '') !~ '^[0-9]+([.][0-9]+)?$' or (e->>'quantita')::numeric <= 0
                     or (nullif(e->>'costo_unitario', '') is not null and (e->>'costo_unitario') !~ '^[0-9]+([.][0-9]+)?$')
                     or (nullif(e->>'vendita_unitaria', '') is not null and (e->>'vendita_unitaria') !~ '^[0-9]+([.][0-9]+)?$')) then
        raise exception 'Controlla le voci del rapportino del %.', to_char(v_giorno, 'DD/MM/YYYY') using errcode = '22023';
      end if;
      insert into public.rapportino_voci_libere (rapportino_id, descrizione, quantita, unita, costo_unitario, vendita_unitaria, tariffa_id, viaggio)
      select v_id, left(btrim(e->>'descrizione'), 500), (e->>'quantita')::numeric, coalesce(nullif(btrim(e->>'unita'), ''), 'cad'),
             nullif(e->>'costo_unitario', '')::numeric, nullif(e->>'vendita_unitaria', '')::numeric,
             case when e->>'tariffa_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (e->>'tariffa_id')::uuid end, nullif(e->'viaggio', 'null'::jsonb)
        from jsonb_array_elements(v_voci) e;
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$function$;

comment on function public.ufficio_crea_rapportini(uuid, jsonb) is
  'I rapportini scritti dall''ufficio. Una presenza è un dipendente, una ditta dell''azienda o un nome scritto a mano (dal 29/11/2026): in quest''ultimo caso le ore si contano e il costo no.';
