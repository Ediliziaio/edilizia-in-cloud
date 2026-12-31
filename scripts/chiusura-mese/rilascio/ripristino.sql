begin;
-- Compensazione funzionale nella stessa transazione. Conservare tutti i registri
-- e la protezione del nuovo campo origine anche durante il ritorno.
-- Ogni firma è vincolata al corpo censito. Nessuna ricerca per somiglianza.
set local lock_timeout='3s';
set local search_path=public,extensions;
do $verifica$
declare r record; impronta text;
begin
 for r in select * from (values
   ('private.f24_proteggi_origine()','-','85ae75325e77d4b3553229ddab9703dcc945cab49bdf866ca088403c602db2cc'),
   ('private.f24_segue_prima_nota()','fe991dda43dfb5a72e166d37de66a951cb723ca76397eaf110c61caf3bb43a4a','413adea9c9c311c6b6e13c4b132fc4fd440f0c9fde38b6d2006fe242c18f5c6c'),
   ('private.tes_autorizza_v3(uuid, uuid, jsonb)','-','d53c723d6ef31a21746dd4c869217c81259725c065f165720c01ece82bd2a835'),
   ('private.tes_classifica(uuid, uuid)','b875f51fc49ac2726f3cad5827df79e33d3cc1f656fccc7fc4067ed8e2c3c208','8b88e39468e7f8822cfe2d9c15cf969271300e4d300cadcb8f097c984667e6da'),
   ('private.tes_decidi_v3(uuid, uuid, uuid, numeric, boolean)','-','d8b052c99b0119051f3426426e0c95d6104c31946b261dc7900454660cf4cf70'),
   ('private.tes_documento_v3(uuid, text, uuid)','-','a535c239f875c3aba768a93acff62f59ea34aa123a826e6d98d80e93b235aed3'),
   ('private.tes_esamina(uuid)','-','d2037f637515b2050c9142e85e408ebd3e7faa3192d6f73b3e674e7a4622f790'),
   ('private.tes_esito_v3(uuid, uuid, jsonb)','-','28b372453a4a0cb3648637c8aab9d183de190f8ffb7d0744eca7cf03a1990423'),
   ('private.tes_giornaliero()','-','619dcba8ab343014a764a2bf741a9022f46c7714462c2dc804e3ce7ade21fd8a'),
   ('private.tes_guardia_quota_v3()','-','b484186158da9c821d0555a2d9decfaa9ea8f44d62fe60cdfafa151b91516193'),
   ('private.tes_partita_v3(uuid, uuid, boolean)','-','088192f640ed9c3a462819b129f69cb5b288bb2c77c07b04ff00df37218142fd'),
   ('private.tes_proposte_v3(uuid, uuid, jsonb)','-','e180b8ff21822f19f9a2d415bfb6f48ca2a9288ca1adbf628e87d0646d054312'),
   ('private.tes_rivedi_v3()','-','5852571c49a8af36813584185703e4d8e549878f85236249f2debdace9effe7a'),
   ('public.contabilita_quadratura_banca(uuid, date)','4c0f8c73960ad187f034a6ab6b5d513c9a364a85ddf04e461f6691dc5b30601e','bc51f02f7c5fd54ded3f33f0182564982e96c6aff42cb9829f4e588368d934cf'),
   ('public.eic_controllo_mese(uuid, date, jsonb, integer, text)','-','6bd33311a3323572feb76c1589504a613d5600acbdab16c634476acecdb805f1'),
   ('public.eic_delega_mese(uuid, date, uuid, text, uuid)','-','5763474079bfa4570ed2a7b89805ebd7161dcdac7d2de3f7d2d2583961c01498'),
   ('public.eic_sintesi_mese(uuid, date)','-','c1a873214d739b147ddfbb8f0c9279f9bbf6dd8da4f764f0ff04a5138313e80e'),
   ('public.silvio_tool_verifica_quadrature_contabili(uuid, date, date)','a68c88c50f6a5a1c57d9afd7b3e6d41cfc7cbe8da5ed509d52807ff003524291','4e0984628ee30f4091ad7d117fea5ededa6fe3d922ad1d6da287a812d3b097f7'),
   ('public.tes_bozza(uuid, uuid, text, integer, jsonb)','-','f5dc5abdfc37cd9c954ba7f754340fd23012eafb5dfad30e88513e7e19ffbc53'),
   ('public.tes_conferma_verificata(uuid, uuid, jsonb, text, text, text, text, numeric)','-','8649b04e6d0f8e5a02dbf1eb295a8aca1ff54c3f98d0080f26bcaac8e38e5bf5'),
   ('public.tes_precedenti(uuid, uuid, uuid)','-','d7b30bbe743baee378a16f903bc22a7476d3936acb07a392f79941971f2b7fc8'),
   ('public.tes_quadro(uuid, boolean)','-','808d1d0245e2ecdbfc785bad4716faf48bda5d0101f082ee2f64ffab41be61c6'),
   ('public.tes_registra_riscontro(uuid, uuid, text, text, date, text, boolean)','-','220fdf1975bdfd1bfff98a5e722533041e0b766f081066ec88bba970581a6929'),
   ('public.tes_ricerca_commessa(uuid, text)','-','1f91e91a93dac3c600a67ff71cb41047b97487aa7e6e7a9b7e170b2ef9a424ca')
 ) as attese(firma,prima,dopo) loop
   select encode(sha256(convert_to(regexp_replace(p.prosrc,'[ 	]+$','','gn'),'UTF8')),'hex')
    into impronta from pg_catalog.pg_proc p where p.oid=to_regprocedure(r.firma);
   if impronta is distinct from r.dopo then
     raise exception 'Definizione inattesa per %, operazione interrotta',r.firma;
   end if;
 end loop;
end $verifica$;

drop trigger if exists zz_tes_guardia_v3 on public.bank_reconciliations;
drop trigger if exists tes_rivedi_v3 on public.fatture_ricevute;
drop trigger if exists tes_rivedi_v3 on public.invoices;
drop trigger if exists tes_rivedi_v3 on public.documenti_fiscali;

CREATE OR REPLACE FUNCTION private.f24_segue_prima_nota()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_id uuid; v_data date; f public.f24_entries;
  c_pagato constant text := 'Pagato in Prima nota il ';
BEGIN
  FOR v_id IN
    SELECT DISTINCT x FROM unnest(ARRAY[
      CASE WHEN TG_OP <> 'DELETE' THEN NEW.f24_id END, CASE WHEN TG_OP <> 'INSERT' THEN OLD.f24_id END,
      (SELECT o.f24_id FROM public.prima_nota_entries o WHERE o.id = CASE WHEN TG_OP = 'DELETE' THEN OLD.reversal_of ELSE NEW.reversal_of END)
    ]) x WHERE x IS NOT NULL ORDER BY x
  LOOP
    SELECT * INTO f FROM public.f24_entries WHERE id = v_id FOR UPDATE;
    CONTINUE WHEN NOT FOUND OR f.stato = 'annullato';
    v_data := private.f24_pagato_in_prima_nota(v_id);
    -- Tolto il movimento, o cambiata la sua data: si torna da pagare, ma solo se a pagarlo era stata la Prima nota.
    IF f.stato = 'pagato' AND v_data IS DISTINCT FROM f.data_pagamento AND f.note ~ (c_pagato || '[0-9/]{10}$') THEN
      UPDATE public.f24_entries SET stato = 'da_pagare', data_pagamento = NULL, updated_at = now(),
             note = coalesce(nullif(regexp_replace(note, '( · )?' || c_pagato || '[0-9/]{10}$', ''), ''), 'Movimento di Prima nota tolto')
       WHERE id = v_id RETURNING * INTO f;
    END IF;
    IF f.stato = 'da_pagare' AND v_data IS NOT NULL THEN
      UPDATE public.f24_entries SET stato = 'pagato', data_pagamento = least(v_data, (now() AT TIME ZONE 'Europe/Rome')::date), updated_at = now(),
             note = concat_ws(' · ', nullif(btrim(note), ''), c_pagato || to_char(v_data, 'DD/MM/YYYY'))
       WHERE id = v_id;
    END IF;
  END LOOP;
  RETURN NULL;
END
$function$;

