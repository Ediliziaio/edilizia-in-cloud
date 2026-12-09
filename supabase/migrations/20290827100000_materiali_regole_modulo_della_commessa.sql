-- Riconciliazione fra il lotto «più moduli per azienda» (20290825100000) e il lotto «materiali configurabili»
-- (20290825130000), scritti in parallelo l'08/12/2026 su due rami diversi e uniti qui.
--
-- Il trigger sui materiali era stato scritto quando l'indice unico garantiva UN modulo di rapportino per azienda:
-- risolveva il modulo con «il più aggiornato dei rapportini attivi», e sopra quella riga c'era il commento che
-- diceva di sostituirla con la risoluzione commessa → modulo del lotto 1. Senza questa correzione un'azienda con
-- due moduli vedrebbe sul telefono le regole del modulo giusto (il client legge `modulo_rapportino_per_ordine`) e
-- sul server quelle di un altro: un rapportino compilato come il suo modulo comanda verrebbe rifiutato, oppure
-- passerebbe un materiale che quel modulo non ammette.
--
-- Qui il trigger usa la stessa catena del client: scelto sulla commessa → assegnazione → predefinito aziendale
-- (private.modulo_cantiere_risolvi). Se la commessa non si risolve (rapportino senza commessa, commessa cancellata)
-- resta il predefinito dell'azienda; senza nemmeno quello non si controlla niente, come prima.
--
-- Il corpo delle regole è identico a quello di 20290825130000: cambia solo da quale modulo arriva la configurazione.

create or replace function public.campo_rapportino_materiali_regole()
returns trigger language plpgsql security definer set search_path = public, private
as $$
declare
  v_modulo uuid;
  v_cfg jsonb;
  v_sorgenti text[];
  v_unita text[];
  v_fasi integer;
  m jsonb;
  v_nome text;
  v_q text;
  v_sorgente text;
  v_unita_riga text;
begin
  if new.materiali_usati is null or jsonb_typeof(new.materiali_usati) <> 'array'
     or jsonb_array_length(new.materiali_usati) = 0 then
    return new;
  end if;
  -- Un aggiornamento che non tocca i materiali (approvazione, annullamento, costo) non si ricontrolla.
  if tg_op = 'UPDATE' and new.materiali_usati is not distinct from old.materiali_usati then
    return new;
  end if;

  -- La stessa catena che il cantiere vede: scelto sulla commessa → assegnazione → predefinito dell'azienda.
  v_modulo := private.modulo_cantiere_risolvi(new.order_id, 'rapportino');
  if v_modulo is null then
    select m2.id into v_modulo from public.moduli_cantiere m2
     where m2.company_id = new.company_id and m2.tipo = 'rapportino'
       and m2.attivo and m2.deleted_at is null and m2.predefinito
     limit 1;
  end if;
  select m2.schema->'materiali' into v_cfg from public.moduli_cantiere m2
   where m2.id = v_modulo and m2.company_id = new.company_id
     and m2.attivo and m2.deleted_at is null;
  -- Nessun modulo, o nessuna scelta sui materiali: si lavora come prima.
  if v_cfg is null or jsonb_typeof(v_cfg) <> 'object' then
    return new;
  end if;

  select coalesce(array_agg(x), '{}'::text[]) into v_sorgenti
    from jsonb_array_elements_text(case when jsonb_typeof(v_cfg->'sorgenti') = 'array' then v_cfg->'sorgenti' else '[]'::jsonb end) x;
  select coalesce(array_agg(x), '{}'::text[]) into v_unita
    from jsonb_array_elements_text(case when jsonb_typeof(v_cfg->'unita') = 'array' then v_cfg->'unita' else '[]'::jsonb end) x;
  -- La fase si pretende solo quando il rapportino dichiara PIÙ di una fase: con una sola il materiale va lì da sé
  -- (faseDiAppartenenza, src/lib/campo/rapportinoFasi.ts), e nessuno deve scegliere niente.
  v_fasi := case when jsonb_typeof(new.fasi_lavorate) = 'array' then jsonb_array_length(new.fasi_lavorate) else 0 end;

  for m in select value from jsonb_array_elements(new.materiali_usati) loop
    v_nome := coalesce(nullif(btrim(coalesce(m->>'nome', '')), ''), 'un materiale');
    v_sorgente := case when nullif(m->>'stock_item_id', '') is not null then 'magazzino'
                       when nullif(m->>'order_item_id', '') is not null then 'computo'
                       else 'libero' end;
    if cardinality(v_sorgenti) > 0 and not (v_sorgente = any (v_sorgenti)) then
      raise exception 'La tua azienda non accetta questa provenienza per «%»: %.', v_nome,
        case v_sorgente when 'libero' then 'materiale scritto a mano'
                        when 'magazzino' then 'materiale consegnato dal magazzino'
                        else 'articolo del computo' end
        using errcode = '22023';
    end if;

    v_q := m->>'quantita';
    if (v_cfg->>'quantita_obbligatoria')::boolean is true
       and (v_q is null or v_q !~ '^[0-9]+(\.[0-9]+)?$' or v_q::numeric <= 0) then
      raise exception 'Indica la quantità di «%»: la tua azienda la richiede.', v_nome using errcode = '22023';
    end if;

    if (v_cfg->>'fase_obbligatoria')::boolean is true and v_fasi > 1
       and nullif(m->>'fase_id', '') is null then
      raise exception 'Scegli la fase di «%»: la tua azienda la richiede quando il rapportino ha più fasi.', v_nome using errcode = '22023';
    end if;

    -- L'elenco chiuso delle unità vale solo se l'azienda l'ha dichiarato: senza, si accetta quella dell'articolo,
    -- com'è sempre stato (il telefono le unità di sempre le PROPONE, non le impone).
    v_unita_riga := nullif(btrim(coalesce(m->>'unita', m->>'unita_misura', '')), '');
    if cardinality(v_unita) > 0 and (v_unita_riga is null or not (v_unita_riga = any (v_unita))) then
      raise exception 'L''unità di misura di «%» (%) non è fra quelle ammesse dalla tua azienda.', v_nome,
        coalesce(v_unita_riga, 'non indicata') using errcode = '22023';
    end if;
  end loop;

  return new;
end $$;
-- Funzione di trigger: nessuno la chiama per nome (il privilegio non si controlla allo scatto), e resta chiusa.
revoke all on function public.campo_rapportino_materiali_regole() from public, anon, authenticated;

drop trigger if exists trg_campo_rapportino_materiali_regole on public.campo_rapportini;
create trigger trg_campo_rapportino_materiali_regole
  before insert or update of materiali_usati on public.campo_rapportini
  for each row execute function public.campo_rapportino_materiali_regole();
