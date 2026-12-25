-- Gli importi delle varianti, seconda parte: le colonne protette non si leggono più dalle tabelle.
--
-- Il titolare ha detto sì il 24/12/2026. Va applicata per ULTIMA: dopo `importi_varianti_protetti` e con l'app e la funzione
-- `variante-commessa` che leggono dalla vista già online. Prima, il `select("*")` delle pagine vecchie fallirebbe per
-- tutti, amministratori compresi. Una scheda del browser rimasta aperta da prima va ricaricata.
--
-- Prima serve anche una versione nuova dell'app per telefono: quella installata ha il codice dentro il pacchetto, non si
-- aggiorna col sito, e legge ancora dalla tabella. Applicata senza, lì elenco commesse, varianti e portale si fermano.
--
-- Da qui in poi, sulle tre tabelle, un `select *`, un embed `(*)` o un `RETURNING *` fatto da utente risponde 42501 a
-- chiunque: si chiedono le colonne per nome, e gli importi si leggono da `ordini_variazione_visibili`. Bozze e documenti
-- li dà la funzione `variante-commessa`. Righe visibili, scritture e regole restano quelle di sempre.
--
-- Una colonna NUOVA su queste tabelle non è leggibile dal browser finché non si rilancia questo blocco (e, per le
-- varianti, quello della vista in `importi_varianti_protetti`).
--
-- Per tornare indietro basta ridare la lettura intera; la prima parte può restare, non toglie niente a nessuno:
--   grant select on public.ordini_variazione, public.order_variation_workspaces, public.order_variation_documents to authenticated;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Senza la prima parte chi legge le varianti resterebbe senza niente: meglio fermarsi.
do $prima_parte$
begin
 if to_regclass('public.ordini_variazione_visibili') is null then
  raise exception 'Manca la vista delle varianti: applicare prima importi_varianti_protetti.' using errcode = '55000';
 end if;
end $prima_parte$;

do $colonne$
declare t record; cols text;
begin
 for t in select * from (values
   -- Importo, prezzi delle voci scritti nel testo, link che apre il documento col prezzo; e le note interne, che il cliente non deve ricevere.
   ('ordini_variazione', array['impatto_economico', 'descrizione', 'firma_token', 'note_interne']),
   -- La bozza: prezzi, costi interni e note riservate; nel contesto, il valore del contratto.
   ('order_variation_workspaces', array['content', 'context']),
   -- Il documento preparato: importo e testo coi prezzi; nel contesto, il valore del contratto.
   ('order_variation_documents', array['public_terms', 'context'])
 ) x(tabella, protette) loop
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
    from pg_attribute a
   where a.attrelid = format('public.%I', t.tabella)::regclass and a.attnum > 0 and not a.attisdropped
     and a.attname <> all (t.protette);
  execute format('revoke select on public.%I from authenticated, anon', t.tabella);
  execute format('revoke select (%s) on public.%I from authenticated, anon',
    (select string_agg(quote_ident(c), ', ') from unnest(t.protette) c), t.tabella);
  execute format('grant select (%s) on public.%I to authenticated', cols, t.tabella);
 end loop;
end $colonne$;
