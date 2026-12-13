begin;
set local lock_timeout = '3s';
set local statement_timeout = '60s';

-- Una email non è un invio allo SDI. Consente la correzione del contenuto,
-- non la cancellazione della fattura o il riutilizzo del numero.
-- Non si modificano RLS, ACL, emissione, incassi o la regola «mai uscita».
do $correzione$
declare
  firma regprocedure := 'public.documenti_fiscali_proteggi_emessi()'::regprocedure;
  prima record; dopo record; corpo text; canonico text; definizione text;
  ancora text := '  v_correggibile := v_scartata OR v_mai_uscita;';
  nuovo text := $blocco$  -- Correzioni prima dello SDI, anche dopo l'email al cliente.
  -- OLD è la riga reale autorizzata dalle policy dell'UPDATE.
  v_correggibile := v_scartata OR v_mai_uscita OR (
    OLD.tipo = ANY (ARRAY['fattura','fattura_pa','nota_credito','nota_debito','autofattura',
      'fattura_riepilogativa','reverse_charge_interno','integrazione_servizi_estero',
      'integrazione_beni_ue','integrazione_beni_extra_ue'])
    AND OLD.stato = 'emessa'
    AND OLD.sdi_id_trasmissione IS NULL
    AND coalesce(OLD.sdi_stato, '') = ''
    AND OLD.sdi_identificativo IS NULL
    AND coalesce(OLD.sdi_notifica_tipo, '') = ''
    AND OLD.sdi_data_consegna IS NULL
    AND coalesce(OLD.importo_pagato, 0) = 0
    AND OLD.pagato_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.documenti_fiscali n
      WHERE n.company_id = OLD.company_id AND n.documento_correlato_id = OLD.id
        AND n.deleted_at IS NULL AND n.stato <> 'annullata')
  );$blocco$;
  messaggio_prima text := $prima$    IF v_mai_uscita THEN
      v_motivo := format($prima$;
  messaggio_dopo text := $dopo$    IF v_correggibile AND NOT v_scartata THEN
      v_motivo := format($dopo$;
  testo_prima text := 'Fattura n. %s: non è ancora uscita, quindi il contenuto si corregge — ma numero e data restano quelli (%s).';
  testo_dopo text := 'Fattura n. %s non inviata allo SDI: puoi correggere il contenuto; numero e data di emissione restano quelli assegnati (%s).';
begin
  select * into strict prima from pg_proc where oid = firma;
  corpo := prima.prosrc;
  if position(nuovo in corpo) > 0 then
    -- Riconosce solo una riesecuzione della stessa patch completa.
    corpo := replace(replace(replace(corpo, nuovo, ancora), messaggio_dopo, messaggio_prima), testo_dopo, testo_prima);
  end if;
  canonico := regexp_replace(corpo,
    'private[.]commercial_raw_rpc_[0-9]+[(]OLD[)]',
    'public.documento_fattura_mai_uscita(OLD)', 'g');
  if not prima.prosecdef or md5(canonico) <> 'f70cb84313c6f9804b752a69884f55e9'
     or cardinality(string_to_array(corpo, ancora)) <> 2 then
    raise exception 'Protezione fatture emesse diversa dalla versione verificata' using errcode = '55000';
  end if;
  if corpo = prima.prosrc then
    definizione := pg_get_functiondef(firma);
    execute replace(replace(replace(definizione, ancora, nuovo), messaggio_prima, messaggio_dopo), testo_prima, testo_dopo);
  end if;
  select * into strict dopo from pg_proc where oid = firma;
  if dopo.prosrc <> replace(replace(replace(corpo, ancora, nuovo), messaggio_prima, messaggio_dopo), testo_prima, testo_dopo)
     or row(prima.proowner,prima.proacl,prima.proconfig,prima.prosecdef,prima.prolang,prima.provolatile,
       prima.proargtypes,prima.prorettype,prima.proparallel,prima.proleakproof)
       is distinct from row(dopo.proowner,dopo.proacl,dopo.proconfig,dopo.prosecdef,dopo.prolang,dopo.provolatile,
       dopo.proargtypes,dopo.prorettype,dopo.proparallel,dopo.proleakproof) then
    raise exception 'Contratto della protezione fiscale alterato' using errcode = '55000';
  end if;
end $correzione$;

-- La modifica delle rate deve aggiornare lo scadenzario anche quando il client
-- invia solo scadenze_pagamento, senza includere data_scadenza nel payload.
do $rate$
declare definizione text;
begin
  select pg_get_triggerdef(oid) into strict definizione from pg_trigger
    where tgrelid = 'public.documenti_fiscali'::regclass and tgname = 'trg_scadenza_da_documento_fiscale';
  if position('scadenze_pagamento' in definizione) > 0 then return; end if;
  if definizione <> 'CREATE TRIGGER trg_scadenza_da_documento_fiscale AFTER INSERT OR UPDATE OF stato, totale_da_pagare, data_scadenza, pagato_at ON public.documenti_fiscali FOR EACH ROW EXECUTE FUNCTION sync_scadenza_da_documento_fiscale()' then
    raise exception 'Sincronizzazione scadenze diversa dalla versione verificata' using errcode = '55000';
  end if;
  execute replace(replace(definizione, 'CREATE TRIGGER', 'CREATE OR REPLACE TRIGGER'),
    'data_scadenza, pagato_at', 'data_scadenza, pagato_at, scadenze_pagamento');
end $rate$;
commit;
