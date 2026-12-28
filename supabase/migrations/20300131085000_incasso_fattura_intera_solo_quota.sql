-- Rifinitura di 20300131084000: la scheda dell'incasso e il recupero degli acconti vecchi accettavano la commessa unica
-- con QUALUNQUE stato, chi registra solo con «quota». Su un documento che non è una fattura (stato «riferimento») la
-- scheda diceva di sì e il server rifiutava. Ora le quattro funzioni usano la stessa condizione. Nessun dato cambia.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $quota$
declare
 firma text; corpo text;
 vecchio constant text := 'is distinct from ''intera'' and not private.fattura_commessa_unica_certa(p_doc)';
 nuovo constant text := 'is distinct from ''intera'' and not ((select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is not distinct from ''quota'' and private.fattura_commessa_unica_certa(p_doc))';
begin
 foreach firma in array array['public.quote_incasso_commesse_disponibili(uuid,uuid)','private.fattura_incasso_recupera_storico(uuid,uuid)'] loop
  corpo := pg_get_functiondef(firma::regprocedure);
  if strpos(corpo, nuovo) > 0 then continue; end if;
  if strpos(corpo, vecchio) = 0 then raise exception 'Testo atteso non trovato in %', firma; end if;
  execute replace(corpo, vecchio, nuovo);
 end loop;
end $quota$;
