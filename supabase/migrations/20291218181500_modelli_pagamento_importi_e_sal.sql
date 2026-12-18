-- Modelli di pagamento: importi liberi e tutti i momenti del SAL (18/12/2026).
--
-- Un'impresa che lavora a misura ha provato a farsi il modello «a misura» e si è fermata:
-- ogni rata era una percentuale, le percentuali dovevano fare 100, e dei SAL c'era solo
-- «al SAL n°». Il computo (passo Economia) sa già dire «5.000 € alla firma», «a misura al
-- SAL», «al 30% dei lavori», «a completamento delle strutture», ma il modello dell'azienda
-- da cui parte no: importandolo si perdeva tutto.
--
-- Cosa cambia su payment_plan_template_rows (colonne nuove, nessun dato esistente toccato):
--   · base: come si calcola la rata — 'percentuale' (come prima, default), 'importo' (euro
--     IVA inclusa), 'misura' (lo dice il SAL: l'importo è una previsione), 'resto' (solo il
--     saldo: quello che manca al totale);
--   · importo: per la base 'importo';
--   · trigger_soglia, trigger_fase: per «al X% dei lavori» e «a completamento di una fase»,
--     che ora sono momenti ammessi nel modello, col collaudo.
--   · percent diventa facoltativa: c'è solo per la base 'percentuale'.
--
-- Le regole del piano (le stesse di `controllaPiano` in src/lib/orders/modelliPagamento.ts):
-- le percentuali non superano 100; di sole percentuali fanno 100 (come prima); con rate a
-- misura o un saldo «il resto», e senza importi fissi, lasciano qualcosa; «a misura» e «il
-- resto» insieme no. Con importi fissi il conto dipende dal totale della commessa.
--
-- salva_modello_pagamento è protetta da due funzioni interne (private.commercial_raw_rpc_<N>
-- e private.commercial_rls_rpc_<N>, N = oid della pubblica): il corpo nuovo si scrive in
-- entrambe, col nome calcolato dall'oid (docs/nota-migrazioni-nome-funzioni-produzione.md).
-- Se le guardie non ci sono (database ricostruito senza), si scrive nella pubblica.
--
-- rate_da_modello (interna, la usa commessa_avvia) fa lo stesso conto di `rateDaModello`:
-- percentuali e importi fissi; le rate a misura si dividono in parti uguali quello che resta
-- e arrivano alla commessa «da misurare» (order_installments.importo_da_misurare); il saldo
-- «il resto», o l'ultima rata di un modello di sole percentuali, chiude al totale.
--
-- Idempotente: colonne con if not exists, vincoli ricreati, corpo sostituito solo se è
-- quello atteso o già il nuovo.

set local lock_timeout = '3s';
set local statement_timeout = '60s';

alter table public.payment_plan_template_rows
  add column if not exists base text not null default 'percentuale',
  add column if not exists importo numeric(12, 2),
  add column if not exists trigger_soglia numeric(5, 2),
  add column if not exists trigger_fase text;

alter table public.payment_plan_template_rows alter column percent drop not null;

alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_percent_check;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_trigger_evento_check;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_base_check;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_quanto_check;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_resto_saldo;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_misura_sal;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_soglia;
alter table public.payment_plan_template_rows drop constraint if exists payment_plan_template_rows_fase;

alter table public.payment_plan_template_rows
  add constraint payment_plan_template_rows_base_check
    check (base in ('percentuale', 'importo', 'misura', 'resto')),
  add constraint payment_plan_template_rows_quanto_check check (
    case base
      when 'percentuale' then percent > 0 and percent <= 100 and importo is null
      when 'importo' then importo > 0 and importo <= 99999999.99 and percent is null
      else percent is null and importo is null
    end),
  add constraint payment_plan_template_rows_resto_saldo check (base <> 'resto' or type = 'balance'),
  add constraint payment_plan_template_rows_misura_sal
    check (base <> 'misura' or trigger_evento in ('sal_numero', 'sal_percentuale', 'fase_completata')),
  add constraint payment_plan_template_rows_trigger_evento_check
    check (trigger_evento in ('data_fissa', 'firma_contratto', 'accettazione_preventivo', 'merce_magazzino',
                              'consegna_cantiere', 'inizio_lavori', 'data_posa', 'sal_numero', 'sal_percentuale',
                              'fase_completata', 'fine_lavori', 'collaudo', 'fattura_acconto', 'fattura_saldo')),
  add constraint payment_plan_template_rows_soglia check (
    trigger_evento <> 'sal_percentuale' or (trigger_soglia > 0 and trigger_soglia <= 100)),
  add constraint payment_plan_template_rows_fase check (
    trigger_evento <> 'fase_completata' or length(btrim(trigger_fase)) between 1 and 120);

