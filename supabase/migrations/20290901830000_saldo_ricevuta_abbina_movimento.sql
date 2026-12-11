-- ════════════════════════════════════════════════════════════════════════════
-- «Segna pagata» con un conto corrente: il movimento di banca si abbina da solo
-- ════════════════════════════════════════════════════════════════════════════
-- 11/12/2026. Chi segna pagata una fattura ricevuta dice data e conto. Se su quel
-- conto c'è UNA sola uscita dello stesso importo, entro 10 giorni dalla data e non
-- ancora abbinata, il movimento si collega alla fattura come prova del pagamento,
-- con la stessa strada della tesoreria (`riconcilia_movimento_su_documenti`, riga
-- `prova_ricevuta`): stessi permessi, stessi controlli, stesso «scollega».
-- Due uscite uguali, o nessuna: non si tira a indovinare, resta da abbinare in
-- tesoreria (e quando il movimento arriva dopo, lo propone la tesoreria stessa).
-- Togliere il saldo toglie anche l'abbinamento che il saldo aveva fatto.
-- Idempotente.
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE private.saldi_rapidi_fatture_ricevute
  ADD COLUMN IF NOT EXISTS riconciliazione_id uuid;

-- Il movimento da collegare, solo se non ci sono dubbi.
CREATE OR REPLACE FUNCTION private.saldo_ricevuta_movimento_candidato(p_id uuid, p_conto uuid, p_data date)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  with f as (
    select x.company_id, round(coalesce(x.netto_a_pagare, x.totale_documento), 2) importo
      from public.fatture_ricevute x where x.id = p_id
  ), candidati as (
    select t.id from public.bank_transactions t join f on t.company_id = f.company_id
     where t.account_id = p_conto and t.transaction_type = 'debit'
       and round(abs(t.amount), 2) = f.importo and f.importo > 0
       and t.booking_date between p_data - 10 and p_data + 10
       and coalesce(t.reconciliation_status, '') <> 'ignored'
       and t.linked_invoice_id is null and t.linked_cost_id is null
       and t.linked_scadenza_id is null and t.linked_installment_id is null
       and t.chiuso_senza_documento is null
       and not exists (select 1 from public.bank_reconciliations b
                        where b.transaction_id = t.id and b.unmatched_at is null)
       and not exists (select 1 from public.prima_nota_entries p where p.bank_transaction_id = t.id)
  )
  select case when count(*) = 1 then min(id::text)::uuid end from candidati
$function$;

REVOKE ALL ON FUNCTION private.saldo_ricevuta_movimento_candidato(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.saldo_ricevuta_movimento_candidato(uuid, uuid, date) TO authenticated, service_role;

-- Ricorda quale abbinamento ha fatto il saldo, per toglierlo insieme al saldo.
CREATE OR REPLACE FUNCTION private.saldo_ricevuta_ricorda_abbinamento(p_richiesta uuid, p_tx uuid)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
  update private.saldi_rapidi_fatture_ricevute s
     set riconciliazione_id = (select b.id from public.bank_reconciliations b
                                where b.transaction_id = p_tx and b.fattura_ricevuta_id = s.fattura_id
                                  and b.unmatched_at is null order by b.created_at desc limit 1)
   where s.id = p_richiesta and s.segnato_da = auth.uid() and s.annullato_at is null
$function$;

REVOKE ALL ON FUNCTION private.saldo_ricevuta_ricorda_abbinamento(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.saldo_ricevuta_ricorda_abbinamento(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.registra_saldo_fattura_ricevuta_con_conto(
  p_id uuid, p_richiesta uuid, p_data date, p_metodo text,
  p_conto_banca uuid DEFAULT NULL::uuid, p_conto_liquidita uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare esito jsonb; v_tx uuid; v_importo numeric; v_giorno date;
begin
  perform private.saldo_ricevuta_conto_valida(p_id, p_metodo, p_conto_banca, p_conto_liquidita);
  esito := public.registra_saldo_fattura_ricevuta(p_id, p_richiesta, p_data);
  if esito->>'annullamento' = p_richiesta::text and not coalesce((esito->>'gia_registrato')::boolean, false) then
    perform private.saldo_ricevuta_conto_applica(p_id, p_richiesta, p_metodo, p_conto_banca, p_conto_liquidita);
    -- 11/12/2026: il movimento sul conto scelto, se è uno solo, si abbina da sé.
    if p_conto_banca is not null then
      v_giorno := coalesce((esito->>'data')::date, p_data, (now() at time zone 'Europe/Rome')::date);
      v_tx := private.saldo_ricevuta_movimento_candidato(p_id, p_conto_banca, v_giorno);
      if v_tx is not null then
        begin
          select round(coalesce(netto_a_pagare, totale_documento), 2) into v_importo
            from public.fatture_ricevute where id = p_id;
          perform public.riconcilia_movimento_su_documenti(v_tx,
            jsonb_build_array(jsonb_build_object('tipo', 'prova_ricevuta', 'id', p_id, 'importo', v_importo)),
            'Abbinato da «Segna pagata»');
          perform private.saldo_ricevuta_ricorda_abbinamento(p_richiesta, v_tx);
          esito := esito || jsonb_build_object('movimento_abbinato', v_tx);
        exception when others then
          -- Senza i permessi di tesoreria, o movimento preso nel frattempo: il saldo resta,
          -- il movimento si abbina dalla tesoreria.
          esito := esito || jsonb_build_object('movimento_abbinato', null);
        end;
      end if;
    end if;
  end if;
  return esito;
end
$function$;

REVOKE ALL ON FUNCTION public.registra_saldo_fattura_ricevuta_con_conto(uuid, uuid, date, text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.registra_saldo_fattura_ricevuta_con_conto(uuid, uuid, date, text, uuid, uuid) TO authenticated, service_role;

-- Il saldo tolto si porta via l'abbinamento che aveva fatto.
CREATE OR REPLACE FUNCTION private.saldo_ricevuta_annullato_scollega()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if new.riconciliazione_id is not null then
    update public.bank_reconciliations
       set unmatched_at = now(), unmatch_reason = 'Saldo della fattura tolto'
     where id = new.riconciliazione_id and unmatched_at is null
       and payment_source->>'tipo' = 'prova';
  end if;
  return null;
end
$function$;

REVOKE ALL ON FUNCTION private.saldo_ricevuta_annullato_scollega() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS saldo_ricevuta_annullato_scollega ON private.saldi_rapidi_fatture_ricevute;
CREATE TRIGGER saldo_ricevuta_annullato_scollega
  AFTER UPDATE OF annullato_at ON private.saldi_rapidi_fatture_ricevute
  FOR EACH ROW WHEN (old.annullato_at IS NULL AND new.annullato_at IS NOT NULL)
  EXECUTE FUNCTION private.saldo_ricevuta_annullato_scollega();
