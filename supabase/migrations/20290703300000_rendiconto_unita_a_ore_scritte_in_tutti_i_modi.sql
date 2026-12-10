-- «h» è un'ora: le ore del rapportino non diventano più 1
-- ───────────────────────────────────────────────────────
-- 29/11/2026, trovato simulando una settimana di lavoro a chiamata. Il miniescavatore aveva
-- lavorato 4 ore e l'autocarro 3; nel rendiconto al committente uscivano «1 h × 20 €» e
-- «1 h × 35 €». Il listino di quell'azienda scrive l'unità «h», non «ora», e
-- `private.quantita_per_unita` riconosceva solo la parola «ora»: tutto il resto finiva nel ramo
-- «non si converte, resta 1».
--
-- Il danno è silenzioso e va sempre nella stessa direzione: al committente si chiede un'ora invece
-- di otto. Chi scrive «h», «ore», «H» o «n. ore» nel listino — cioè quasi tutti — se ne accorge solo
-- guardando il documento riga per riga.
--
-- Qui le unità si riconoscono per quello che vogliono dire, non per come sono scritte: ore («ora»,
-- «ore», «h», «hh», «n.ore»), giornate («giornata», «giorno», «gg», «uomo/giorno»). Tutto il resto
-- (a corpo, viaggio, mq) resta 1 da correggere a mano, come prima, e la nota lo dice.
-- Idempotente.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- Le ore di un'unità scritta in un modo qualunque: 'ore' | 'giornata' | null (tutto il resto).
create or replace function private.unita_a_tempo(p_unita text)
returns text
language sql
immutable
as $$
  select case
    when lower(btrim(replace(coalesce(p_unita, ''), '.', ''))) in
         ('ora', 'ore', 'h', 'hh', 'nore', 'nr ore', 'ora/e', 'oreuomo', 'ore uomo', 'h uomo')
      then 'ore'
    when lower(btrim(replace(coalesce(p_unita, ''), '.', ''))) in
         ('giornata', 'giornate', 'giorno', 'giorni', 'gg', 'g', 'uomo_giorno', 'uomo/giorno', 'uomogiorno', 'ug')
      then 'giornata'
  end;
$$;
revoke all on function private.unita_a_tempo(text) from public, anon;
grant execute on function private.unita_a_tempo(text) to authenticated;

comment on function private.unita_a_tempo(text) is
  'Che cosa misura un''unità del listino: ore, giornata, o nulla (a corpo, viaggio, mq…). Dal 29/11/2026 «h» e «ore» valgono «ora».';

-- Le ore del rapportino nella quantità dell'unità della voce.
create or replace function private.quantita_per_unita(p_ore numeric, p_unita text)
returns numeric
language sql
immutable
as $$
  select case
    when p_ore is null or p_ore <= 0 then 1
    when private.unita_a_tempo(p_unita) = 'giornata' then case when p_ore <= 4 then 0.5 else 1 end
    when private.unita_a_tempo(p_unita) = 'ore' then p_ore
    -- Corpo, viaggio, mq…: le ore non si convertono, resta 1 da correggere a mano.
    else 1
  end;
$$;
revoke all on function private.quantita_per_unita(numeric, text) from public, anon;
grant execute on function private.quantita_per_unita(numeric, text) to authenticated;

-- Perché la quantità non è uguale alle ore scritte in cantiere.
create or replace function private.nota_conversione(p_ore numeric, p_unita text, p_qta numeric)
returns text
language sql
immutable
as $$
  select case
    when p_ore is null or p_ore <= 0 or private.unita_a_tempo(p_unita) = 'ore' then null
    when private.unita_a_tempo(p_unita) = 'giornata'
      then 'Nel listino è a ' || p_unita || ': ' || rtrim(trim(to_char(p_ore, 'FM999999990.99')), '.') || ' h = '
           || rtrim(trim(to_char(p_qta, 'FM999999990.99')), '.')
    else 'Nel listino è a ' || p_unita || ': le ' || rtrim(trim(to_char(p_ore, 'FM999999990.99')), '.')
         || ' h non si convertono, controlla la quantità'
  end;
$$;
revoke all on function private.nota_conversione(numeric, text, numeric) from public, anon;
grant execute on function private.nota_conversione(numeric, text, numeric) to authenticated;

-- Collaudo: le ore scritte in cantiere valgono le stesse, comunque sia scritta l'unità.
do $collaudo$
begin
  if private.quantita_per_unita(4, 'h') <> 4 then raise exception 'h non vale un''ora'; end if;
  if private.quantita_per_unita(7.5, 'ORE') <> 7.5 then raise exception 'ORE non vale un''ora'; end if;
  if private.quantita_per_unita(8, 'ora') <> 8 then raise exception 'ora non vale più un''ora'; end if;
  if private.quantita_per_unita(8, 'gg') <> 1 then raise exception 'gg non è una giornata'; end if;
  if private.quantita_per_unita(3, 'giornata') <> 0.5 then raise exception 'mezza giornata persa'; end if;
  if private.quantita_per_unita(6, 'a corpo') <> 1 then raise exception 'a corpo non resta 1'; end if;
  if private.nota_conversione(4, 'h', 4) is not null then raise exception 'le ore non hanno nulla da spiegare'; end if;
end
$collaudo$;