do $migrazione$
declare
  v_pubblica constant regprocedure := 'public.salva_modello_pagamento(uuid,jsonb)'::regprocedure;
  v_rotta text;
  v_suffisso text;
  v_firme regprocedure[];
  v_firma regprocedure;
  v_prima text;
  v_corpo constant text := $corpo$
declare
  v_id uuid := nullif(p_modello->>'id', '')::uuid;
  v_nome text := btrim(coalesce(p_modello->>'nome', ''));
  v_desc text := nullif(btrim(coalesce(p_modello->>'descrizione', '')), '');
  v_ammessi constant text[] := array['data_fissa', 'firma_contratto', 'accettazione_preventivo', 'merce_magazzino',
                                     'consegna_cantiere', 'inizio_lavori', 'data_posa', 'sal_numero', 'sal_percentuale',
                                     'fase_completata', 'fine_lavori', 'collaudo', 'fattura_acconto', 'fattura_saldo'];
  v_a_misura constant text[] := array['sal_numero', 'sal_percentuale', 'fase_completata'];
  v_riga jsonb;
  v_n integer;
  v_pos integer := 0;
  v_tipo text;
  v_base text;
  v_evento text;
  v_numero integer;
  v_percent numeric;
  v_importo numeric;
  v_soglia numeric;
  v_fase text;
  v_preavviso integer;
  v_somma numeric := 0;
  v_sal integer[] := '{}';
  v_ha_misura boolean := false;
  v_ha_resto boolean := false;
  v_ha_importo boolean := false;
