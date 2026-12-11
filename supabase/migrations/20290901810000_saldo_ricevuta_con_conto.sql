-- ════════════════════════════════════════════════════════════════════════════
-- «Segna pagata» su una fattura ricevuta: con il conto e il metodo
-- ════════════════════════════════════════════════════════════════════════════
-- 11/12/2026. `registra_saldo_fattura_ricevuta` chiedeva solo la data: il movimento
-- di prima nota nasceva senza conto («Conto non indicato») e sempre «bonifico»,
-- anche per una RiBa. La riconciliazione non sapeva su quale conto cercarlo.
--
-- `registra_saldo_fattura_ricevuta_con_conto` fa lo stesso saldo (la stessa RPC,
-- con i suoi permessi e il suo annullamento) e poi scrive conto e metodo:
--  - sul movimento di prima nota, se la fattura è registrata;
--  - sulla traccia del saldo (`private.saldi_rapidi_fatture_ricevute`), sempre:
--    per una fattura non registrata è l'unico posto dove resta detto con cosa
--    si è pagato.
-- Il conto è obbligatorio quando l'azienda ha conti correnti visibili a chi
-- segna, salvo i contanti. Idempotente.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.saldi_rapidi_fatture_ricevute
  ADD COLUMN IF NOT EXISTS metodo text,
  ADD COLUMN IF NOT EXISTS conto_banca_id uuid,
  ADD COLUMN IF NOT EXISTS conto_liquidita_id uuid;

CREATE OR REPLACE FUNCTION private.saldo_ricevuta_conto_valida(p_id uuid, p_metodo text, p_conto_banca uuid, p_conto_liquidita uuid)
 RETURNS void
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_company uuid;
begin
  select company_id into v_company from public.fatture_ricevute where id = p_id;
  if v_company is null or public.user_can_access_company(v_company) is not true then
    raise exception 'Fattura non disponibile' using errcode = '42501';
  end if;
  if p_metodo is null or p_metodo not in ('bonifico', 'contanti', 'carta', 'riba', 'rid', 'assegno', 'altro') then
    raise exception 'Metodo di pagamento non valido.' using errcode = '22023';
  end if;
  -- La vista applica i permessi di Tesoreria all'utente reale, anche nel definer.
  if p_conto_banca is not null and not exists (
    select 1 from public.bank_accounts_operativi b
     where b.id = p_conto_banca and b.company_id = v_company and b.is_active
  ) then raise exception 'Il conto bancario non è attivo o disponibile per questa azienda' using errcode = '23514'; end if;
  if p_conto_liquidita is not null and (
    not public.contabilita_puo_leggere(v_company)
    or not exists (select 1 from public.contabilita_conti x where x.id = p_conto_liquidita
      and x.company_id = v_company and x.attivo and x.movimentabile and x.natura = 'attivo')
  ) then raise exception 'Il conto di liquidità non è disponibile per questa azienda' using errcode = '23514'; end if;
  if p_metodo <> 'contanti' and p_conto_banca is null and p_conto_liquidita is null
     and exists (select 1 from public.bank_accounts_operativi b where b.company_id = v_company and b.is_active) then
    raise exception 'Scegli il conto da cui è partito il pagamento.' using errcode = '22023';
  end if;
end
$function$;

CREATE OR REPLACE FUNCTION private.saldo_ricevuta_conto_applica(p_id uuid, p_richiesta uuid, p_metodo text, p_conto_banca uuid, p_conto_liquidita uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s private.saldi_rapidi_fatture_ricevute;
begin
  select * into s from private.saldi_rapidi_fatture_ricevute
   where id = p_richiesta and fattura_id = p_id and annullato_at is null for update;
  -- Solo il saldo appena registrato, e da chi l'ha registrato.
  if not found or s.segnato_da is distinct from auth.uid() then
    raise exception 'Saldo non trovato. Ricarica la fattura.' using errcode = 'PT409';
  end if;
  update private.saldi_rapidi_fatture_ricevute
     set metodo = p_metodo, conto_banca_id = p_conto_banca, conto_liquidita_id = p_conto_liquidita
   where id = s.id;
  if s.movimento_id is not null then
    update public.prima_nota_entries
       set bank_account_id = p_conto_banca, conto_liquidita_id = p_conto_liquidita,
           payment_method = p_metodo,
           account_label = case when p_metodo = 'contanti' then 'cassa' else 'banca' end
     where id = s.movimento_id and company_id = s.company_id and bank_transaction_id is null;
  end if;
end
$function$;

CREATE OR REPLACE FUNCTION public.registra_saldo_fattura_ricevuta_con_conto(
  p_id uuid, p_richiesta uuid, p_data date, p_metodo text,
  p_conto_banca uuid DEFAULT NULL::uuid, p_conto_liquidita uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare esito jsonb;
begin
  perform private.saldo_ricevuta_conto_valida(p_id, p_metodo, p_conto_banca, p_conto_liquidita);
  esito := public.registra_saldo_fattura_ricevuta(p_id, p_richiesta, p_data);
  if esito->>'annullamento' = p_richiesta::text and not coalesce((esito->>'gia_registrato')::boolean, false) then
    perform private.saldo_ricevuta_conto_applica(p_id, p_richiesta, p_metodo, p_conto_banca, p_conto_liquidita);
  end if;
  return esito;
end
$function$;

REVOKE ALL ON FUNCTION private.saldo_ricevuta_conto_valida(uuid, text, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.saldo_ricevuta_conto_applica(uuid, uuid, text, uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.registra_saldo_fattura_ricevuta_con_conto(uuid, uuid, date, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.saldo_ricevuta_conto_valida(uuid, text, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.saldo_ricevuta_conto_applica(uuid, uuid, text, uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.registra_saldo_fattura_ricevuta_con_conto(uuid, uuid, date, text, uuid, uuid) TO authenticated, service_role;
