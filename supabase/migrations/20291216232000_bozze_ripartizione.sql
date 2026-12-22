BEGIN;
CREATE OR REPLACE FUNCTION public.bozze_ripartizione(p_azienda uuid,p_commessa uuid,p_piano jsonb)
RETURNS uuid[] LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE
  versione int; archivio jsonb; scelta jsonb; offerta jsonb; quota jsonb; r jsonb; elenco jsonb;
  ditta uuid; scheda uuid; voce uuid; aff uuid; contratto uuid;
  creati uuid[]:='{}'; ditte uuid[]:='{}'; numero int; codice text;
  prezzo numeric; q numeric; totale numeric; modo text;
BEGIN
  IF jsonb_typeof(p_piano) IS DISTINCT FROM 'array' OR jsonb_array_length(p_piano) NOT BETWEEN 2 AND 50 THEN
    RAISE EXCEPTION 'Scegli da 2 a 50 offerte.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_commessa::text,0));
  archivio:=public.registro_subappalto(p_azienda,p_commessa,NULL);
  versione:=(archivio->>'versione')::int;
  SELECT order_code INTO STRICT codice FROM public.orders WHERE id=p_commessa AND company_id=p_azienda;
  SELECT coalesce(max(substring(numero_contratto from '/S([0-9]+)$')::int),0) INTO numero
    FROM public.contratti_subappalto WHERE order_id=p_commessa;
  FOR scelta IN SELECT * FROM jsonb_array_elements(p_piano) LOOP
    SELECT x INTO offerta FROM jsonb_array_elements(archivio->'richieste') x WHERE x->>'id'=scelta->>'id';
    IF offerta IS NULL OR offerta#>>'{offerta,contrattoId}' IS NOT NULL OR offerta->>'contrattoId' IS NOT NULL
       OR nullif(offerta->>'attivita','') IS NOT NULL OR offerta->'righe' IS DISTINCT FROM scelta->'origine'
       OR offerta#>'{offerta,prezzi}' IS DISTINCT FROM scelta->'prezzi' OR offerta->>'dittaId' IS DISTINCT FROM scelta->>'dittaId'
       OR jsonb_typeof(scelta->'quote') IS DISTINCT FROM 'array' OR jsonb_array_length(scelta->'quote')=0 THEN
      RAISE EXCEPTION 'Offerta modificata o già utilizzata. Aggiorna il confronto.';
    END IF;
    ditta:=(offerta->>'dittaId')::uuid;
    IF ditta=ANY(ditte) THEN RAISE EXCEPTION 'Scegli una sola offerta per ditta.'; END IF;
    ditte:=array_append(ditte,ditta);
    SELECT id INTO scheda FROM public.subappaltatori_sicurezza WHERE company_id=p_azienda AND campo_subappaltatore_id=ditta
      AND (order_id=p_commessa OR order_id IS NULL) ORDER BY order_id NULLS LAST,id LIMIT 1;
    IF scheda IS NULL THEN
      INSERT INTO public.subappaltatori_sicurezza(company_id,campo_subappaltatore_id,ragione_sociale,piva,indirizzo,email,telefono,responsabile)
      SELECT company_id,id,ragione_sociale,piva,indirizzo,email,telefono,responsabile FROM public.subappaltatori
        WHERE id=ditta AND company_id=p_azienda AND is_active IS NOT FALSE RETURNING id INTO STRICT scheda;
    END IF;
    elenco:='[]'; totale:=0;
    FOR quota IN SELECT * FROM jsonb_array_elements(scelta->'quote') LOOP
      SELECT x INTO STRICT r FROM jsonb_array_elements(offerta->'righe') x WHERE x->>'id'=quota->>'id';
      voce:=(r->>'id')::uuid; q:=(quota->>'quantita')::numeric;
      prezzo:=(offerta->'offerta'->'prezzi'->>(r->>'id'))::numeric;
      modo:=coalesce(r->>'comprende','posa');
      IF r->>'ambito' IS DISTINCT FROM 'v:'||voce::text OR NOT coalesce(q>0 AND q=round(q,3) AND q<=(r->>'quantita')::numeric AND prezzo>0,false)
        OR (archivio->'interne') ? (r->>'ambito')
        OR NOT EXISTS(SELECT FROM public.order_work_phase_voci v WHERE v.id=voce AND v.order_id=p_commessa AND v.unita=r->>'unita' AND v.phase_id=(r->>'faseId')::uuid)
        OR EXISTS(SELECT FROM public.subappalto_affidamenti WHERE voce_id=voce AND subappaltatore_id=ditta AND stato='bozza') THEN
        RAISE EXCEPTION 'Controlla quantità, unità e affidamenti già presenti per %.',r->>'descrizione';
      END IF;
      PERFORM public.affida_voci(p_commessa,ditta,jsonb_build_array(jsonb_build_object('voce_id',voce,'quantita',q)),modo);
      SELECT id INTO STRICT aff FROM public.subappalto_affidamenti WHERE voce_id=voce AND subappaltatore_id=ditta AND stato='bozza';
      totale:=totale+round(q*prezzo,2);
      elenco:=elenco||jsonb_build_array(jsonb_build_object('voce_id',voce,'affidamento_id',aff,'fase_id',r->>'faseId',
        'fase',r->>'fase','sottofase_id',r->>'sottofaseId','sottofase',r->>'sottofase','descrizione',r->>'descrizione',
        'unita',r->>'unita','quantita',q,'prezzo',prezzo,'importo',round(q*prezzo,2),'comprende',modo));
    END LOOP;
    numero:=numero+1;
    INSERT INTO public.contratti_subappalto(company_id,order_id,subappaltatore_id,numero_contratto,descrizione_lavori,
      importo_contrattuale,elenco_lavori,data_inizio,data_fine_prevista,stato,ritenuta_garanzia_pct,durata_garanzia_mesi,oneri_sicurezza,data_stipula)
    VALUES(p_azienda,p_commessa,scheda,codice||'/S'||lpad(numero::text,greatest(2,length(numero::text)),'0'),
      (SELECT string_agg(DISTINCT x->>'fase',', ') FROM jsonb_array_elements(elenco) x),totale,elenco,
      nullif(offerta#>>'{periodo,dal}','')::date,nullif(offerta#>>'{periodo,al}','')::date,'bozza',5,12,0,current_date)
    RETURNING id INTO contratto;
    archivio:=public.registro_subappalto(p_azienda,p_commessa,jsonb_build_object('tipo','contratto','id',offerta->>'id','contrattoId',contratto,'daOfferta',true));
    versione:=versione+1;
    IF (archivio->>'versione')::int IS DISTINCT FROM versione THEN
      RAISE EXCEPTION 'Registro aggiornato da un altro operatore. Verifica le offerte.' USING ERRCODE='PT409';
    END IF;
    creati:=array_append(creati,contratto);
  END LOOP;
  RETURN creati;
END $$;
REVOKE ALL ON FUNCTION public.bozze_ripartizione(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.bozze_ripartizione(uuid,uuid,jsonb) TO authenticated;
COMMIT;