begin
  if auth.uid() is null
     or not public.has_permission_for_company(auth.uid(), 'can_edit_settings_orders', p_company_id) then
    raise exception 'Non hai il permesso di modificare i modelli di pagamento.' using errcode = '42501';
  end if;
  if v_nome = '' or length(v_nome) > 80 then
    raise exception 'Dai un nome al modello (massimo 80 caratteri).' using errcode = '22023';
  end if;
  if jsonb_typeof(p_modello->'righe') is distinct from 'array' or jsonb_array_length(p_modello->'righe') = 0 then
    raise exception 'Un modello ha almeno una rata.' using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_modello->'righe');
  if v_n > 12 then
    raise exception 'Troppe rate: al massimo 12.' using errcode = '22023';
  end if;

  for v_riga in select value from jsonb_array_elements(p_modello->'righe') loop
    v_pos := v_pos + 1;
    if btrim(coalesce(v_riga->>'nome', '')) = '' or length(btrim(v_riga->>'nome')) > 80 then
      raise exception 'Ogni rata ha un nome (massimo 80 caratteri): controlla la rata %.', v_pos using errcode = '22023';
    end if;
    v_tipo := coalesce(nullif(v_riga->>'tipo', ''), 'deposit');
    if v_pos < v_n and v_tipo <> 'deposit' then
      raise exception 'Solo l''ultima rata è il saldo: la rata % è un acconto.', v_pos using errcode = '22023';
    end if;
    if v_pos = v_n and v_tipo <> 'balance' then
      raise exception 'L''ultima rata è il saldo.' using errcode = '22023';
    end if;
    v_base := coalesce(nullif(v_riga->>'base', ''), 'percentuale');
    if v_base not in ('percentuale', 'importo', 'misura', 'resto') then
      raise exception 'Modo di calcolo non valido nella rata %.', v_pos using errcode = '22023';
    end if;
    if v_base = 'resto' and v_pos < v_n then
      raise exception 'Solo il saldo prende il resto: controlla la rata %.', v_pos using errcode = '22023';
    end if;
    if v_base = 'percentuale' then
      begin
        v_percent := (v_riga->>'percent')::numeric;
      exception when others then
        v_percent := null;
      end;
      if v_percent is null or v_percent <= 0 or v_percent > 100 then
        raise exception 'La percentuale di ogni rata va da 0 a 100: controlla la rata %.', v_pos using errcode = '22023';
      end if;
      v_somma := v_somma + round(v_percent, 2);
    elsif v_base = 'importo' then
      begin
        v_importo := round((v_riga->>'importo')::numeric, 2);
      exception when others then
        v_importo := null;
      end;
      if v_importo is null or v_importo <= 0 or v_importo > 99999999.99 then
        raise exception 'Scrivi l''importo della rata %, in euro.', v_pos using errcode = '22023';
      end if;
      v_ha_importo := true;
    elsif v_base = 'misura' then
      v_ha_misura := true;
    else
      v_ha_resto := true;
    end if;
    v_evento := coalesce(nullif(v_riga->>'evento', ''), 'data_fissa');
    if v_evento <> all (v_ammessi) then
      raise exception 'Momento di incasso non valido nella rata %.', v_pos using errcode = '22023';
    end if;
    if v_base = 'misura' and v_evento <> all (v_a_misura) then
      raise exception 'La rata % è a misura: si paga a un SAL, a una percentuale di lavori o a completamento di una fase.', v_pos using errcode = '22023';
    end if;
    if v_evento = 'sal_numero' then
      begin
        v_numero := (v_riga->>'numero')::integer;
      exception when others then
        v_numero := null;
      end;
      if v_numero is null or v_numero < 1 or v_numero > 99 then
        raise exception 'Una rata «al SAL» dice quale SAL (da 1 a 99): controlla la rata %.', v_pos using errcode = '22023';
      end if;
      if v_numero = any (v_sal) then
        raise exception 'Il SAL numero % compare due volte.', v_numero using errcode = '22023';
      end if;
      v_sal := v_sal || v_numero;
    elsif v_evento = 'sal_percentuale' then
      begin
        v_soglia := (v_riga->>'soglia')::numeric;
      exception when others then
        v_soglia := null;
      end;
      if v_soglia is null or v_soglia <= 0 or v_soglia > 100 then
        raise exception 'Scrivi a che percentuale di lavori scatta la rata % (da 0 a 100).', v_pos using errcode = '22023';
      end if;
    elsif v_evento = 'fase_completata' then
      v_fase := btrim(coalesce(v_riga->>'fase', ''));
      if v_fase = '' or length(v_fase) > 120 then
        raise exception 'Scrivi quale fase deve essere finita per la rata %.', v_pos using errcode = '22023';
      end if;
    end if;
    begin
      v_preavviso := coalesce((v_riga->>'preavviso')::integer, 7);
    exception when others then
      v_preavviso := null;
    end;
    if v_preavviso is null or v_preavviso < 0 or v_preavviso > 90 then
      raise exception 'Il preavviso va da 0 a 90 giorni: controlla la rata %.', v_pos using errcode = '22023';
    end if;
  end loop;

  if v_ha_misura and v_ha_resto then
    raise exception 'Con rate a misura il saldo non può essere «il resto»: scrivi la sua percentuale o il suo importo.' using errcode = '22023';
  end if;
  if v_somma - 100 > 0.01 then
    raise exception 'Le percentuali fanno %: non possono superare 100.', v_somma using errcode = '22023';
  end if;
  if not (v_ha_misura or v_ha_resto or v_ha_importo) and abs(v_somma - 100) > 0.01 then
    raise exception 'Le percentuali devono sommare 100: ora fanno %.', v_somma using errcode = '22023';
  end if;
  if (v_ha_misura or v_ha_resto) and not v_ha_importo and 100 - v_somma <= 0.01 then
    raise exception 'Le rate fisse si prendono tutto: al saldo o alle rate a misura non resta niente.' using errcode = '22023';
  end if;

  if v_id is null then
    insert into public.payment_plan_templates (company_id, name, hint, position)
    values (p_company_id, v_nome, v_desc,
            coalesce((select max(position) + 1 from public.payment_plan_templates where company_id = p_company_id), 0))
    returning id into v_id;
  else
    update public.payment_plan_templates
       set name = v_nome, hint = v_desc, updated_at = now()
     where id = v_id and company_id = p_company_id;
    if not found then
      raise exception 'Modello non trovato.' using errcode = 'P0002';
    end if;
    delete from public.payment_plan_template_rows where template_id = v_id;
  end if;

  v_pos := 0;
  for v_riga in select value from jsonb_array_elements(p_modello->'righe') loop
    v_evento := coalesce(nullif(v_riga->>'evento', ''), 'data_fissa');
    v_base := coalesce(nullif(v_riga->>'base', ''), 'percentuale');
    insert into public.payment_plan_template_rows
      (company_id, template_id, position, label, type, base, percent, importo,
       trigger_evento, trigger_numero, trigger_soglia, trigger_fase, giorni_preavviso)
    values (p_company_id, v_id, v_pos, btrim(v_riga->>'nome'),
            coalesce(nullif(v_riga->>'tipo', ''), 'deposit'),
            v_base,
            case when v_base = 'percentuale' then round((v_riga->>'percent')::numeric, 2) end,
            case when v_base = 'importo' then round((v_riga->>'importo')::numeric, 2) end,
            v_evento,
            case when v_evento = 'sal_numero' then (v_riga->>'numero')::integer end,
            case when v_evento = 'sal_percentuale' then round((v_riga->>'soglia')::numeric, 2) end,
            case when v_evento = 'fase_completata' then btrim(v_riga->>'fase') end,
            coalesce((v_riga->>'preavviso')::integer, 7));
    v_pos := v_pos + 1;
  end loop;
  return v_id;