CREATE OR REPLACE FUNCTION private.tes_classifica(p_company uuid, p_tx uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 t public.bank_transactions; amt numeric; impegnato numeric; resto numeric; cred boolean;
 tx_iban text; tx_nome text; tx_chiave text; causale text; ncaus text;
 cands jsonb:='[]'; confl jsonb:='[]'; c jsonb; rec record; pend record;
 num text; nnum text; subj text; motivi jsonb; conf jsonb; forza text; chiave text; party text; iban_doc text; verified boolean;
 own_accounts text[]; legs jsonb; ex jsonb; forti jsonb; medie jsonb; deboli jsonb;
 grp record; items jsonb; k int; m int; mask int; somma numeric; combo jsonb; combos jsonb; hasnc boolean;
 out jsonb; righe jsonb; diff numeric; intermediario boolean:=false; n_soggetto int; chiave_cli text; cod_ordini jsonb:='{}'; forn_ids uuid[]:='{}'; n_eff int; proprio boolean:=false; own_k text; cod jsonb; ord_ids uuid[]; diff_max numeric:=private.soglia_banca_differenza(p_company);
 rif_fatture text[]; riferita text[]; acconto_certo boolean;
BEGIN
 SELECT * INTO t FROM public.bank_transactions WHERE id=p_tx AND company_id=p_company;
 IF NOT FOUND THEN RAISE EXCEPTION 'Movimento non disponibile' USING ERRCODE='P0002'; END IF;
 amt:=abs(t.amount); cred:=t.transaction_type='credit';
 tx_iban:=coalesce(private.tes_iban(CASE WHEN cred THEN t.debtor_iban ELSE t.creditor_iban END),private.tes_iban(to_jsonb(t)->>'counterparty_iban'));
 tx_nome:=coalesce(nullif(CASE WHEN cred THEN t.debtor_name ELSE t.creditor_name END,''),nullif(to_jsonb(t)->>'counterparty_name',''));
 tx_chiave:=private.tes_chiave_nome(tx_nome);
 -- Una banca o un circuito di pagamento al posto del pagante non identifica nessuno.
 IF private.tes_norm(tx_nome)~'^(banca|banco) |\m(bank|bancaria|poste italiane|bancoposta|qonto|unicredit|intesa sanpaolo|bnl|bper|credem|fineco|mediolanum|paypal|stripe|satispay|nexi|sumup|revolut|n26)\M' THEN
  intermediario:=true; tx_chiave:='';
 END IF;
 causale:=concat_ws(' ',t.description,t.reference);
 rif_fatture:=private.tes_riferimenti_fattura(causale); ncaus:=private.tes_norm(concat_ws(' ',causale,tx_nome));

 -- Esclusioni
 IF coalesce(t.status,'booked')<>'booked' THEN
  RETURN jsonb_build_object('esito','da_gestire','natura','sconosciuta','regola','R-ESCLUSO','versione',1,'motivi','[]'::jsonb,'conflitti','[]'::jsonb,
   'mancanti',jsonb_build_array('Il movimento non è ancora contabilizzato dalla banca'),'candidati','[]'::jsonb,'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false);
 END IF;
 IF coalesce(t.currency,'EUR')<>'EUR' THEN
  RETURN jsonb_build_object('esito','da_gestire','natura','sconosciuta','regola','R-ESCLUSO','versione',1,'motivi','[]'::jsonb,'conflitti','[]'::jsonb,
   'mancanti',jsonb_build_array('Valuta diversa dall''euro: serve il cambio applicato dalla banca'),'candidati','[]'::jsonb,'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false);
 END IF;
 -- 28/11/2026 (lotto B): chiuso senza documento = chiuso, anche senza righe in bank_reconciliations.
 IF t.chiuso_senza_documento IS NOT NULL THEN RETURN private.tes_esito_chiuso(t.chiuso_senza_documento); END IF;
 SELECT coalesce(sum(abs(matched_amount)),0) INTO impegnato FROM public.bank_reconciliations WHERE company_id=p_company AND transaction_id=p_tx AND unmatched_at IS NULL;
 resto:=round(amt-impegnato,2);
 IF resto<=0.005 THEN
  RETURN jsonb_build_object('esito','automatico','natura','gia_riconciliato','regola','R-CHIUSO','versione',1,'motivi',jsonb_build_array('Movimento già interamente collegato'),
   'conflitti','[]'::jsonb,'mancanti','[]'::jsonb,'candidati','[]'::jsonb,'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false);
 END IF;
 amt:=resto;

 -- R-GIRO: l'IBAN della controparte è un altro conto della stessa azienda.
 own_accounts:=ARRAY(SELECT private.tes_iban(to_jsonb(a)->>'iban') FROM public.bank_accounts a WHERE a.company_id=p_company AND a.id IS DISTINCT FROM t.account_id AND private.tes_iban(to_jsonb(a)->>'iban') IS NOT NULL);
 -- 18/11/2026: la banca non manda l'IBAN della controparte (BCC, BPER via Distyra) e attacca le parole
 -- («BEN IMPRESA VULCANO SRLGIROCONTO»): un giroconto si riconosce anche dall'azienda stessa come
 -- beneficiaria («ben …») o ordinante («o/c: …»), o dalla parola attaccata.
 SELECT private.tes_chiave_nome(c.name) INTO own_k FROM public.companies c WHERE c.id=p_company;
 proprio:=length(coalesce(own_k,''))>=5 AND (strpos(replace(ncaus,' ',''),'ben'||own_k)>0 OR strpos(replace(ncaus,' ',''),'oc'||own_k)>0);
 IF (tx_iban IS NOT NULL AND tx_iban=ANY(own_accounts)) OR ncaus~'\m(giroconto|giro conto|trasferimento tra conti|girofondi)\M'
    OR strpos(replace(ncaus,' ',''),'giroconto')>0 OR proprio THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('tipo','movimento','id',o.id,'titolo',concat_ws(' · ',to_char(o.booking_date,'DD/MM/YYYY'),left(o.description,60)),'controparte',NULL,'residuo',abs(o.amount),'quota',amt,'commesse','[]'::jsonb) ORDER BY abs(o.booking_date-t.booking_date),o.id),'[]')
  INTO legs FROM public.bank_transactions o
  WHERE o.company_id=p_company AND o.id<>t.id AND o.account_id IS DISTINCT FROM t.account_id AND o.transaction_type<>t.transaction_type
   AND abs(abs(o.amount)-abs(t.amount))<0.005 AND abs(o.booking_date-t.booking_date)<=5
   AND o.chiuso_senza_documento IS NULL AND coalesce(o.reconciliation_status,'pending') NOT IN('reconciled','ignored')
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations x WHERE x.company_id=p_company AND x.transaction_id=o.id AND x.unmatched_at IS NULL)
   AND (tx_iban IS NULL OR o.account_id IN(SELECT a.id FROM public.bank_accounts a WHERE a.company_id=p_company AND private.tes_iban(to_jsonb(a)->>'iban')=tx_iban));
  RETURN jsonb_build_object('esito',CASE jsonb_array_length(legs) WHEN 0 THEN 'proposta' WHEN 1 THEN CASE WHEN tx_iban IS NOT NULL OR proprio THEN 'automatico' ELSE 'proposta' END ELSE 'scelta' END,
   'natura','giroconto','regola','R-GIRO','versione',1,
   'motivi',CASE WHEN tx_iban IS NOT NULL AND tx_iban=ANY(own_accounts) THEN jsonb_build_array('IBAN della controparte = un altro conto dell''azienda')
                 WHEN proprio THEN jsonb_build_array('Ordinante o beneficiario è l''azienda stessa') ELSE jsonb_build_array('Causale di giroconto') END,
   'conflitti','[]'::jsonb,
   'mancanti',CASE WHEN jsonb_array_length(legs)=0 THEN jsonb_build_array('Il movimento opposto sull''altro conto (entro 5 giorni) non è ancora importato') ELSE '[]'::jsonb END,
   'candidati',(SELECT coalesce(jsonb_agg(jsonb_build_object('chiave','giro:'||(l->>'id'),'forza',CASE WHEN tx_iban IS NOT NULL OR proprio THEN 'forte' ELSE 'media' END,'motivi',jsonb_build_array('Stesso importo, segno opposto, altro conto dell''azienda'),'conflitti','[]'::jsonb,'righe',jsonb_build_array(l))),'[]') FROM jsonb_array_elements(legs) l),
   'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false,
   'nota','Un giroconto non è un costo né un ricavo');
 END IF;

 -- R-STORNO: parola di storno e un movimento opposto dello stesso importo e della stessa controparte.
 IF ncaus~'\m(storno|stornato|rimborso|reso|retrocessione|restituzione|restituito|insoluto|richiamo|revoca)\M' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('tipo','movimento','id',o.id,'titolo',concat_ws(' · ',to_char(o.booking_date,'DD/MM/YYYY'),left(o.description,60)),'controparte',coalesce(o.debtor_name,o.creditor_name),'residuo',abs(o.amount),'quota',amt,'commesse','[]'::jsonb) ORDER BY o.booking_date DESC,o.id),'[]')
  INTO legs FROM public.bank_transactions o
  WHERE o.company_id=p_company AND o.id<>t.id AND o.transaction_type<>t.transaction_type AND abs(abs(o.amount)-amt)<0.005
   AND o.booking_date BETWEEN t.booking_date-60 AND t.booking_date
   AND ((tx_iban IS NOT NULL AND tx_iban IN(private.tes_iban(o.debtor_iban),private.tes_iban(o.creditor_iban)))
     OR (length(tx_chiave)>=5 AND tx_chiave IN(private.tes_chiave_nome(o.debtor_name),private.tes_chiave_nome(o.creditor_name))));
  IF jsonb_array_length(legs)>0 THEN
   RETURN jsonb_build_object('esito',CASE WHEN jsonb_array_length(legs)=1 THEN 'proposta' ELSE 'scelta' END,'natura','storno','regola','R-STORNO','versione',1,
    'motivi',jsonb_build_array('Causale di storno o rimborso','Movimento opposto dello stesso importo e della stessa controparte negli ultimi 60 giorni'),
    'conflitti','[]'::jsonb,'mancanti','[]'::jsonb,
    'candidati',(SELECT jsonb_agg(jsonb_build_object('chiave','storno:'||(l->>'id'),'forza','media','motivi',jsonb_build_array('Storno del movimento del '||(l->>'titolo')),'conflitti','[]'::jsonb,'righe',jsonb_build_array(l))) FROM jsonb_array_elements(legs) l),
    'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false,
    'nota','Lo storno riapre la partita del movimento originario: nessun ricavo o costo nuovo');
  END IF;
 END IF;

 -- R-F24: deleghe di pagamento; si collegano alle scadenze fiscali, mai a una commessa.
 IF NOT cred AND ncaus~'\m(f24|f 24|delega|deleghe|agenzia entrate|agenzia delle entrate|inps|inail|tributi|i24)\M' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('tipo','scadenza','id',s.id,'titolo',s.description,'controparte','Erario / enti','residuo',s.amount-coalesce(s.paid_amount,0),'quota',amt,'commesse','[]'::jsonb) ORDER BY abs(s.due_date-t.booking_date),s.id),'[]')
  INTO legs FROM public.scadenze s
  WHERE s.company_id=p_company AND s.direction='uscita' AND s.status IN('da_pagare','parziale') AND coalesce(s.is_previsionale,false)=false
   AND (to_jsonb(s)->>'tipo'='scadenza_fiscale' OR private.tes_norm(s.description)~'\m(f24|iva|ritenute|inps|tributi|imposte)\M')
   AND abs(s.amount-coalesce(s.paid_amount,0)-amt)<0.005 AND (s.due_date IS NULL OR abs(s.due_date-t.booking_date)<=20)
   AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations old WHERE old.company_id=p_company AND old.transaction_id=t.id AND old.unmatched_at IS NOT NULL AND old.scadenza_id=s.id);
  IF jsonb_array_length(legs)=0 THEN
   SELECT coalesce(jsonb_agg(jsonb_build_object('tipo','scadenza','id',s.id,'titolo',s.description,'controparte','Erario / enti','residuo',round(s.amount-coalesce(s.paid_amount,0),2),'quota',round(s.amount-coalesce(s.paid_amount,0),2),'commesse','[]'::jsonb) ORDER BY s.due_date,s.id),'[]')
   INTO items FROM (SELECT s.* FROM public.scadenze s
    WHERE s.company_id=p_company AND s.direction='uscita' AND s.status IN('da_pagare','parziale') AND coalesce(s.is_previsionale,false)=false
     AND (to_jsonb(s)->>'tipo'='scadenza_fiscale' OR private.tes_norm(s.description)~'\m(f24|iva|ritenute|inps|tributi|imposte)\M')
     AND s.amount-coalesce(s.paid_amount,0)>0.005 AND (s.due_date IS NULL OR abs(s.due_date-t.booking_date)<=20)
    ORDER BY s.due_date,s.id LIMIT 8) s;
   m:=jsonb_array_length(items); combos:='[]';
   IF m>=2 THEN
    FOR mask IN 3..(1<<m)-1 LOOP
     IF (SELECT count(*) FROM generate_series(0,m-1) bb WHERE mask&(1<<bb)<>0)<2 THEN CONTINUE; END IF;
     SELECT sum((items->bb->>'residuo')::numeric) INTO somma FROM generate_series(0,m-1) bb WHERE mask&(1<<bb)<>0;
     IF abs(somma-amt)<0.005 THEN
      SELECT jsonb_agg(items->bb ORDER BY bb) INTO righe FROM generate_series(0,m-1) bb WHERE mask&(1<<bb)<>0;
      combos:=combos||jsonb_build_array(jsonb_build_object('chiave','f24:'||md5(righe::text),'forza','media',
       'motivi',jsonb_build_array(format('Somma esatta di %s scadenze fiscali aperte',jsonb_array_length(righe))),'conflitti','[]'::jsonb,'righe',righe));
      EXIT WHEN jsonb_array_length(combos)>3;
     END IF;
    END LOOP;
   END IF;
   IF jsonb_array_length(combos)>0 THEN
    RETURN jsonb_build_object('esito',CASE WHEN jsonb_array_length(combos)=1 THEN 'proposta' ELSE 'scelta' END,
     'natura','f24','regola','R-F24','versione',1,'motivi',jsonb_build_array('Causale di delega F24 o di un ente')||(combos->0->'motivi'),'conflitti','[]'::jsonb,'mancanti','[]'::jsonb,
     'candidati',combos,'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false,'nota','Un F24 non è un costo di commessa: ogni componente chiude la sua scadenza');
   END IF;
  END IF;
  RETURN jsonb_build_object('esito',CASE jsonb_array_length(legs) WHEN 0 THEN 'da_gestire' WHEN 1 THEN 'automatico' ELSE 'scelta' END,
   'natura','f24','regola','R-F24','versione',1,'motivi',jsonb_build_array('Causale di delega F24 o di un ente'),'conflitti','[]'::jsonb,
   'mancanti',CASE WHEN jsonb_array_length(legs)=0 THEN jsonb_build_array('Una scadenza fiscale (F24) con lo stesso importo entro 20 giorni: senza, le componenti del modello non sono note') ELSE '[]'::jsonb END,
   'candidati',(SELECT coalesce(jsonb_agg(jsonb_build_object('chiave','f24:'||(l->>'id'),'forza','forte','motivi',jsonb_build_array('Scadenza fiscale con lo stesso importo'),'conflitti','[]'::jsonb,'righe',jsonb_build_array(l))),'[]') FROM jsonb_array_elements(legs) l),
   'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false,'nota','Un F24 non è un costo di commessa');
 END IF;

 -- R-RIBA (18/11/2026): distinta di RiBa passive. La banca scrive solo «RITIRO DISPOSIZIONE ELETTRONICA
 -- RIBA PER N. 0043 DEL 30/09/26»: quanti effetti e quando, non di chi. Le somme da sole non bastano
 -- (sul 10/09 di Vulcano più di 20 combinazioni di rate danno lo stesso resto al centesimo): si
 -- propongono le RiBa dei fornitori in scadenza quel giorno e già segnate pagate, come prova del
 -- pagamento, e si lascia aperta la differenza. Una rata va nella distinta della sua scadenza; una
 -- fattura con una sola RiBa può slittare a una distinta successiva se è segnata pagata in quei giorni.
 -- Mai automatico: lo conferma una persona.
 IF NOT cred AND ncaus~'\mritiro disposizione elettronica riba\M' AND ncaus~'\mper n \d+ del\M' THEN
  n_eff:=nullif(substring(ncaus from '\mper n (\d+) del\M'),'')::int;
  SELECT coalesce(jsonb_agg(jsonb_build_object('tipo','prova_ricevuta','id',g.id,'titolo','Fattura '||g.num||' · '||g.nome,'controparte',g.nome,
           'residuo',0,'quota',g.quota,'commesse','[]'::jsonb) ORDER BY g.nome,g.num),'[]'::jsonb),
         coalesce(sum(g.quota),0), count(DISTINCT g.fk)
    INTO righe, somma, k
  FROM (
   SELECT p.id, p.num, p.nome, p.fk, round(sum(p.imp),2) quota FROM (
    SELECT f.id, f.numero_fattura num, coalesce(s.name,f.cedente_ragione_sociale) nome,
      coalesce(f.fornitore_id::text,f.cedente_piva,f.cedente_ragione_sociale) fk, f.pagata_il pg,
      (x->>'scadenza')::date sc, (x->>'importo')::numeric imp, count(*) OVER (PARTITION BY f.id) nr,
      round(coalesce(f.netto_a_pagare,f.totale_documento),2) tot,
      (SELECT coalesce(sum(r.matched_amount),0) FROM public.bank_reconciliations r
        WHERE r.company_id=p_company AND r.unmatched_at IS NULL AND r.fattura_ricevuta_id=f.id) gia
    FROM public.fatture_ricevute f LEFT JOIN public.suppliers s ON s.id=f.fornitore_id AND s.company_id=f.company_id
     CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(f.piano_pagamento)='array' THEN f.piano_pagamento ELSE '[]'::jsonb END) x
    WHERE f.company_id=p_company AND x->>'modalita'='MP12' AND coalesce(f.tipo_documento,'') NOT IN('TD04','passive_credit_note')
      AND coalesce(f.stato,'') NOT IN('annullata','scartata','rifiutata','eliminata')
      AND f.pagata_il IS NOT NULL AND f.pagata_il>=t.booking_date-3
      AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations o WHERE o.company_id=p_company AND o.transaction_id=t.id
                      AND o.fattura_ricevuta_id=f.id)
   ) p
   WHERE (p.sc BETWEEN t.booking_date-3 AND t.booking_date+1)
      OR (p.nr=1 AND p.pg<=t.booking_date+1 AND p.sc<t.booking_date-3)
   GROUP BY p.id, p.num, p.nome, p.fk, p.tot, p.gia
   HAVING p.gia+sum(p.imp)<=p.tot+0.005
  ) g;
  IF jsonb_array_length(righe)=0 THEN
   RETURN jsonb_build_object('esito','da_gestire','natura','riba_distinta','regola','R-RIBA','versione',1,
    'motivi',jsonb_build_array(format('Distinta di %s RiBa passive',coalesce(n_eff::text,'?'))),'conflitti','[]'::jsonb,
    'mancanti',jsonb_build_array(CASE WHEN impegnato>0.005
       THEN format('Restano %s € della distinta senza fattura: RiBa di fatture non presenti o non segnate pagate in quei giorni. Serve il dettaglio della banca',round(amt,2))
       ELSE 'Nessuna RiBa di fornitore in scadenza in quei giorni risulta segnata pagata: senza il dettaglio della banca la distinta non si può dividere' END),
    'candidati','[]'::jsonb,'commesse','[]'::jsonb,'differenza',amt,'ripartizione_da_completare',false);
  ELSIF somma>amt+0.005 OR jsonb_array_length(righe)>100 THEN
   RETURN jsonb_build_object('esito','da_gestire','natura','riba_distinta','regola','R-RIBA','versione',1,
    'motivi',jsonb_build_array(format('Distinta di %s RiBa passive',coalesce(n_eff::text,'?'))),'conflitti','[]'::jsonb,
    'mancanti',jsonb_build_array(format('Le %s RiBa in scadenza segnate pagate (%s fornitori) fanno %s €, %s € più della distinta: almeno una non è passata. Serve il dettaglio della distinta dalla banca',
       jsonb_array_length(righe),k,round(somma,2),round(somma-amt,2))),
    'candidati','[]'::jsonb,'commesse','[]'::jsonb,'differenza',round(amt-somma,2),'ripartizione_da_completare',false);
  END IF;
  RETURN jsonb_build_object('esito','proposta','natura','riba_distinta','regola','R-RIBA','versione',1,
   'motivi',jsonb_build_array(format('Distinta di %s RiBa passive',coalesce(n_eff::text,'?')),
      format('%s RiBa di %s fornitori in scadenza in quei giorni e già segnate pagate: %s €',jsonb_array_length(righe),k,round(somma,2))),
   'conflitti','[]'::jsonb,
   'mancanti',CASE WHEN amt-somma>0.005 THEN jsonb_build_array(format('Restano %s € della distinta senza fattura: RiBa di fatture non presenti o non segnate pagate in quei giorni',round(amt-somma,2))) ELSE '[]'::jsonb END,
   'candidati',jsonb_build_array(jsonb_build_object('chiave','riba:'||md5(righe::text),'forza','media',
      'motivi',jsonb_build_array(format('%s RiBa in scadenza, già segnate pagate',jsonb_array_length(righe)),'Si collegano come prova: le fatture non cambiano'),
      'conflitti','[]'::jsonb,'righe',righe)),
   'commesse','[]'::jsonb,'differenza',round(amt-somma,2),'ripartizione_da_completare',false,
   'nota','La distinta resta aperta per la differenza finché non arriva il dettaglio della banca');
 END IF;

 -- Codici del committente nella causale (R-CODICE, 16/11/2026): solo per gli incassi.
 IF cred THEN cod_ordini:=private.tes_codici_in_causale(p_company,causale); END IF;
 -- Fornitori nominati nella causale (18/11/2026): una volta per movimento, non fattura per fattura.
 IF NOT cred THEN forn_ids:=ARRAY(SELECT s.id FROM public.suppliers s WHERE s.company_id=p_company AND private.tes_soggetto_in_causale(s.name,ncaus)); END IF;

 -- Candidati documentali
 FOR rec IN
  SELECT CASE WHEN coalesce(to_jsonb(d)->>'origine','nativa')='nativa' THEN 'documento' ELSE 'invoice' END tipo,d.id,d.numero titolo,d.numero numero,coalesce(nullif(to_jsonb(d)->>'anno','')::int,extract(year FROM nullif(to_jsonb(d)->>'data_emissione','')::date)::int) anno,
   coalesce(nullif(d.cliente_snapshot->>'ragione_sociale',''),nullif(d.cliente_snapshot->>'company_name',''),nullif(concat_ws(' ',d.cliente_snapshot->>'nome',d.cliente_snapshot->>'cognome'),'')) party,
   private.tes_iban(coalesce(d.cliente_snapshot->>'iban',d.cliente_snapshot->>'iban_bancario')) iban, NULL::uuid supplier_id,
   round(d.totale_da_pagare-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0),2) residuo, d.data_scadenza scad, (d.tipo='nota_credito') nc, nullif(to_jsonb(d)->>'data_emissione','')::date emissione
  FROM public.documenti_fiscali_elenco_operativo d
  WHERE cred AND d.company_id=p_company AND d.deleted_at IS NULL
   AND d.stato IN('emessa','inviata_sdi','consegnata','accettata','scaduta','parzialmente_pagata')
   AND d.tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito','nota_credito')
   AND d.totale_da_pagare-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)>0.005
  UNION ALL
  SELECT 'scadenza',s.id,s.description,coalesce(nullif(to_jsonb(cc)->>'documento_riferimento',''),s.description),
   extract(year FROM nullif(to_jsonb(cc)->>'documento_data','')::date)::int,
   f.name,private.tes_iban(to_jsonb(f)->>'iban'),s.supplier_id,round(s.amount-coalesce(s.paid_amount,0),2),s.due_date,false,nullif(to_jsonb(cc)->>'documento_data','')::date
  FROM public.scadenze s LEFT JOIN public.suppliers f ON f.id=s.supplier_id AND f.company_id=s.company_id
   LEFT JOIN public.company_costs cc ON cc.id=s.cost_id AND cc.company_id=s.company_id
  WHERE NOT cred AND s.company_id=p_company AND s.direction='uscita' AND s.status IN('da_pagare','parziale') AND coalesce(s.is_previsionale,false)=false
   AND coalesce(to_jsonb(s)->>'tipo','')<>'scadenza_fiscale' AND s.amount-coalesce(s.paid_amount,0)>0.005
  UNION ALL
  SELECT 'nota_ricevuta',n.id,concat_ws(' ','Nota di credito',n.numero_fattura),n.numero_fattura,extract(year FROM n.data_fattura)::int,
   coalesce(f.name,n.cedente_ragione_sociale),private.tes_iban(to_jsonb(f)->>'iban'),n.fornitore_id,round(abs(coalesce(n.totale_documento,0)),2),n.data_fattura,true,n.data_fattura
  FROM public.fatture_ricevute n LEFT JOIN public.suppliers f ON f.id=n.fornitore_id AND f.company_id=n.company_id
  WHERE NOT cred AND n.company_id=p_company AND n.tipo_documento IN('TD04','passive_credit_note') AND abs(coalesce(n.totale_documento,0))>0.005
   AND coalesce(n.stato,'') NOT IN('annullata','scartata','rifiutata','eliminata')
   AND NOT EXISTS(SELECT 1 FROM public.note_credito_storni z WHERE z.company_id=p_company AND z.nota_id=n.id)
  UNION ALL
  -- Rate dei fornitori (18/11/2026): il debito vero di chi contabilizza le fatture ricevute. Prima
  -- il motore guardava solo le scadenze in uscita e su Vulcano nessun pagamento ai fornitori poteva
  -- trovare il suo documento (0 su 409 uscite). Solo le rate di fornitori nominati nella causale o
  -- con lo stesso importo: le altre non possono essere questo pagamento.
  SELECT 'rata_fornitore',r.id,concat_ws(' · ','Fattura '||coalesce(f.numero_fattura,nullif(cc.documento_riferimento,''),cc.name),
     CASE WHEN (SELECT count(*) FROM public.rate_fornitori r2 WHERE r2.company_cost_id=r.company_cost_id)>1 THEN 'rata '||r.numero END),
   coalesce(f.numero_fattura,nullif(cc.documento_riferimento,'')),extract(year FROM coalesce(f.data_fattura,cc.documento_data))::int,
   coalesce(s.name,f.cedente_ragione_sociale),private.tes_iban(coalesce(nullif(r.iban,''),to_jsonb(s)->>'iban')),s.id,rs.residuo,r.scadenza,false,
   coalesce(f.data_fattura,cc.documento_data)
  FROM public.rate_fornitori r JOIN public.company_costs cc ON cc.id=r.company_cost_id AND cc.company_id=r.company_id
   LEFT JOIN public.fatture_ricevute f ON f.id=r.fattura_ricevuta_id AND f.company_id=r.company_id
   LEFT JOIN public.suppliers s ON s.id=coalesce(cc.supplier_id,f.fornitore_id) AND s.company_id=r.company_id
   CROSS JOIN LATERAL (SELECT private.fornitore_residuo_rata(r) residuo OFFSET 0) rs
  WHERE NOT cred AND r.company_id=p_company AND r.stato NOT IN('pagata','stornata') AND coalesce(r.importo,0)>0.005
   AND NOT EXISTS(SELECT 1 FROM public.scadenze x WHERE x.company_id=p_company AND x.cost_id=r.company_cost_id AND x.direction='uscita' AND x.status IN('da_pagare','parziale'))
   AND r.stato NOT IN('da_bloccare','richiamata') AND coalesce(cc.is_paid,false)=false AND cc.annullato_il IS NULL
   AND (s.id=ANY(forn_ids) OR abs(r.importo-amt)<0.005
        OR private.fornitore_quote_banca(p_company,null,r.id)>0
        OR EXISTS(SELECT 1 FROM public.prima_nota_entries p WHERE p.company_id=p_company AND p.cost_id=r.company_cost_id))
   AND (abs(rs.residuo-amt)<0.005 OR s.id=ANY(forn_ids)) AND rs.residuo>0.005
  UNION ALL
  -- Fatture ricevute da pagare senza rate (non ancora contabilizzate, o contabilizzate senza piano).
  SELECT 'ricevuta',f.id,concat_ws(' · ','Fattura '||f.numero_fattura,to_char(f.data_fattura,'DD/MM/YYYY')),f.numero_fattura,extract(year FROM f.data_fattura)::int,
   coalesce(s.name,f.cedente_ragione_sociale),private.tes_iban(to_jsonb(s)->>'iban'),s.id,saldo.residuo,NULL::date,false,f.data_fattura
  FROM public.fatture_ricevute f LEFT JOIN public.suppliers s ON s.id=f.fornitore_id AND s.company_id=f.company_id
   CROSS JOIN LATERAL private.fatture_ricevute_calcola_saldi(p_company,null,f.id) saldo
  WHERE NOT cred AND f.company_id=p_company AND f.pagata_il IS NULL
   AND (s.id=ANY(forn_ids) OR abs(coalesce(f.netto_a_pagare,f.totale_documento)-amt)<0.005
        OR private.fornitore_quote_banca(p_company,f.id,null)>0
        OR (cardinality(rif_fatture)=1 AND private.tes_riferimento_fattura_coincide(rif_fatture[1],f.numero_fattura,extract(year FROM f.data_fattura)::int))) AND coalesce(f.tipo_documento,'') NOT IN('TD04','passive_credit_note')
   AND coalesce(f.stato,'') NOT IN('annullata','scartata','rifiutata','eliminata') AND coalesce(f.netto_a_pagare,f.totale_documento,0)>0.005
   AND NOT EXISTS(SELECT 1 FROM public.rate_fornitori r WHERE r.fattura_ricevuta_id=f.id)
   AND (f.company_cost_id IS NULL OR NOT EXISTS(SELECT 1 FROM public.scadenze x WHERE x.company_id=p_company AND x.cost_id=f.company_cost_id AND x.direction='uscita' AND x.status IN('da_pagare','parziale')))
   AND saldo.residuo>0.005 AND (abs(saldo.residuo-amt)<0.005 OR s.id=ANY(forn_ids)
      OR (cardinality(rif_fatture)=1 AND private.tes_riferimento_fattura_coincide(rif_fatture[1],f.numero_fattura,extract(year FROM f.data_fattura)::int)))
  UNION ALL
  SELECT 'rata',i.id,concat_ws(' · ',o.order_code,i.label),NULL,NULL,coalesce(nullif(o.client_company,''),nullif(o.client_name,'')),NULL,NULL,round(i.amount,2),i.expected_date,false,NULL::date
  FROM public.order_installments i JOIN public.orders o ON o.id=i.order_id AND o.company_id=p_company AND o.deleted_at IS NULL
  WHERE cred AND NOT coalesce(i.is_paid,false) AND i.invoice_id IS NULL AND i.documento_fiscale_id IS NULL AND coalesce(i.amount,0)>0.005
 LOOP
  -- Abbinamenti annullati in passato non si ripropongono.
  IF EXISTS(SELECT 1 FROM public.bank_reconciliations old WHERE old.company_id=p_company AND old.transaction_id=t.id AND old.unmatched_at IS NOT NULL
     AND (rec.id IN(old.invoice_id,old.documento_id,old.scadenza_id,old.fattura_ricevuta_id,old.rata_fornitore_id) OR to_jsonb(old)->'payment_source'->>'documento_id'=rec.id::text OR to_jsonb(old)->'payment_source'->>'scadenza_id'=rec.id::text)) THEN
   CONTINUE;
  END IF;
  -- Un incasso non paga una fattura emessa dopo (18/11/2026): un bonifico di settembre non è il
  -- saldo né l'acconto di una fattura del 31/10. Su Vulcano proponeva parziali ed eccedenze su
  -- fatture successive, quando il bonifico era di una fattura già segnata pagata. Una settimana di
  -- margine per chi emette la fattura appena arriva il bonifico.
  IF ((cred AND rec.tipo IN('documento','invoice')) OR rec.tipo IN('rata_fornitore','ricevuta')) AND rec.emissione IS NOT NULL AND t.booking_date IS NOT NULL
     AND rec.emissione>t.booking_date+7 THEN
   CONTINUE;
  END IF;
  motivi:='[]'; conf:='[]'; subj:=NULL; party:=rec.party; chiave:=private.tes_chiave_nome(party);
  -- Identità
  verified:=false;
  IF tx_iban IS NOT NULL AND rec.tipo IN('documento','invoice') THEN
   SELECT public.partner_tax_key(coalesce(nullif(d.cliente_snapshot->>'partita_iva',''),nullif(d.cliente_snapshot->>'codice_fiscale','')))
     INTO chiave_cli FROM public.documenti_fiscali_elenco_operativo d WHERE d.id=rec.id AND d.company_id=p_company;
   IF length(coalesce(chiave_cli,''))>=8 THEN
    verified:=EXISTS(SELECT 1 FROM public.tesoreria_iban_verificati v WHERE v.company_id=p_company AND v.chiave_fiscale=chiave_cli AND v.iban=tx_iban AND v.revocato_at IS NULL);
    IF NOT verified AND EXISTS(SELECT 1 FROM public.tesoreria_iban_verificati v WHERE v.company_id=p_company AND v.chiave_fiscale<>chiave_cli AND v.iban=tx_iban AND v.revocato_at IS NULL) THEN
     conf:=conf||to_jsonb('IBAN verificato di un altro cliente'::text);
    END IF;
   END IF;
  END IF;
  IF tx_iban IS NOT NULL AND rec.supplier_id IS NOT NULL THEN
   verified:=EXISTS(SELECT 1 FROM public.fornitori_iban_storico v WHERE v.company_id=p_company AND v.fornitore_id=rec.supplier_id AND v.confermato AND private.tes_iban(v.iban)=tx_iban);
   IF NOT verified AND EXISTS(SELECT 1 FROM public.fornitori_iban_storico v WHERE v.company_id=p_company AND v.fornitore_id<>rec.supplier_id AND v.confermato AND private.tes_iban(v.iban)=tx_iban) THEN
    conf:=conf||to_jsonb('IBAN verificato di un altro fornitore'::text);
   END IF;
  END IF;
  IF verified THEN subj:='iban_verificato'; motivi:=motivi||to_jsonb('IBAN verificato della controparte'::text);
  ELSIF tx_iban IS NOT NULL AND rec.iban IS NOT NULL AND tx_iban=rec.iban THEN subj:='iban'; motivi:=motivi||to_jsonb('IBAN in anagrafica uguale'::text);
  ELSIF length(chiave)>=3 AND ((length(tx_chiave)>=4 AND (strpos(tx_chiave,chiave)>0 OR strpos(chiave,tx_chiave)>0)) OR (length(chiave)>=6 AND strpos(replace(ncaus,' ',''),chiave)>0) OR private.tes_parole_nome_in_causale(party,ncaus)
         OR private.tes_soggetto_in_causale(party,ncaus)) THEN
   subj:='nome'; motivi:=motivi||to_jsonb('Controparte corrispondente'::text);
  END IF;
  -- Numero con anno e soggetto
  nnum:=CASE WHEN rec.numero IS NOT NULL THEN private.tes_numero_in_causale(causale,private.tes_numero_nucleo(rec.numero),rec.anno) ELSE 'no' END;
  -- 18/11/2026: i fornitori mettono la serie in coda («42/001», «330/001»): il nucleo prendeva la serie.
  IF nnum='no' AND rec.tipo IN('rata_fornitore','ricevuta') AND private.tes_numero_intero_in_causale(causale,rec.numero) THEN nnum:='si'; END IF;
  IF nnum='anno_diverso' THEN conf:=conf||to_jsonb(format('Il numero %s compare con un anno diverso da %s',rec.numero,rec.anno)); END IF;
  IF nnum IN('si','anno') THEN
   motivi:=motivi||to_jsonb(CASE WHEN nnum='anno' THEN 'Numero e anno del documento nella causale' ELSE 'Numero del documento nella causale' END);
   -- Il numero vale insieme al soggetto: un pagante diverso serve un rapporto documentato.
   IF subj IS NULL AND length(tx_chiave)>=4 AND length(chiave)>=4 THEN
    IF EXISTS(SELECT 1 FROM public.tesoreria_paganti_autorizzati pa WHERE pa.company_id=p_company AND pa.revocato_at IS NULL
        AND (private.tes_chiave_nome(pa.soggetto_nome)=chiave OR pa.soggetto_id=rec.supplier_id)
        AND (private.tes_chiave_nome(pa.pagante_nome)=tx_chiave OR private.tes_iban(pa.pagante_iban)=tx_iban)) THEN
     subj:='terzo_documentato'; motivi:=motivi||to_jsonb('Pagante terzo con rapporto documentato'::text);
    ELSE
     conf:=conf||to_jsonb(CASE WHEN cred THEN format('Il pagante «%s» non è l''intestatario «%s» e non c''è un rapporto documentato',tx_nome,party)
                               ELSE format('Il beneficiario «%s» non è il fornitore «%s» e non c''è un rapporto documentato',tx_nome,party) END);
    END IF;
   END IF;
  END IF;
  -- Codice commessa: la commessa del candidato ha un codice che è nella causale.
  cod:=NULL;
  IF cod_ordini<>'{}'::jsonb THEN
   ord_ids:=private.tes_ordini_riga(p_company,rec.tipo,rec.id);
   SELECT cod_ordini->(o::text) INTO cod FROM unnest(ord_ids) o WHERE cod_ordini ? (o::text) LIMIT 1;
   IF cod IS NOT NULL THEN
    motivi:=motivi||to_jsonb(format('Codice commessa «%s» nella causale (commessa %s)',cod->>'codice',cod->>'commessa'));
   END IF;
  END IF;
  -- Data
  IF rec.scad IS NOT NULL AND t.booking_date IS NOT NULL AND abs(t.booking_date-rec.scad)<=30 THEN motivi:=motivi||to_jsonb('Data entro 30 giorni dalla scadenza'::text); END IF;
  forza:=CASE WHEN subj IN('iban_verificato','terzo_documentato') OR (nnum IN('si','anno') AND subj IS NOT NULL) OR (cod IS NOT NULL AND subj IS NOT NULL) THEN 'forte'
              WHEN subj IS NOT NULL OR cod IS NOT NULL OR (nnum IN('si','anno') AND length(private.tes_numero_nucleo(rec.numero))>=3) THEN 'media' ELSE 'debole' END;
  riferita := array(select r from unnest(rif_fatture) r where not rec.nc
    and rec.tipo <> 'rata' and private.tes_riferimento_fattura_coincide(r, rec.numero, rec.anno));
  c:=jsonb_build_object('tipo',rec.tipo,'id',rec.id,'titolo',rec.titolo,'controparte',party,'chiave_soggetto',chiave,'residuo',CASE WHEN rec.nc THEN -rec.residuo ELSE rec.residuo END,
   'nc',rec.nc,'forza',forza,'motivi',motivi,'conflitti',conf,'data',rec.scad,'riferimenti',riferita,'soggetto',subj);
  -- Un conflitto conta solo su un candidato che, per importo, potrebbe essere questo pagamento.
  IF jsonb_array_length(conf)>0 THEN
   IF cardinality(riferita)>0 OR abs(rec.residuo-amt)<=greatest(diff_max,0.005) THEN confl:=confl||jsonb_build_array(c); END IF;
  ELSE cands:=cands||jsonb_build_array(c); END IF;
 END LOOP;

 IF cardinality(rif_fatture)>0 THEN
  SELECT coalesce(jsonb_agg(x),'[]') INTO cands FROM jsonb_array_elements(cands) x
  WHERE jsonb_array_length(x->'riferimenti')>0;
  SELECT coalesce(jsonb_agg(x),'[]') INTO confl FROM jsonb_array_elements(confl) x
  WHERE jsonb_array_length(x->'riferimenti')>0 OR jsonb_array_length(cands)=0;
 END IF;

 -- La causale cita una fattura dello stesso cliente già segnata pagata senza movimento (18/11/2026).
 -- Su Vulcano 442 fatture risultano pagate senza banca (importate pagate, foglio «Incassi»): il
 -- bonifico «SALDO FATT. N. 1/170» di Colombo finiva proposto come eccedenza della 1/117. Se il
 -- bonifico dice quale fattura paga e quella è già chiusa, non si propone nient'altro: lo si dice.
 IF cred AND cardinality(rif_fatture)<=1
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cands) x WHERE x->>'forza'='forte') THEN
  SELECT d.id, d.numero, round(greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0)),2) tot INTO pend
    FROM public.documenti_fiscali_elenco_operativo d
   WHERE d.company_id=p_company AND d.deleted_at IS NULL
     AND d.tipo IN('fattura','fattura_pa','parcella','fattura_accompagnatoria','fattura_riepilogativa','nota_debito')
     AND d.totale_da_pagare>0.005 AND d.totale_da_pagare-coalesce(d.importo_pagato,0)-coalesce(d.stornato,0)<=0.005
     AND amt<=d.totale_da_pagare+greatest(diff_max,0.005)
     AND (t.booking_date IS NULL OR nullif(to_jsonb(d)->>'data_emissione','')::date IS NULL
          OR nullif(to_jsonb(d)->>'data_emissione','')::date<=t.booking_date+7)
     AND (cardinality(rif_fatture)=0 OR private.tes_riferimento_fattura_coincide(rif_fatture[1],d.numero,
       coalesce(nullif(to_jsonb(d)->>'anno','')::int,extract(year FROM nullif(to_jsonb(d)->>'data_emissione','')::date)::int)))
     AND length(private.tes_numero_nucleo(d.numero))>=2 AND strpos(causale,private.tes_numero_nucleo(d.numero))>0
     AND private.tes_numero_in_causale(causale,private.tes_numero_nucleo(d.numero),
          coalesce(nullif(to_jsonb(d)->>'anno','')::int,extract(year FROM nullif(to_jsonb(d)->>'data_emissione','')::date)::int)) IN('si','anno')
     AND amt<=greatest(0,least(coalesce(d.totale_da_pagare,0),coalesce(d.importo_pagato,0))-coalesce((SELECT sum(br.matched_amount) FROM public.bank_reconciliations br WHERE br.company_id=p_company AND br.unmatched_at IS NULL AND d.id IN(br.invoice_id,br.documento_id)),0))
     AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.transaction_id=p_tx AND r.unmatched_at IS NULL AND d.id IN(r.invoice_id,r.documento_id))
     AND EXISTS(SELECT 1 FROM (SELECT coalesce(nullif(d.cliente_snapshot->>'ragione_sociale',''),nullif(d.cliente_snapshot->>'company_name',''),
                  nullif(concat_ws(' ',d.cliente_snapshot->>'nome',d.cliente_snapshot->>'cognome'),'')) nome) z
                WHERE length(private.tes_chiave_nome(z.nome))>=4
                  AND ((length(tx_chiave)>=4 AND (strpos(tx_chiave,private.tes_chiave_nome(z.nome))>0 OR strpos(private.tes_chiave_nome(z.nome),tx_chiave)>0))
                       OR (length(private.tes_chiave_nome(z.nome))>=6 AND strpos(replace(ncaus,' ',''),private.tes_chiave_nome(z.nome))>0)
                       OR private.tes_parole_nome_in_causale(z.nome,ncaus) OR private.tes_soggetto_in_causale(z.nome,ncaus)))
   ORDER BY abs(d.totale_da_pagare-amt), d.id LIMIT 1;
  IF pend.id IS NOT NULL THEN
   -- 18/11/2026: il movimento è la prova di un incasso già registrato. Si collega senza toccare la
   -- fattura; da solo solo se l'importo è quello della fattura.
   RETURN jsonb_build_object('esito',CASE WHEN abs(pend.tot-amt)<=greatest(diff_max,0.005) THEN 'automatico' ELSE 'proposta' END,
    'natura','gia_incassata','regola','R-GIA-INCASSATA','versione',2,
    'motivi',jsonb_build_array(format('La causale cita la fattura %s dello stesso cliente',pend.numero),'La fattura risulta già pagata, senza movimento di banca'),
    'conflitti','[]'::jsonb,
    'mancanti','[]'::jsonb,
    'candidati',jsonb_build_array(jsonb_build_object('chiave','prova:'||pend.id,'forza','forte',
      'motivi',jsonb_build_array(format('La causale cita la fattura %s dello stesso cliente',pend.numero),'Si collega come prova del pagamento: la fattura non cambia'),
      'conflitti','[]'::jsonb,
      'righe',jsonb_build_array(jsonb_build_object('tipo','prova_fattura','id',pend.id,'titolo','Fattura '||pend.numero||' (già pagata)','controparte',NULL,'residuo',0,'quota',amt,'commesse','[]'::jsonb)))),
    'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false,
    'documento_gia_pagato',jsonb_build_object('id',pend.id,'numero',pend.numero,'totale',pend.tot));
  END IF;
 END IF;

 -- Fattura del fornitore già segnata pagata senza movimento (18/11/2026). In Vulcano chi smista le
 -- ricevute segna «pagata il» con la data vera del bonifico: stesso fornitore, stesso importo e
 -- data entro 3 giorni (o il numero in causale) bastano a dire che questo è quel pagamento. Il
 -- leasing che addebita 1.987,44 € ogni mese si distingue solo così.
 IF NOT cred AND cardinality(rif_fatture)<=1
   AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(cands) x WHERE x->>'forza'='forte' AND abs((x->>'residuo')::numeric-amt)<0.005) THEN
  SELECT coalesce(jsonb_agg(to_jsonb(z) ORDER BY z.dd,z.id),'[]') INTO ex FROM (
   SELECT f.id, f.numero_fattura num, coalesce(s.name,f.cedente_ragione_sociale) nome, f.pagata_il, f.fornitore_id, abs(f.pagata_il-t.booking_date) dd,
    (private.tes_numero_intero_in_causale(causale,f.numero_fattura)
     OR private.tes_numero_in_causale(causale,private.tes_numero_nucleo(f.numero_fattura),extract(year FROM f.data_fattura)::int) IN('si','anno')) numero_ok,
    -- segnata pagata ma con la rata ancora aperta: si chiude la rata, non basta la prova
    (SELECT r.id FROM public.rate_fornitori r WHERE r.fattura_ricevuta_id=f.id AND r.stato NOT IN('pagata','stornata') AND abs(r.importo-amt)<0.005 ORDER BY r.scadenza,r.id LIMIT 1) rata_id
   FROM public.fatture_ricevute f LEFT JOIN public.suppliers s ON s.id=f.fornitore_id AND s.company_id=f.company_id
   WHERE f.company_id=p_company AND f.pagata_il IS NOT NULL AND coalesce(f.tipo_documento,'') NOT IN('TD04','passive_credit_note')
     AND coalesce(f.stato,'') NOT IN('annullata','scartata','rifiutata','eliminata')
     AND abs(coalesce(f.netto_a_pagare,f.totale_documento,0)-amt)<0.005
     AND (t.booking_date IS NULL OR f.data_fattura IS NULL OR f.data_fattura<=t.booking_date+7)
     AND f.fornitore_id=ANY(forn_ids)
     AND (cardinality(rif_fatture)=0 OR private.tes_riferimento_fattura_coincide(rif_fatture[1],f.numero_fattura,extract(year FROM f.data_fattura)::int))
     AND (NOT EXISTS(SELECT 1 FROM public.rate_fornitori r WHERE r.fattura_ricevuta_id=f.id AND r.stato NOT IN('pagata','stornata'))
          OR EXISTS(SELECT 1 FROM public.rate_fornitori r WHERE r.fattura_ricevuta_id=f.id AND r.stato NOT IN('pagata','stornata') AND abs(r.importo-amt)<0.005))
     AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations r WHERE r.company_id=p_company AND r.unmatched_at IS NULL AND r.fattura_ricevuta_id=f.id)
     AND NOT EXISTS(SELECT 1 FROM public.bank_reconciliations o WHERE o.company_id=p_company AND o.transaction_id=t.id AND o.unmatched_at IS NOT NULL AND o.fattura_ricevuta_id=f.id)
  ) z WHERE z.numero_ok OR (z.dd<=7
     -- 18/11/2026: la sola data non vale se la causale cita un'altra fattura dello stesso fornitore
     -- (Forti Costruzioni «saldo fattura n.13/26» non è la 28-FE, anche se importo e data coincidono).
     AND NOT EXISTS(SELECT 1 FROM public.fatture_ricevute f2 WHERE f2.company_id=p_company AND f2.fornitore_id=z.fornitore_id AND f2.id<>z.id
       AND (private.tes_numero_intero_in_causale(causale,f2.numero_fattura)
            OR private.tes_numero_in_causale(causale,private.tes_numero_nucleo(f2.numero_fattura),extract(year FROM f2.data_fattura)::int) IN('si','anno'))));
  IF jsonb_array_length(ex)>1 AND EXISTS(SELECT 1 FROM jsonb_array_elements(ex) x WHERE (x->>'numero_ok')::boolean AND (x->>'dd')::int<=7) THEN
   SELECT jsonb_agg(x) INTO ex FROM jsonb_array_elements(ex) x WHERE (x->>'numero_ok')::boolean AND (x->>'dd')::int<=7;
  END IF;
  IF jsonb_array_length(ex)>0 THEN
   RETURN jsonb_build_object('esito',CASE WHEN jsonb_array_length(ex)=1 THEN 'automatico' ELSE 'scelta' END,
    'natura','gia_pagata','regola','R-GIA-PAGATA','versione',1,
    'motivi',jsonb_build_array('Fattura del fornitore già segnata pagata, senza movimento di banca'),
    'conflitti','[]'::jsonb,'mancanti','[]'::jsonb,
    'candidati',(SELECT jsonb_agg(jsonb_build_object('chiave','prova:'||(x->>'id'),'forza','forte',
       'motivi',jsonb_build_array('Fornitore corrispondente','Importo uguale',
          CASE WHEN (x->>'dd')::int<=7 THEN format('Segnata pagata il %s',to_char((x->>'pagata_il')::date,'DD/MM/YYYY')) ELSE 'Numero della fattura nella causale' END),
       'conflitti','[]'::jsonb,
       'righe',jsonb_build_array(CASE WHEN x->>'rata_id' IS NOT NULL
          THEN jsonb_build_object('tipo','rata_fornitore','id',x->>'rata_id','titolo','Fattura '||(x->>'num')||' (segnata pagata, rata ancora aperta)','controparte',x->>'nome','residuo',amt,'quota',amt,'commesse','[]'::jsonb)
          ELSE jsonb_build_object('tipo','prova_ricevuta','id',x->>'id','titolo','Fattura '||(x->>'num')||' (già pagata)','controparte',x->>'nome','residuo',0,'quota',amt,'commesse','[]'::jsonb) END)))
     FROM jsonb_array_elements(ex) x),
    'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false);
  END IF;
 END IF;

 -- Un riferimento assente o discordante lascia il movimento da verificare.
 IF cardinality(rif_fatture)>0 AND (
   EXISTS(SELECT 1 FROM unnest(rif_fatture) r WHERE NOT EXISTS(
     SELECT 1 FROM jsonb_array_elements(cands) x WHERE x->'riferimenti' ? r))
   OR jsonb_array_length(confl)>0
 ) THEN
   RETURN jsonb_build_object('esito',CASE WHEN jsonb_array_length(confl)>0 THEN 'conflitto' ELSE 'da_gestire' END,
     'natura','documento','regola','R-RIFERIMENTO-FATTURA','versione',1,'candidati','[]'::jsonb,
     'motivi',jsonb_build_array('La causale cita '||array_to_string(rif_fatture,', ')),
     'conflitti',coalesce((SELECT jsonb_agg(jsonb_build_object('tipo',x->>'tipo','id',x->>'id','titolo',x->>'titolo','motivi',x->'conflitti'))
       FROM jsonb_array_elements(confl) x),'[]'::jsonb),
     'mancanti',jsonb_build_array('Verifica le fatture citate, la controparte e il residuo.'),
     'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false);
 END IF;

 -- 1. Documento unico con l'importo esatto (le note di credito non si pagano da sole).
 SELECT coalesce(jsonb_agg(x ORDER BY x->>'id'),'[]') INTO forti FROM jsonb_array_elements(cands) x WHERE NOT (x->>'nc')::boolean AND x->>'tipo'<>'rata' AND abs((x->>'residuo')::numeric-amt)<0.005 AND x->>'forza'='forte';
 SELECT coalesce(jsonb_agg(x ORDER BY x->>'id'),'[]') INTO medie FROM jsonb_array_elements(cands) x WHERE NOT (x->>'nc')::boolean AND x->>'tipo'<>'rata' AND abs((x->>'residuo')::numeric-amt)<0.005 AND x->>'forza'='media';
 -- 23/11/2026 (Florin: «sì, in automatico»). Un pagamento in USCITA che ha un solo documento del
 -- fornitore con quell'importo esatto, riconosciuto per nome o per IBAN, senza conflitti e senza un
 -- altro numero di fattura in causale, è quel pagamento: Enel, Agesp, Aemme, La C2 restavano
 -- «proposta» per settimane e nessuno le confermava.
 IF NOT cred AND jsonb_array_length(forti)=0 AND jsonb_array_length(medie)=1 AND jsonb_array_length(confl)=0
    AND cardinality(rif_fatture)=0 AND (medie->0->>'soggetto') IN ('nome','iban')
    AND (medie->0->>'tipo') IN ('ricevuta','rata_fornitore') THEN
  forti:=jsonb_build_array(jsonb_set(medie->0,'{forza}','"forte"'::jsonb)
           ||jsonb_build_object('motivi',(medie->0->'motivi')||to_jsonb('Unico documento del fornitore con questo importo'::text)));
  medie:='[]'::jsonb;
 END IF;
 IF cardinality(rif_fatture)<=1 AND (jsonb_array_length(forti)>0 OR jsonb_array_length(medie)>0) THEN
  ex:=CASE WHEN jsonb_array_length(forti)>0 THEN forti ELSE medie END;
  out:=jsonb_build_object('esito',CASE WHEN jsonb_array_length(ex)>1 THEN 'scelta' WHEN jsonb_array_length(forti)=1 AND jsonb_array_length(confl)=0 AND (
      cardinality(rif_fatture)=0 OR (SELECT count(*) FROM jsonb_array_elements(cands) x WHERE x->>'forza'='forte')=1
    ) THEN 'automatico' ELSE 'proposta' END,
   'natura','documento','regola','R-DOC','versione',1,'differenza',0);
  out:=out||jsonb_build_object('candidati',(SELECT jsonb_agg(jsonb_build_object('chiave',(x->>'tipo')||':'||(x->>'id'),'forza',x->>'forza','motivi',(x->'motivi')||to_jsonb('Importo uguale al residuo'::text),'conflitti','[]'::jsonb,
    'righe',jsonb_build_array(jsonb_build_object('tipo',x->>'tipo','id',x->>'id','titolo',x->>'titolo','controparte',x->>'controparte','residuo',(x->>'residuo')::numeric,'quota',amt)))) FROM jsonb_array_elements(ex) x));
 END IF;

 -- 2. Cumulativo (con eventuali note di credito): partite dello stesso soggetto che sommano esattamente.
 IF out IS NULL THEN
  combos:='[]';
  FOR grp IN SELECT x->>'chiave_soggetto' k,jsonb_agg(x ORDER BY x->>'data' NULLS LAST,x->>'id') its FROM jsonb_array_elements(cands) x
             WHERE x->>'forza' IN('forte','media') AND length(coalesce(x->>'chiave_soggetto',''))>=4 AND x->>'tipo'<>'rata' GROUP BY 1 LOOP
   items:=grp.its; m:=least(jsonb_array_length(items),8);
   IF m<2 THEN CONTINUE; END IF;
   FOR mask IN 3..(1<<m)-1 LOOP
    IF (SELECT count(*) FROM generate_series(0,m-1) b WHERE mask&(1<<b)<>0)<2 THEN CONTINUE; END IF;
    IF cardinality(rif_fatture)>1 AND EXISTS(SELECT 1 FROM unnest(rif_fatture) r WHERE NOT EXISTS(
      SELECT 1 FROM generate_series(0,m-1) b WHERE mask&(1<<b)<>0 AND items->b->'riferimenti' ? r
    )) THEN CONTINUE; END IF;
    SELECT sum((items->b->>'residuo')::numeric),bool_or((items->b->>'nc')::boolean) INTO somma,hasnc FROM generate_series(0,m-1) b WHERE mask&(1<<b)<>0;
    IF abs(somma-amt)<0.005 AND (SELECT count(*) FROM generate_series(0,m-1) b WHERE mask&(1<<b)<>0 AND NOT (items->b->>'nc')::boolean)>=1 THEN
     SELECT jsonb_agg(jsonb_build_object('tipo',items->b->>'tipo','id',items->b->>'id','titolo',items->b->>'titolo','controparte',items->b->>'controparte','residuo',(items->b->>'residuo')::numeric,'quota',(items->b->>'residuo')::numeric) ORDER BY b) INTO righe
     FROM generate_series(0,m-1) b WHERE mask&(1<<b)<>0;
     combos:=combos||jsonb_build_array(jsonb_build_object('chiave','cumulo:'||md5(righe::text),'forza','media','nc',hasnc,
      'motivi',jsonb_build_array('Stesso soggetto',format('Somma esatta di %s partite aperte',jsonb_array_length(righe)))||CASE WHEN hasnc THEN jsonb_build_array('Compensata con nota di credito') ELSE '[]'::jsonb END,
      'conflitti','[]'::jsonb,'righe',righe));
     EXIT WHEN jsonb_array_length(combos)>3;
    END IF;
   END LOOP;
  END LOOP;
  IF jsonb_array_length(combos)>0 THEN
   out:=jsonb_build_object('esito',CASE WHEN jsonb_array_length(combos)=1 THEN 'proposta' ELSE 'scelta' END,
    'natura',CASE WHEN (SELECT bool_or((x->>'nc')::boolean) FROM jsonb_array_elements(combos) x) THEN 'compensazione_nc' ELSE 'cumulativo' END,
    'regola',CASE WHEN (SELECT bool_or((x->>'nc')::boolean) FROM jsonb_array_elements(combos) x) THEN 'R-NC' ELSE 'R-CUMULO' END,'versione',1,'differenza',0,
    'candidati',(SELECT jsonb_agg(x-'nc') FROM jsonb_array_elements(combos) x));
  END IF;
 END IF;

 IF out IS NULL AND cardinality(rif_fatture)>1 THEN
   RETURN jsonb_build_object('esito','da_gestire','natura','cumulativo','regola','R-RIFERIMENTO-FATTURA','versione',1,
     'candidati','[]'::jsonb,'motivi',jsonb_build_array('La causale cita più fatture'),
     'conflitti','[]'::jsonb,'mancanti',jsonb_build_array('Verifica le quote delle fatture citate: i residui non quadrano con il movimento.'),
     'commesse','[]'::jsonb,'differenza',0,'ripartizione_da_completare',false);
 END IF;

 -- 3. Differenza fino alla soglia dell'azienda (default 1 €: commissione o arrotondamento), soggetto certo.
 IF out IS NULL THEN
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'id'),'[]') INTO ex FROM jsonb_array_elements(cands) x
  WHERE NOT (x->>'nc')::boolean AND x->>'tipo' NOT IN('rata','rata_fornitore','ricevuta') AND x->>'forza' IN('forte','media') AND abs((x->>'residuo')::numeric-amt) BETWEEN 0.005 AND diff_max;
  IF jsonb_array_length(ex)>0 THEN
   out:=jsonb_build_object('esito',CASE WHEN jsonb_array_length(ex)=1 THEN 'proposta' ELSE 'scelta' END,'natura','differenza','regola','R-DIFF','versione',1,
    'differenza',round((ex->0->>'residuo')::numeric-amt,2),
    'candidati',(SELECT jsonb_agg(jsonb_build_object('chiave','diff:'||(x->>'id'),'forza',x->>'forza','motivi',(x->'motivi')||to_jsonb(format('Differenza di %s € da classificare (commissione o arrotondamento)',round(abs((x->>'residuo')::numeric-amt),2))),'conflitti','[]'::jsonb,
     'righe',jsonb_build_array(jsonb_build_object('tipo',x->>'tipo','id',x->>'id','titolo',x->>'titolo','controparte',x->>'controparte','residuo',(x->>'residuo')::numeric,'quota',least(amt,(x->>'residuo')::numeric)))))
     FROM jsonb_array_elements(ex) x));
  END IF;
 END IF;

 -- 4. Acconto prima della fattura: rata della commessa del cliente, non ancora fatturata.
 IF out IS NULL AND cred THEN
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'id'),'[]') INTO ex FROM jsonb_array_elements(cands) x
  WHERE x->>'tipo'='rata' AND x->>'forza' IN('forte','media') AND abs((x->>'residuo')::numeric-amt)<0.005;
  IF jsonb_array_length(ex)>0 THEN
   out:=jsonb_build_object('esito',CASE WHEN jsonb_array_length(ex)=1 THEN 'proposta' ELSE 'scelta' END,'natura','acconto','regola','R-ACCONTO','versione',1,'differenza',0,
    'nota','L''acconto si collega alla rata: quando arriva la fattura della rata il denaro è già contato',
    'candidati',(SELECT jsonb_agg(jsonb_build_object('chiave','rata:'||(x->>'id'),'forza','media','motivi',(x->'motivi')||to_jsonb('Rata della commessa non ancora fatturata, stesso importo'::text),'conflitti','[]'::jsonb,
     'righe',jsonb_build_array(jsonb_build_object('tipo','rata','id',x->>'id','titolo',x->>'titolo','controparte',x->>'controparte','residuo',(x->>'residuo')::numeric,'quota',amt)))) FROM jsonb_array_elements(ex) x));
  END IF;
 END IF;

 -- 5. Parziale o eccedente su un documento del soggetto certo.
 IF out IS NULL THEN
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'id'),'[]') INTO ex FROM jsonb_array_elements(cands) x
  WHERE NOT (x->>'nc')::boolean AND (x->>'tipo' NOT IN('rata','rata_fornitore','ricevuta')
    OR (x->>'tipo' IN('rata_fornitore','ricevuta') AND cardinality(rif_fatture)=1
      AND x->'riferimenti' ? rif_fatture[1] AND x->>'forza'='forte'
      AND amt<(x->>'residuo')::numeric)) AND (x->>'forza'='forte' OR (x->>'forza'='media' AND x->'motivi' @> '["Controparte corrispondente"]'::jsonb) OR (x->>'forza'='media' AND (x->'motivi')::text LIKE '%IBAN%') OR (x->>'forza'='media' AND (x->'motivi')::text LIKE '%Codice commessa%'));
  -- un parziale ha senso su un solo documento; se ce ne sono più, prima quelli col numero in causale
  IF jsonb_array_length(ex)>1 AND EXISTS(SELECT 1 FROM jsonb_array_elements(ex) x WHERE (x->'motivi')::text LIKE '%Numero%') THEN
   SELECT jsonb_agg(x) INTO ex FROM jsonb_array_elements(ex) x WHERE (x->'motivi')::text LIKE '%Numero%';
  END IF;
  IF jsonb_array_length(ex)>0 THEN
   diff:=CASE WHEN jsonb_array_length(ex)=1 THEN greatest(round(amt-(ex->0->>'residuo')::numeric,2),0) ELSE 0 END;
   acconto_certo:=NOT cred AND jsonb_array_length(ex)=1 AND jsonb_array_length(cands)=1
     AND jsonb_array_length(confl)=0 AND cardinality(rif_fatture)=1
     AND ex->0->>'tipo' IN('rata_fornitore','ricevuta') AND amt<(ex->0->>'residuo')::numeric
     AND (length(tx_chiave)>=4 AND tx_chiave=ex->0->>'chiave_soggetto'
       OR ex->0->'motivi' @> '["IBAN verificato della controparte"]'::jsonb)
     AND ncaus~'\m(acconto|anticipo|tranche|pagamento parziale)\M';
   out:=jsonb_build_object('esito',CASE WHEN acconto_certo THEN 'automatico' WHEN jsonb_array_length(ex)=1 THEN 'proposta' ELSE 'scelta' END,
    'natura',CASE WHEN acconto_certo THEN 'documento' WHEN jsonb_array_length(ex)=1 AND amt>(ex->0->>'residuo')::numeric THEN 'eccedenza' ELSE 'parziale' END,
    'regola',CASE WHEN acconto_certo THEN 'R-PARZIALE-FORNITORE' ELSE 'R-PARZIALE' END,'versione',1,'differenza',diff,
    'candidati',(SELECT jsonb_agg(jsonb_build_object('chiave','parz:'||(x->>'id'),'forza',x->>'forza',
      'motivi',(x->'motivi')||to_jsonb(CASE WHEN amt<(x->>'residuo')::numeric THEN format('Pagamento parziale: resteranno %s €',round((x->>'residuo')::numeric-amt,2)) ELSE format('Il movimento supera il residuo di %s €: il resto va qualificato (acconto o eccedenza), non è un ricavo',round(amt-(x->>'residuo')::numeric,2)) END),
      'conflitti','[]'::jsonb,
      'righe',jsonb_build_array(jsonb_build_object('tipo',x->>'tipo','id',x->>'id','titolo',x->>'titolo','controparte',x->>'controparte','residuo',(x->>'residuo')::numeric,'quota',least(amt,(x->>'residuo')::numeric)))))
     FROM jsonb_array_elements(ex) x));
  END IF;
 END IF;

 -- Conflitti senza alternative valide: blocco.
 IF out IS NULL AND jsonb_array_length(confl)>0 THEN
  out:=jsonb_build_object('esito','conflitto','natura','documento','regola','R-CONFLITTO','versione',1,'differenza',0,'candidati','[]'::jsonb);
 END IF;

 -- Spese bancarie e resto.
 IF out IS NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('chiave',(x->>'tipo')||':'||(x->>'id'),'forza','debole','motivi',jsonb_build_array('Solo l''importo coincide'),'conflitti','[]'::jsonb,
    'righe',jsonb_build_array(jsonb_build_object('tipo',x->>'tipo','id',x->>'id','titolo',x->>'titolo','controparte',x->>'controparte','residuo',(x->>'residuo')::numeric,'quota',amt)))),'[]')
  INTO deboli FROM jsonb_array_elements(cands) x WHERE x->>'forza'='debole' AND NOT (x->>'nc')::boolean AND abs((x->>'residuo')::numeric-amt)<0.005;
  SELECT count(*) INTO n_soggetto FROM jsonb_array_elements(cands) x WHERE x->>'forza' IN('forte','media');
  out:=jsonb_build_object('esito','da_gestire','regola','R-NESSUNO','versione',2,'differenza',0,'candidati',deboli,
   'natura',private.tes_natura_causale(ncaus,cred,tx_iban,tx_nome,t.description)->>'natura',
   -- 28/11/2026 (lotto B): la natura viene da private.tes_natura_causale, una regola per riga (N-…/vN).
   'regola_natura',(SELECT concat(z->>'regola','/v',z->>'versione') FROM (SELECT private.tes_natura_causale(ncaus,cred,tx_iban,tx_nome,t.description) z) zn),
   'mancanti',(SELECT coalesce(jsonb_agg(v),'[]') FROM unnest(ARRAY[
     CASE WHEN tx_nome IS NULL AND tx_iban IS NULL THEN 'Nome e IBAN della controparte (la banca non li ha comunicati)' END,
     CASE WHEN jsonb_array_length(deboli)>0 THEN 'Il soggetto o il numero del documento: coincide solo l''importo' END,
     CASE WHEN n_soggetto>0 THEN format('%s partite aperte della stessa controparte, nessuna con questo importo né una somma esatta',n_soggetto) END,
     CASE WHEN n_soggetto=0 AND jsonb_array_length(deboli)=0 AND tx_nome IS NOT NULL AND NOT intermediario THEN format('Nessuna partita aperta di «%s»: il documento non è ancora registrato?',tx_nome) END,
     CASE WHEN cod_ordini<>'{}'::jsonb THEN (SELECT format('Nella causale c''è il codice «%s» della commessa %s, ma quella commessa non ha fatture o rate aperte con questo importo',cx.valore_cod->>'codice',cx.valore_cod->>'commessa') FROM jsonb_each(cod_ordini) cx(chiave_cod,valore_cod) ORDER BY cx.chiave_cod LIMIT 1) END,
     CASE WHEN intermediario THEN 'La banca ha comunicato un intermediario, non il pagante: serve il riferimento del documento' END,
     private.tes_natura_causale(ncaus,cred,tx_iban,tx_nome,t.description)->>'mancante']) v WHERE v IS NOT NULL));
 END IF;

 -- Commesse dalle righe del primo candidato; motivi e conflitti a livello di esito.
 righe:='[]'; k:=0;
 IF jsonb_array_length(coalesce(out->'candidati','[]'))>0 THEN
  FOR c IN SELECT value FROM jsonb_array_elements(out->'candidati'->0->'righe') LOOP
   ex:=private.tes_commesse_riga(p_company,c->>'tipo',(c->>'id')::uuid,(c->>'quota')::numeric);
   IF jsonb_typeof(ex)='object' THEN k:=1; ex:='[]'; END IF;
   righe:=righe||ex;
  END LOOP;
  out:=jsonb_set(out,'{candidati}',(SELECT jsonb_agg(jsonb_set(cd,'{righe}',(SELECT jsonb_agg(r||jsonb_build_object('commesse',CASE WHEN jsonb_typeof(z)='array' THEN z ELSE '[]'::jsonb END,'ripartizione_da_completare',jsonb_typeof(z)='object'))
     FROM jsonb_array_elements(cd->'righe') r CROSS JOIN LATERAL (SELECT private.tes_commesse_riga(p_company,r->>'tipo',(r->>'id')::uuid,(r->>'quota')::numeric) z) zz))) FROM jsonb_array_elements(out->'candidati') cd));
 END IF;
 out:=out||jsonb_build_object(
  'commesse',(SELECT coalesce(jsonb_agg(jsonb_build_object('order_id',o,'quota',q) ORDER BY o),'[]') FROM (SELECT x->>'order_id' o,round(sum((x->>'quota')::numeric),2) q FROM jsonb_array_elements(righe) x GROUP BY 1) g),
  'ripartizione_da_completare',k=1,
  'motivi',coalesce(out->'candidati'->0->'motivi','[]'::jsonb),
  'conflitti',coalesce((SELECT jsonb_agg(jsonb_build_object('tipo',x->>'tipo','id',x->>'id','titolo',x->>'titolo','motivi',x->'conflitti')) FROM jsonb_array_elements(confl) x),'[]'::jsonb),
  'mancanti',coalesce(out->'mancanti','[]'::jsonb));
 RETURN out;
