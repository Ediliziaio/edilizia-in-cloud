-- Le regole sui materiali valevano solo a schermo.
--
-- Il blocco materiali del modulo dice da dove può venire una riga (computo,
-- magazzino, riga libera), quali unità si possono usare e se la quantità è
-- obbligatoria. Finché il controllo stava solo nell'app Campo, bastava un
-- rapportino scritto da WhatsApp, da un'app vecchia o da uno script per
-- scavalcarle senza che nulla lo dicesse.
--
-- Qui il controllo sta dove nessuno lo può saltare. Chi non ha configurato
-- niente non cambia: `materiali` assente vuol dire tutte le sorgenti, unità
-- libere e quantità facoltativa, cioè il comportamento di sempre.

create or replace function public.campo_rapportino_materiali_regole()
returns trigger language plpgsql security definer set search_path = public, private
as $$
declare
  v_regole jsonb;
  v_sorgenti text[];
  v_unita text[];
  v_quantita_obbligatoria boolean;
  v_riga jsonb;
  v_sorgente text;
  v_unita_riga text;
  v_nome text;
begin
  if new.materiali_usati is null or jsonb_typeof(new.materiali_usati) <> 'array'
     or jsonb_array_length(new.materiali_usati) = 0 then
    return new;
  end if;
  -- Solo quando le righe cambiano: correggere le ore di un rapportino vecchio non
  -- deve inciampare in una regola introdotta dopo.
  if tg_op = 'UPDATE' and new.materiali_usati is not distinct from old.materiali_usati then
    return new;
  end if;

  select m.schema->'materiali' into v_regole
    from public.moduli_cantiere m
   where m.id = private.modulo_cantiere_risolvi(new.order_id, 'rapportino');
  if v_regole is null or jsonb_typeof(v_regole) <> 'object' then return new; end if;

  select array_agg(x) into v_sorgenti
    from jsonb_array_elements_text(coalesce(v_regole->'sorgenti', '[]'::jsonb)) x;
  select array_agg(x) into v_unita
    from jsonb_array_elements_text(coalesce(v_regole->'unita', '[]'::jsonb)) x;
  v_quantita_obbligatoria := coalesce((v_regole->>'quantita_obbligatoria')::boolean, false);

  for v_riga in select value from jsonb_array_elements(new.materiali_usati) loop
    v_nome := coalesce(nullif(btrim(coalesce(v_riga->>'descrizione', v_riga->>'nome', '')), ''), 'una riga');

    v_sorgente := case
      when coalesce(v_riga->>'stock_item_id', '') <> '' then 'magazzino'
      when coalesce(v_riga->>'order_item_id', '') <> '' then 'computo'
      else 'libero' end;
    if v_sorgenti is not null and array_length(v_sorgenti, 1) > 0
       and not (v_sorgente = any(v_sorgenti)) then
      raise exception 'Su questo cantiere i materiali si prendono solo da: %. «%» viene da: %.',
        array_to_string(v_sorgenti, ', '), v_nome,
        case v_sorgente when 'libero' then 'riga scritta a mano' else v_sorgente end
        using errcode = '23514';
    end if;

    if v_unita is not null and array_length(v_unita, 1) > 0 then
      v_unita_riga := btrim(coalesce(v_riga->>'unita_misura', v_riga->>'unita', ''));
      if v_unita_riga <> '' and not (v_unita_riga = any(v_unita)) then
        raise exception 'Su questo cantiere le unità ammesse sono: %. «%» ha «%».',
          array_to_string(v_unita, ', '), v_nome, v_unita_riga using errcode = '23514';
      end if;
    end if;

    if v_quantita_obbligatoria
       and coalesce((nullif(btrim(coalesce(v_riga->>'quantita', '')), ''))::numeric, 0) <= 0 then
      raise exception 'Su questo cantiere ogni materiale vuole la quantità: «%» non ce l''ha.', v_nome
        using errcode = '23514';
    end if;
  end loop;

  return new;
end $$;

revoke all on function public.campo_rapportino_materiali_regole() from public, anon, authenticated;

drop trigger if exists trg_campo_rapportino_materiali_regole on public.campo_rapportini;
create trigger trg_campo_rapportino_materiali_regole
  before insert or update on public.campo_rapportini
  for each row execute function public.campo_rapportino_materiali_regole();