end;
$corpo$;
begin
  select prosrc into strict v_rotta from pg_proc where oid = v_pubblica;
  v_suffisso := substring(v_rotta from 'private[.]commercial_rls_rpc_([0-9]+)');
  if v_suffisso is not null then
    -- Il numero deve essere quello della pubblica: guardia contro un nome scritto a mano.
    if v_suffisso <> v_pubblica::oid::text then
      raise exception 'salva_modello_pagamento: guardia inattesa (%)', v_suffisso;
    end if;
    v_firme := array[
      format('private.commercial_raw_rpc_%s(uuid,jsonb)', v_suffisso)::regprocedure,
      format('private.commercial_rls_rpc_%s(uuid,jsonb)', v_suffisso)::regprocedure];
  else
    v_firme := array[v_pubblica];
  end if;
  foreach v_firma in array v_firme loop
    select prosrc into strict v_prima from pg_proc where oid = v_firma;
    continue when v_prima = v_corpo;
    if position('abs(v_somma - 100) > 0.01' in v_prima) = 0 or position('v_ammessi constant text[]' in v_prima) = 0 then
      raise exception 'salva_modello_pagamento: corpo inatteso in %', v_firma;
    end if;
    execute replace(pg_get_functiondef(v_firma), v_prima, v_corpo);
    if (select prosrc from pg_proc where oid = v_firma) is distinct from v_corpo then
      raise exception 'salva_modello_pagamento: aggiornamento incompleto in %', v_firma;
    end if;
  end loop;
end
$migrazione$;

-- Dal modello e dal totale IVA inclusa alle rate, nel formato di order_rate_sostituisci.
-- Lo stesso conto di `rateDaModello` (src/lib/orders/modelliPagamento.ts).
create or replace function public.rate_da_modello(p_modello_id uuid, p_totale_lordo numeric)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  v_totale numeric := greatest(0, round(coalesce(p_totale_lordo, 0), 2));
  v_n integer;
  v_solo_perc boolean;
  v_importi numeric[] := '{}';
  v_fissi numeric := 0;
  v_misura integer;
  v_k integer := 0;
  v_quota numeric;
  v_extra integer;
  v_pos integer := 0;
  v_out jsonb := '[]'::jsonb;
begin
  select count(*), coalesce(bool_and(base = 'percentuale'), true),
         count(*) filter (where base = 'misura')
    into v_n, v_solo_perc, v_misura
    from public.payment_plan_template_rows where template_id = p_modello_id;

  -- Prima le rate fisse: percentuale al centesimo, importo così com'è.
  for r in select * from public.payment_plan_template_rows where template_id = p_modello_id order by position, id loop
    v_pos := v_pos + 1;
    if r.base = 'misura' or (v_pos = v_n and (r.base = 'resto' or v_solo_perc)) then
      v_importi := v_importi || 0::numeric;
    elsif r.base = 'importo' then
      v_importi := v_importi || r.importo;
      v_fissi := v_fissi + r.importo;
    else
      v_importi := v_importi || round(v_totale * r.percent / 100, 2);
      v_fissi := v_fissi + round(v_totale * r.percent / 100, 2);
    end if;
  end loop;

  -- Le rate a misura si dividono quello che resta, al centesimo: le prime prendono il centesimo in più.
  if v_misura > 0 then
    v_quota := floor(greatest(0, v_totale - v_fissi) * 100 / v_misura);
    v_extra := (greatest(0, v_totale - v_fissi) * 100 - v_quota * v_misura)::integer;
  end if;

  v_pos := 0;
  for r in select * from public.payment_plan_template_rows where template_id = p_modello_id order by position, id loop
    v_pos := v_pos + 1;
    if r.base = 'misura' then
      v_importi[v_pos] := round((v_quota + case when v_k < v_extra then 1 else 0 end) / 100, 2);
      v_k := v_k + 1;
    end if;
  end loop;

  v_pos := 0;
  for r in select * from public.payment_plan_template_rows where template_id = p_modello_id order by position, id loop
    v_pos := v_pos + 1;
    if v_pos = v_n and (r.base = 'resto' or v_solo_perc) then
      v_importi[v_pos] := greatest(0, v_totale - coalesce((select sum(x) from unnest(v_importi[1:v_n - 1]) x), 0));
    end if;
    v_out := v_out || jsonb_build_object(
      'position', v_pos - 1,
      'label', r.label,
      'type', r.type,
      'amount', v_importi[v_pos],
      'is_paid', false,
      'trigger_evento', r.trigger_evento,
      'trigger_numero', r.trigger_numero,
      'trigger_soglia', r.trigger_soglia,
      'trigger_fase', r.trigger_fase,
      'importo_da_misurare', r.base = 'misura',
      'giorni_preavviso', r.giorni_preavviso);
  end loop;
  return v_out;
end;
$$;

revoke all on function public.rate_da_modello(uuid, numeric) from public, anon, authenticated;