END $function$;

CREATE OR REPLACE FUNCTION public.contabilita_quadratura_banca(p_company uuid, p_al date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_al date := coalesce(p_al, (now() AT TIME ZONE 'Europe/Rome')::date);
  v_contabile numeric; v_banca numeric; v_conti jsonb;
BEGIN
  IF NOT (public.contabilita_puo_leggere(p_company) IS TRUE OR coalesce(auth.role(), '') = 'service_role') THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;

  SELECT coalesce(sum(r.dare - r.avere), 0) INTO v_contabile
    FROM public.contabilita_righe r
    JOIN public.contabilita_conti c ON c.id = r.conto_id
    JOIN public.contabilita_scritture s ON s.id = r.scrittura_id
   WHERE s.company_id = p_company AND c.natura = 'attivo' AND c.voce_cee = 'C.IV.1'
     AND s.esercizio >= (SELECT private.contabilita_anno_partenza(p_company, v_al))
     AND s.data_registrazione <= v_al;

  SELECT coalesce(jsonb_agg(x ORDER BY x->>'nome'), '[]'::jsonb), coalesce(sum((x->>'saldo')::numeric), 0)
    INTO v_conti, v_banca
    FROM (
      SELECT jsonb_build_object(
        'id', a.id,
        'nome', coalesce(a.display_name, a.account_name, a.iban, 'Conto'),
        'iban', a.iban,
        'manuale', a.is_manual,
        'saldo', round(CASE WHEN a.is_manual THEN a.opening_balance + coalesce(t.somma, 0)
                            ELSE coalesce(a.current_balance, a.opening_balance + coalesce(t.somma, 0)) END, 2),
        'ultimo_movimento', t.ultimo,
        'giorni_fermo', CASE WHEN t.ultimo IS NULL THEN NULL ELSE v_al - t.ultimo END,
        'movimenti', coalesce(t.n, 0),
        'da_riconciliare', coalesce(t.da_ric, 0),
        'importo_da_riconciliare', round(coalesce(t.somma_da_ric, 0), 2)
      ) AS x
        FROM public.bank_accounts a
        LEFT JOIN LATERAL (
          SELECT count(*) AS n, sum(b.amount) AS somma, max(b.booking_date) AS ultimo,
                 count(*) FILTER (WHERE b.reconciliation_status IS DISTINCT FROM 'reconciled' AND b.chiuso_senza_documento IS NULL) AS da_ric,
                 sum(b.amount) FILTER (WHERE b.reconciliation_status IS DISTINCT FROM 'reconciled' AND b.chiuso_senza_documento IS NULL) AS somma_da_ric
            FROM public.bank_transactions b WHERE b.account_id = a.id AND b.booking_date <= v_al
        ) t ON true
       WHERE a.company_id = p_company AND coalesce(a.is_active, true)
    ) q;

  RETURN jsonb_build_object(
    'al', v_al, 'contabile', round(v_contabile, 2), 'banca', round(v_banca, 2),
    'differenza', round(v_contabile - v_banca, 2), 'conti', v_conti);
END
$function$;

CREATE OR REPLACE FUNCTION public.silvio_tool_verifica_quadrature_contabili(p_company_id uuid, p_period_start date, p_period_end date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer; v_dare numeric; v_avere numeric; v_storte jsonb; v_n_storte integer; v_avvisi text[] := '{}'; v_banca jsonb;
  v_lipe integer; v_da_guardare integer; e record; v_periodo text;
BEGIN
  IF p_company_id IS NULL OR p_period_start IS NULL OR p_period_end IS NULL OR p_period_end < p_period_start OR p_period_end - p_period_start > 366 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'periodo_non_valido', 'user_message', 'Indica un periodo fino a un anno.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.companies c WHERE c.id = p_company_id AND c.contabilita_generale_attiva) THEN
    RETURN jsonb_build_object('ok', false, 'error', 'contabilita_spenta', 'user_message',
      'La contabilità generale in casa è spenta: non ci sono scritture da verificare. I libri li tiene il commercialista, oppure si accende da Contabilità generale.');
  END IF;
  v_periodo := to_char(p_period_start, 'DD/MM/YYYY') || ' – ' || to_char(p_period_end, 'DD/MM/YYYY');

  WITH s AS (
    SELECT w.id, w.numero, w.esercizio, w.data_registrazione, w.descrizione, coalesce(sum(r.dare), 0) AS dare, coalesce(sum(r.avere), 0) AS avere
      FROM public.contabilita_scritture w LEFT JOIN public.contabilita_righe r ON r.scrittura_id = w.id
     WHERE w.company_id = p_company_id AND w.data_registrazione BETWEEN p_period_start AND p_period_end
     GROUP BY w.id)
  SELECT count(*), coalesce(sum(dare), 0), coalesce(sum(avere), 0), count(*) FILTER (WHERE dare <> avere OR dare = 0),
         (SELECT jsonb_agg(jsonb_build_object('numero', x.numero, 'esercizio', x.esercizio, 'data', x.data_registrazione, 'descrizione', x.descrizione,
                   'dare', x.dare, 'avere', x.avere) ORDER BY x.data_registrazione, x.numero)
            FROM (SELECT * FROM s WHERE dare <> avere OR dare = 0 ORDER BY data_registrazione, numero LIMIT 20) x)
    INTO v_n, v_dare, v_avere, v_n_storte, v_storte FROM s;
  IF v_n_storte > 0 THEN
    v_avvisi := v_avvisi || CASE WHEN v_n_storte = 1 THEN 'Una scrittura non quadra.' ELSE format('%s scritture non quadrano.', v_n_storte) END;
  END IF;

  -- Quello che la generazione automatica ha lasciato indietro, esercizio per esercizio.
  FOR e IN SELECT z.anno, z.generato_il, coalesce(z.generato_esito, '{}'::jsonb) AS esito FROM public.contabilita_esercizi z
            WHERE z.company_id = p_company_id AND z.chiuso_il IS NULL
              AND z.anno BETWEEN extract(year FROM p_period_start)::int AND extract(year FROM p_period_end)::int ORDER BY z.anno LOOP
    IF e.esito ? 'errore' THEN v_avvisi := v_avvisi || format('%s: la generazione delle scritture è in errore (%s).', e.anno, left(e.esito ->> 'errore', 200)); END IF;
    IF jsonb_typeof(e.esito -> 'errori') = 'array' AND jsonb_array_length(e.esito -> 'errori') > 0 THEN
      v_avvisi := v_avvisi || format('%s: documenti non registrati per errore: %s. Il primo: %s', e.anno, jsonb_array_length(e.esito -> 'errori'), left(e.esito -> 'errori' ->> 0, 200));
    END IF;
    IF coalesce((e.esito ->> 'saltate_solo_testata')::int, 0) > 0 THEN
      v_avvisi := v_avvisi || format('%s: fatture col solo totale, fuori dal giornale finché non si scrivono gli importi: %s.', e.anno, e.esito ->> 'saltate_solo_testata');
    END IF;
    v_da_guardare := CASE WHEN jsonb_typeof(e.esito -> 'avvisi') = 'array' THEN jsonb_array_length(e.esito -> 'avvisi') ELSE 0 END;
    IF v_da_guardare > 0 THEN v_avvisi := v_avvisi || format('%s: registrazioni da guardare: %s. La prima: %s', e.anno, v_da_guardare, left(e.esito -> 'avvisi' ->> 0, 200)); END IF;
    IF e.generato_il IS NULL OR e.generato_il < now() - interval '2 days' THEN
      v_avvisi := v_avvisi || format('%s: le scritture non si aggiornano dal %s.', e.anno, coalesce(to_char(e.generato_il AT TIME ZONE 'Europe/Rome', 'DD/MM/YYYY'), 'primo giorno'));
    END IF;
  END LOOP;

  -- Liquidazioni IVA confermate che in contabilità non ci sono ancora.
  SELECT count(*) INTO v_lipe FROM public.fiscal_reports f
   WHERE f.company_id = p_company_id AND f.report_type = 'lipe' AND f.status IN ('reviewed_commercialista', 'submitted', 'accepted_ade')
     AND f.period_end BETWEEN p_period_start AND p_period_end AND jsonb_typeof(f.data_summary -> 'righi') = 'object'
     AND (coalesce((f.data_summary #>> '{righi,vp4}')::numeric, 0) <> 0 OR coalesce((f.data_summary #>> '{righi,vp5}')::numeric, 0) <> 0)
     AND NOT public.contabilita_documento_registrato(p_company_id, 'liquidazione_iva',
           md5('liquidazione-iva:' || p_company_id || ':' || f.period_start || ':' || f.period_end)::uuid);
  IF v_lipe > 0 THEN v_avvisi := v_avvisi || format('Liquidazioni IVA confermate e non ancora registrate in contabilità: %s.', v_lipe); END IF;

  -- La banca dei libri contro i conti collegati, alla fine del periodo.
  IF v_n > 0 THEN v_banca := public.contabilita_quadratura_banca(p_company_id, p_period_end); END IF;
  IF jsonb_array_length(coalesce(v_banca -> 'conti', '[]'::jsonb)) = 0 THEN v_banca := NULL;
  ELSIF abs((v_banca ->> 'differenza')::numeric) >= 0.01 THEN
    v_avvisi := v_avvisi || format('Al %s la banca in contabilità è %s, sui conti %s: differenza %s.', to_char(p_period_end, 'DD/MM/YYYY'),
      private.silvio_importo((v_banca ->> 'contabile')::numeric), private.silvio_importo((v_banca ->> 'banca')::numeric), private.silvio_importo((v_banca ->> 'differenza')::numeric));
  END IF;

  RETURN jsonb_build_object('ok', true, 'period_start', p_period_start, 'period_end', p_period_end, 'scritture', v_n, 'dare', v_dare, 'avere', v_avere,
    'quadra', CASE WHEN v_n > 0 THEN v_dare = v_avere AND v_n_storte = 0 END, 'scritture_non_quadrate', coalesce(v_storte, '[]'::jsonb),
    'banca', CASE WHEN v_banca IS NOT NULL THEN v_banca - 'conti' END, 'warnings', to_jsonb(v_avvisi), 'link', '/azienda/contabilita-generale?vista=scritture',
    'user_message', CASE WHEN v_n = 0 THEN format('Nel periodo %s non ci sono scritture: non c''è niente da verificare.', v_periodo)
      ELSE format('Periodo %s: %s, Dare %s e Avere %s, %s.', v_periodo, CASE WHEN v_n = 1 THEN 'una scrittura' ELSE v_n || ' scritture' END, private.silvio_importo(v_dare), private.silvio_importo(v_avere),
        CASE WHEN v_dare = v_avere AND v_n_storte = 0 THEN 'in quadratura' ELSE 'NON in quadratura' END) END
      || CASE cardinality(v_avvisi) WHEN 0 THEN '' WHEN 1 THEN ' Una cosa da guardare.' ELSE format(' Cose da guardare: %s.', cardinality(v_avvisi)) END);
END $function$;
-- Le due implementazioni private seguono l'OID locale della RPC pubblica.
-- Modifica puntuale verificata in entrambi i versi. Proprietario e ACL invariati.
do $percorsi$
declare r record; api regprocedure; bersaglio regprocedure; ddl text; impronta text;
begin
 for r in select * from (values
   ('raw','riconcilia_movimento_su_documenti','(uuid, jsonb, text)','78e2ccd7ae9b318d3646fc9e9da0c5563e79abb5f93e5cc6b4d66989607ff959','1dde593ca8daa3b45fb2735fa313cbf9836b1cecb2cb29400dfc61870cc3bf56'),
   ('raw','bank_proposte_movimento','(uuid, uuid, text)','c3edeaa5f62d9ea42aa7d2533726b974d56f330a6e59509862d0ffc361eec2e4','9a2119fec1f0bbaf441c1fd23afca77dcf53668058ed153080014d7c41a4b860'),
   ('raw','bank_conferma_lotto','(uuid, uuid, jsonb)','9acb782affc87639c069c04794fd77dadfdb564217757f31943a96da214ad00c','0136ab593f85882a96bbd899949bfeb4efc68722e874854dd9f55f0d6c91fb94'),
   ('rls','riconcilia_movimento_su_documenti','(uuid, jsonb, text)','267ff6b0d6f1e39fded0b71c651509d61654f953c3bdd15377f26cecb86e6aa5','563f168c56dbc3345b83ad5fbf505a873679ea4608199c1efc74f042cc8b1302'),
   ('rls','bank_proposte_movimento','(uuid, uuid, text)','c3edeaa5f62d9ea42aa7d2533726b974d56f330a6e59509862d0ffc361eec2e4','9a2119fec1f0bbaf441c1fd23afca77dcf53668058ed153080014d7c41a4b860'),
   ('rls','bank_conferma_lotto','(uuid, uuid, jsonb)','9acb782affc87639c069c04794fd77dadfdb564217757f31943a96da214ad00c','0136ab593f85882a96bbd899949bfeb4efc68722e874854dd9f55f0d6c91fb94')
 ) as ingressi(tipo,nome,argomenti,prima,dopo) loop
  api:=('public.'||r.nome||r.argomenti)::regprocedure;
  bersaglio:=('private.commercial_'||r.tipo||'_rpc_'||api::oid||r.argomenti)::regprocedure;
  select pg_get_functiondef(oid), encode(sha256(convert_to(regexp_replace(prosrc,'[ 	]+$','','gn'),'UTF8')),'hex')
   into strict ddl,impronta from pg_proc where oid=bersaglio;
  -- Seconda variante storica verificata, priva di cinque righe di commento.
  -- Accettare solo la coppia esatta e conservare la stessa variante al ritorno.
  if r.nome='bank_proposte_movimento' and impronta in
    ('21889b6f04b171affe6e790b96904a1886c5deb5f31528fe68851c3e6b342228',
     '75f0e099fabeab53aa1e5e5cc8cd3943f0f1eb83cbf74d0108496ee84d89877c') then
    r.prima:='21889b6f04b171affe6e790b96904a1886c5deb5f31528fe68851c3e6b342228';
    r.dopo:='75f0e099fabeab53aa1e5e5cc8cd3943f0f1eb83cbf74d0108496ee84d89877c';
  end if;
  if impronta=r.dopo then continue; end if;
  if impronta is distinct from r.prima then raise exception 'Percorso inatteso per %',api;end if;
  case r.nome
    when 'riconcilia_movimento_su_documenti' then ddl:=replace(ddl,$da$    if v_conta=0 then perform private.tes_autorizza_v3(v_company,t.id,p_righe);end if; v_conta := v_conta + 1;$da$,$a$    v_conta := v_conta + 1;$a$);
    when 'bank_proposte_movimento' then ddl:=replace(ddl,$da$ result:=private.tes_proposte_v3(p_company,p_tx,result); RETURN coalesce((SELECT jsonb_agg(value ORDER BY (value->>'forte')::boolean DESC,(value->>'punteggio')::int DESC,value->>'key') FROM jsonb_array_elements(result)),'[]');$da$,$a$ RETURN coalesce((SELECT jsonb_agg(value ORDER BY (value->>'forte')::boolean DESC,(value->>'punteggio')::int DESC,value->>'key') FROM jsonb_array_elements(result)),'[]');$a$);
    when 'bank_conferma_lotto' then ddl:=replace(ddl,$da$    IF jsonb_array_length(item->'rows') IS DISTINCT FROM 1
      OR coalesce(item#>>'{rows,0,tipo}','') NOT IN ('invoice','documento','ricevuta')
      OR private.tes_decidi_v3(p_company,t.id,(item#>>'{rows,0,id}')::uuid,(item#>>'{rows,0,importo}')::numeric) IS DISTINCT FROM 'verificato'
    THEN RAISE EXCEPTION 'Verifica singolarmente il documento. Lotto non registrato.'; END IF;

   IF nullif(item->>'proposal_key','') IS NOT NULL AND (SELECT count(*)<>1 OR min(v->>'key') IS DISTINCT FROM item->>'proposal_key' FROM jsonb_array_elements(public.bank_proposte_movimento(p_company,t.id,'')) v WHERE (v->>'forte')::boolean) THEN RAISE EXCEPTION 'La proposta non ha più riscontri univoci: verifica singolarmente. Nessuna operazione registrata.';END IF;$da$,$a$   IF nullif(item->>'proposal_key','') IS NOT NULL AND (SELECT count(*)<>1 OR min(v->>'key') IS DISTINCT FROM item->>'proposal_key' FROM jsonb_array_elements(public.bank_proposte_movimento(p_company,t.id,'')) v WHERE (v->>'forte')::boolean) THEN RAISE EXCEPTION 'La proposta non ha più riscontri univoci: verifica singolarmente. Nessuna operazione registrata.';END IF;$a$);
  end case;
  execute ddl;
  if (select encode(sha256(convert_to(regexp_replace(prosrc,'[ 	]+$','','gn'),'UTF8')),'hex')
      from pg_proc where oid=bersaglio) is distinct from r.dopo then
    raise exception 'Definizione finale inattesa per %',api;
  end if;
 end loop;
end $percorsi$;
drop function public.eic_controllo_mese(uuid, date, jsonb, integer, text);
drop function public.eic_delega_mese(uuid, date, uuid, text, uuid);
drop function public.eic_sintesi_mese(uuid, date);
drop function public.tes_bozza(uuid, uuid, text, integer, jsonb);
drop function public.tes_conferma_verificata(uuid, uuid, jsonb, text, text, text, text, numeric);
drop function public.tes_precedenti(uuid, uuid, uuid);
drop function public.tes_quadro(uuid, boolean);
drop function public.tes_registra_riscontro(uuid, uuid, text, text, date, text, boolean);
drop function public.tes_ricerca_commessa(uuid, text);
drop function private.tes_autorizza_v3(uuid, uuid, jsonb);
drop function private.tes_decidi_v3(uuid, uuid, uuid, numeric, boolean);
drop function private.tes_documento_v3(uuid, text, uuid);
drop function private.tes_esamina(uuid);
drop function private.tes_esito_v3(uuid, uuid, jsonb);
drop function private.tes_giornaliero();
drop function private.tes_guardia_quota_v3();
drop function private.tes_partita_v3(uuid, uuid, boolean);
drop function private.tes_proposte_v3(uuid, uuid, jsonb);
drop function private.tes_rivedi_v3();
drop index if exists public.tes_mov_aperti_v4;
drop index if exists public.tes_chiusi_con_documento_v1;
-- Ogni firma è vincolata al corpo censito. Nessuna ricerca per somiglianza.
set local lock_timeout='3s';
set local search_path=public,extensions;
do $verifica$
declare r record; impronta text;
begin
 for r in select * from (values
   ('private.f24_segue_prima_nota()','fe991dda43dfb5a72e166d37de66a951cb723ca76397eaf110c61caf3bb43a4a','413adea9c9c311c6b6e13c4b132fc4fd440f0c9fde38b6d2006fe242c18f5c6c'),
   ('private.tes_classifica(uuid, uuid)','b875f51fc49ac2726f3cad5827df79e33d3cc1f656fccc7fc4067ed8e2c3c208','8b88e39468e7f8822cfe2d9c15cf969271300e4d300cadcb8f097c984667e6da'),
   ('public.contabilita_quadratura_banca(uuid, date)','4c0f8c73960ad187f034a6ab6b5d513c9a364a85ddf04e461f6691dc5b30601e','bc51f02f7c5fd54ded3f33f0182564982e96c6aff42cb9829f4e588368d934cf'),
   ('public.silvio_tool_verifica_quadrature_contabili(uuid, date, date)','a68c88c50f6a5a1c57d9afd7b3e6d41cfc7cbe8da5ed509d52807ff003524291','4e0984628ee30f4091ad7d117fea5ededa6fe3d922ad1d6da287a812d3b097f7')
 ) as attese(firma,prima,dopo) loop
   select encode(sha256(convert_to(regexp_replace(p.prosrc,'[ 	]+$','','gn'),'UTF8')),'hex')
    into impronta from pg_catalog.pg_proc p where p.oid=to_regprocedure(r.firma);
   if impronta is distinct from r.prima then
     raise exception 'Definizione inattesa per %, operazione interrotta',r.firma;
   end if;
 end loop;
end $verifica$;
commit;
