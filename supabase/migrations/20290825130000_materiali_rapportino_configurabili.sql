-- Il blocco «materiali» del rapportino diventa configurabile dall'azienda (lotto 4 del piano del 08/12/2026, lacuna M5).
--
-- Le scelte stanno nello schema del modulo, accanto a `blocchi.materiali`:
--   schema.materiali = { sorgenti: ["computo","magazzino","libero"], unita: [], quantita_obbligatoria, fase_obbligatoria }
-- Senza quella chiave non cambia niente: tutte le provenienze, le unità di sempre e nessun obbligo, cioè come si
-- lavorava prima (MATERIALI_COME_OGGI in supabase/functions/_shared/moduliCantiere.ts).
--
-- Qui dentro due cose:
--   1. l'obbligatorietà non sta solo sullo schermo: un trigger su campo_rapportini controlla le righe di
--      `materiali_usati` a ogni scrittura, da qualunque strada arrivino (app di cantiere, ufficio_crea_rapportini,
--      WhatsApp, lettura AI di un documento, correzione);
--   2. `moduli_cantiere_conta_uso` conta anche i campi propri che stanno DENTRO le righe di materiale
--      (`materiali_usati[].campi`), altrimenti un campo di riga già usato si potrebbe eliminare o cambiare di tipo
--      senza che nessuno se ne accorga.

-- ── 1. Le regole sulle righe di materiale, dove il rapportino si scrive ────────────────────────────────────────────
create or replace function public.campo_rapportino_materiali_regole()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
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

  select m2.schema->'materiali' into v_cfg
    from public.moduli_cantiere m2
   where m2.company_id = new.company_id and m2.tipo = 'rapportino' and m2.attivo and m2.deleted_at is null
   -- Un modulo per azienda (indice unico su company_id). Quando arriva il lotto 1 (più moduli e scelta per commessa)
   -- questa riga va sostituita con la risoluzione commessa → modulo di quel lotto: qui l'ordine serve solo a non
   -- dipendere dal caso nel frattempo.
   order by m2.aggiornato_il desc, m2.id
   limit 1;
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

-- ── 2. L'uso dei campi conta anche quelli dentro le righe di materiale ─────────────────────────────────────────────
create or replace function public.moduli_cantiere_conta_uso(p_company_id uuid, p_tipo text)
returns jsonb language sql stable security definer set search_path = public
as $$
  select coalesce(jsonb_object_agg(chiave, n), '{}'::jsonb) from (
    select v->>'chiave' as chiave, count(distinct d.id) as n
      from (
        select r.id, r.campi_extra as valori from public.campo_rapportini r
         where p_tipo = 'rapportino' and r.company_id = p_company_id and r.campi_extra <> '[]'::jsonb
        union all
        -- I campi propri della riga di materiale (livello `riga_materiale`): stanno dentro la riga, non in campi_extra.
        select r.id, e->'campi' from public.campo_rapportini r,
               jsonb_array_elements(case when jsonb_typeof(r.materiali_usati) = 'array' then r.materiali_usati else '[]'::jsonb end) e
         where p_tipo = 'rapportino' and r.company_id = p_company_id and jsonb_typeof(e->'campi') = 'array'
        union all
        select a.id, a.content->'valori' from public.order_acceptance_reports a
         where p_tipo = 'verbale' and a.company_id = p_company_id and jsonb_typeof(a.content->'valori') = 'array'
      ) d, jsonb_array_elements(d.valori) v
     where v->>'chiave' is not null
     group by 1
  ) x
$$;
revoke all on function public.moduli_cantiere_conta_uso(uuid, text) from public, anon, authenticated;
