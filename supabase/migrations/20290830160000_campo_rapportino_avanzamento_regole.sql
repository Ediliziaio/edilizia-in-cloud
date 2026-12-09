-- L'azienda può pretendere che chi dice di aver lavorato su una lavorazione dica anche QUANTO.
--
-- Di suo non è obbligatorio, ed è giusto: c'è chi segna una volta a settimana o una volta al mese,
-- e chi, più strutturato, fa scrivere al caposquadra i metri quadri tutti i giorni. L'interruttore
-- sta in `moduli_cantiere.schema->'avanzamento'->'quantita_obbligatoria'`, accanto a quelli dei
-- materiali.
--
-- Il controllo sta qui e non solo nell'app, per la stessa ragione per cui ci sta quello dei
-- materiali (`campo_rapportino_materiali_regole`, 08/12/2026): un rapportino scritto da WhatsApp,
-- da un'app vecchia o da uno script scavalcherebbe lo schermo in silenzio.
--
-- Si guarda voce per voce: basta UNA voce finita o avanzata di una quantità o di una percentuale
-- perché la lavorazione sia a posto. Una lavorazione SENZA voci non entra: non c'è niente da
-- misurare, e pretenderlo bloccherebbe il rapportino senza via d'uscita. Un'azienda che non ha
-- configurato niente scrive esattamente come prima.
--
-- Provato il 09/12/2026 in transazioni annullate, su DEMO2-0025 di Demo Azienda 2:
--   senza configurazione            → passata, come prima
--   acceso, senza il «quanto»       → rifiutata: «"Centrale termica" non lo dice»
--   acceso, una voce finita          → passata
--   acceso, una quantità             → passata
--   acceso, lavorazione senza voci   → passata (niente da misurare)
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

drop trigger if exists campo_rapportino_avanzamento_regole on public.campo_rapportini;
create trigger campo_rapportino_avanzamento_regole
  before insert or update of fasi_lavorate on public.campo_rapportini
  for each row execute function public.campo_rapportino_avanzamento_regole();
