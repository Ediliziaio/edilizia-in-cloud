-- «Segna pagata» restava spento («Verifica le quote della fattura…») sulle fatture legate per intero a UNA commessa.
-- Il collegamento in `fattura_ordine` porta l'importo, e con un importo scritto lo stato è «quota» anche quando è tutto
-- il totale; chi registra l'incasso accettava solo «intera». `registra_incasso_atomico` e il certificato lo ammettevano già,
-- con la stessa regola: una sola commessa, importo uguale al totale (`private.fattura_commessa_unica_certa`).
-- Una quota parziale, più commesse o una ripartizione da verificare restano ferme come prima. Nessun dato cambia.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $intera$
declare
 r record; corpo text;
begin
 for r in
  select * from (values
   -- La scheda chiede se servono le quote.
   ('public.quote_incasso_commesse_disponibili(uuid,uuid)',
    'or (select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is distinct from ''intera'' then return',
    'or ((select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is distinct from ''intera'' and not private.fattura_commessa_unica_certa(p_doc)) then return'),
   -- Registra l'incasso, nelle due strade dei permessi.
   ('public.registra_incasso_singolo_idempotente(uuid,uuid,uuid,numeric,text,date,text,text)',
    'if stato is distinct from ''intera'' then raise',
    'if stato is distinct from ''intera'' and not (stato is not distinct from ''quota'' and private.fattura_commessa_unica_certa(p_doc)) then raise'),
   ('private.authorization_payments_receive_native(uuid,uuid,uuid,numeric,text,date,text,text)',
    'if stato is distinct from ''intera'' then raise',
    'if stato is distinct from ''intera'' and not (stato is not distinct from ''quota'' and private.fattura_commessa_unica_certa(p_doc)) then raise'),
   -- Un acconto registrato prima del registro delle quote: le prove su chi e quando restano tutte.
   ('private.fattura_incasso_recupera_storico(uuid,uuid)',
    '(select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is distinct from ''intera'') then',
    '(select stato from private.fattura_quota_stato(p_company,p_doc,d.ordine_id)) is distinct from ''intera'' and not private.fattura_commessa_unica_certa(p_doc)) then')
  ) v(firma, vecchio, nuovo)
 loop
  corpo := pg_get_functiondef(r.firma::regprocedure);
  if strpos(corpo, r.nuovo) > 0 then continue; end if;
  if strpos(corpo, r.vecchio) = 0 then raise exception 'Testo atteso non trovato in %', r.firma; end if;
  execute replace(corpo, r.vecchio, r.nuovo);
 end loop;
end $intera$;
