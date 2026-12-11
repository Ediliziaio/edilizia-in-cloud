-- «Togli il pagamento» di un saldo che si era abbinato da solo al movimento di banca
-- (11/12/2026, segue 20290901830000). L'abbinamento collega anche il movimento di prima
-- nota alla banca, e `annulla_saldo_fattura_ricevuta` giustamente rifiuta un pagamento già
-- collegato. Ma quell'abbinamento l'ha fatto il saldo stesso: chi toglie il saldo toglie
-- anche lui, prima. Un abbinamento fatto a mano in tesoreria non si tocca: lì il rifiuto resta.
-- Il trigger di 20290901830000 diventa inutile (scollega dopo, quando ormai il rifiuto è
-- scattato): si toglie.

DROP TRIGGER IF EXISTS saldo_ricevuta_annullato_scollega ON private.saldi_rapidi_fatture_ricevute;
DROP FUNCTION IF EXISTS private.saldo_ricevuta_annullato_scollega();

CREATE OR REPLACE FUNCTION private.saldo_ricevuta_scollega_abbinamento(p_id uuid, p_richiesta uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s private.saldi_rapidi_fatture_ricevute; b public.bank_reconciliations;
begin
  select * into s from private.saldi_rapidi_fatture_ricevute x
   where x.fattura_id = p_id and x.annullato_at is null
     and (p_richiesta is null or x.id = p_richiesta)
   order by x.segnato_at desc limit 1;
  if not found or s.riconciliazione_id is null then return; end if;
  if public.user_can_access_company(s.company_id) is not true then
    raise exception 'Fattura non disponibile' using errcode = '42501';
  end if;
  select * into b from public.bank_reconciliations
   where id = s.riconciliazione_id and unmatched_at is null and payment_source->>'tipo' = 'prova' for update;
  if not found then return; end if;
  update public.bank_reconciliations
     set unmatched_at = now(), unmatch_reason = 'Saldo della fattura tolto'
   where id = b.id;
  -- Il movimento di prima nota del saldo torna senza banca, come prima dell'abbinamento.
  if s.movimento_id is not null then
    update public.prima_nota_entries set bank_transaction_id = null
     where id = s.movimento_id and company_id = s.company_id and bank_transaction_id = b.transaction_id;
  end if;
  update private.saldi_rapidi_fatture_ricevute set riconciliazione_id = null where id = s.id;
end
$function$;

REVOKE ALL ON FUNCTION private.saldo_ricevuta_scollega_abbinamento(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.saldo_ricevuta_scollega_abbinamento(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.annulla_saldo_fattura_ricevuta_con_banca(p_id uuid, p_richiesta uuid DEFAULT NULL::uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  perform private.saldo_ricevuta_scollega_abbinamento(p_id, p_richiesta);
  return public.annulla_saldo_fattura_ricevuta(p_id, p_richiesta);
end
$function$;

REVOKE ALL ON FUNCTION public.annulla_saldo_fattura_ricevuta_con_banca(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.annulla_saldo_fattura_ricevuta_con_banca(uuid, uuid) TO authenticated, service_role;
