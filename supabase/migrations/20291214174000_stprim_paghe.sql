-- Permesso paghe_prospetti: archivio interno, solo RPC di amministratori con scrittura contabile.
CREATE TABLE IF NOT EXISTS public.paghe_prospetti (
 company_id uuid NOT NULL REFERENCES public.companies(id),
 origine_id uuid NOT NULL,
 versamento_id uuid NOT NULL REFERENCES public.f24_versamenti(id),
 autore uuid NOT NULL,
 creato timestamptz NOT NULL DEFAULT now(),
 impronta text NOT NULL CHECK (impronta ~ '^[0-9a-f]{64}$'),
 dati jsonb NOT NULL,
 base_paghe jsonb NOT NULL,
 righe jsonb NOT NULL,
 PRIMARY KEY(company_id,origine_id),
 UNIQUE(company_id,impronta)
);
ALTER TABLE public.paghe_prospetti ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.paghe_prospetti FROM PUBLIC, anon, authenticated;

-- L'aggiornamento periodico non deve ripristinare il riepilogo dei soli cedolini.
CREATE OR REPLACE FUNCTION public.paghe_righe_confermate(c uuid, o uuid, base jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE p public.paghe_prospetti;
BEGIN
 IF public.contabilita_puo_scrivere(c) IS NOT TRUE AND coalesce(auth.role(),'')<>'service_role' THEN
   RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501';
 END IF;
 SELECT * INTO p FROM public.paghe_prospetti WHERE company_id=c AND origine_id=o;
 IF NOT FOUND THEN RETURN base; END IF;
 IF base IS DISTINCT FROM p.base_paghe THEN
   RAISE EXCEPTION 'Cedolini o conti cambiati dopo la conferma STPRIM. Verificare il prospetto prima di rigenerare.';
 END IF;
 RETURN p.righe;
END $$;
REVOKE ALL ON FUNCTION public.paghe_righe_confermate(uuid,uuid,jsonb) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.paghe_righe_confermate(uuid,uuid,jsonb) TO authenticated,service_role;

DO $patch$
DECLARE f text; originale text; n int:=0;
 ancora text:='-- Il mese si registra una volta';
 innesto text:='v_righe := public.paghe_righe_confermate(p_company,e.id,v_righe); ';
BEGIN
 FOREACH f IN ARRAY ARRAY[format('private.commercial_raw_rpc_%s', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),format('private.commercial_rls_rpc_%s', to_regprocedure('public.contabilita_genera_da_documenti(uuid,integer,uuid)')::oid),
   'private.fattura_conto_generale_genera','public.contabilita_genera_da_documenti'] LOOP
   originale:=pg_get_functiondef(to_regprocedure(f||'(uuid,integer,uuid)'));
   IF originale IS NULL OR (f LIKE 'public.%' AND strpos(originale,'v_cedolini')=0) THEN CONTINUE; END IF;
   IF cardinality(string_to_array(originale,ancora))<>2 THEN RAISE EXCEPTION 'Generatore non riconosciuto %',f; END IF;
   IF strpos(originale,innesto||ancora)=0 THEN
     EXECUTE replace(originale,ancora,innesto||ancora);
   END IF;
   n:=n+1;
 END LOOP;
 IF n=0 THEN RAISE EXCEPTION 'Generatore paghe assente'; END IF;
END $patch$;

CREATE OR REPLACE FUNCTION public.paghe_conferma_stprim(p_company uuid,p_f24 uuid,p_hash text,p_dati jsonb,p_conferma boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE f public.f24_versamenti; mese date; v_origine uuid; k jsonb; h record; base jsonb; v jsonb; righe jsonb:='[]';
 vecchia public.contabilita_scritture; esistente public.paghe_prospetti; x record; valori jsonb; saldo numeric:=0;
 totali jsonb; chiave text; risposta jsonb; attuale uuid; importo numeric;
BEGIN
 IF auth.uid() IS NULL OR public.utente_bloccato() IS NOT FALSE OR public.e_amministratore_di(p_company) IS NOT TRUE
    OR public.contabilita_puo_scrivere(p_company) IS NOT TRUE THEN RAISE EXCEPTION 'Accesso negato' USING ERRCODE='42501'; END IF;
 IF p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$' OR p_dati IS NULL OR pg_column_size(p_dati)>12000 THEN RAISE EXCEPTION 'Documento non valido'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('contabilita-genera:' || p_company,0));
 SELECT * INTO STRICT f FROM public.f24_versamenti WHERE company_id=p_company AND id=p_f24 AND quadra_letto FOR UPDATE;
 mese:=(make_date(f.anno,f.mese,1)+interval '1 month - 1 day')::date;
 v_origine:=md5('cedolini:'||p_company||':'||f.anno||':'||f.mese)::uuid;
 IF public.contabilita_data_utile(p_company,mese) IS DISTINCT FROM mese THEN RAISE EXCEPTION 'Periodo chiuso'; END IF;
 IF p_dati->>'anno' IS DISTINCT FROM f.anno::text OR p_dati->>'mese' IS DISTINCT FROM f.mese::text THEN RAISE EXCEPTION 'Periodo errato'; END IF;
 PERFORM 1 FROM public.f24_versamenti_righe WHERE company_id=p_company AND versamento_id=f.id FOR UPDATE;
 SELECT jsonb_object_agg(cod,amt) INTO totali FROM (
   SELECT CASE WHEN sezione='inps' THEN causale ELSE codice END cod,sum((debito-credito)*100) amt
   FROM public.f24_versamenti_righe WHERE company_id=p_company AND versamento_id=f.id GROUP BY 1
 ) a;
 IF totali IS NULL OR totali IS DISTINCT FROM p_dati->'attesi' OR NOT (totali ? 'DM10')
    OR EXISTS (SELECT FROM public.f24_versamenti_righe WHERE company_id=p_company AND versamento_id=f.id
       AND (f24_versamenti_righe.mese IS DISTINCT FROM f.mese OR (anno IS DISTINCT FROM f.anno AND (anno IS DISTINCT FROM f.anno-1 OR codice NOT IN ('3802','3848')))))
    OR (SELECT sum(value::numeric) FROM jsonb_each_text(totali)) IS DISTINCT FROM f.saldo*100
 THEN RAISE EXCEPTION 'F24 non riconciliato'; END IF;
 v:=p_dati->'contabilita';
 valori:=v || jsonb_build_object('netto',p_dati->'netto','ratei',p_dati->'ratei','inail',p_dati->'inail',
 'cassa',coalesce(nullif(p_dati->'cassa','null'), '0'::jsonb),'azienda',coalesce(nullif(p_dati->'cassaAzienda','null'),'0'::jsonb),
 'acc',coalesce(nullif(p_dati->'accantonamento','null'),'0'::jsonb),'dip',coalesce(nullif(p_dati->'cassaDipendenti','null'),'0'::jsonb));
 FOREACH chiave IN ARRAY ARRAY['stipendi','competenze','anticipi','compensi','inps','trattenute','erogazioni','quotaInail','quotaCxx',
 'netto','ratei','inail','cassa','azienda','acc','dip'] LOOP
   IF coalesce(valori->>chiave,'') !~ '^[0-9]{1,12}$' THEN RAISE EXCEPTION 'Importo mancante %',chiave; END IF;
 END LOOP;
 SELECT * INTO h FROM jsonb_to_record(valori) AS a(stipendi numeric,competenze numeric,anticipi numeric,compensi numeric,
 inps numeric,trattenute numeric,erogazioni numeric,"quotaInail" numeric,"quotaCxx" numeric,netto numeric,ratei numeric,
 inail numeric,cassa numeric,azienda numeric,acc numeric,dip numeric);
 IF EXISTS (SELECT FROM jsonb_object_keys(totali) AS a(cod) WHERE cod NOT IN ('1001','1075','1701','1704','3802','3847','3848','DM10','CXX'))
    OR h."quotaCxx">coalesce((totali->>'CXX')::numeric,0)
    OR h.inps>(totali->>'DM10')::numeric+h.erogazioni THEN RAISE EXCEPTION 'Tributi o contributi da verificare'; END IF;
 IF h.cassa<>h.azienda+h.acc+h.dip OR h.anticipi>h.competenze OR abs(h.trattenute-h.acc)>10000 THEN RAISE EXCEPTION 'Trattenute da verificare'; END IF;
 SELECT jsonb_object_agg(ruolo,id) INTO k FROM (
   SELECT DISTINCT ON (ruolo) ruolo,id FROM (SELECT coalesce(codice_standard,codice) ruolo,id,codice_standard IS NOT NULL esplicito,codice
     FROM public.contabilita_conti WHERE company_id=p_company AND attivo AND movimentabile) a ORDER BY ruolo,esplicito DESC,codice
 ) b;
 PERFORM 1 FROM public.hr_cedolini WHERE company_id=p_company AND anno=f.anno AND hr_cedolini.mese=f.mese FOR UPDATE;
 SELECT sum(lordo) lordo,sum(ritenute_irpef) irpef,sum(contributi_dipendente) dip,sum(contributi_datore) dat,sum(netto) netto,
 count(*) n,count(lordo+ritenute_irpef+contributi_dipendente+contributi_datore+netto) completi
 INTO x FROM public.hr_cedolini WHERE company_id=p_company AND anno=f.anno AND hr_cedolini.mese=f.mese AND stato IN ('emesso','pagato');
 IF x.n=0 OR x.n<>x.completi OR x.netto*100>h.netto OR (x.netto*100<>h.netto AND h.compensi=0)
   OR x.dip*100<>h.inps+h.dip OR (x.dip+x.dat)*100-h.dip<>(totali->>'DM10')::numeric THEN RAISE EXCEPTION 'Cedolini incompleti o incompatibili'; END IF;
 base:=public.contabilita_riga(k->>'30.10','dare',x.lordo,'retribuzioni lorde')
   ||public.contabilita_riga(k->>'30.11','dare',x.dat,'contributi a carico dell''azienda')
   ||public.contabilita_riga(k->>'13.12','avere',x.irpef,'ritenute IRPEF dei dipendenti')
   ||public.contabilita_riga(k->>'13.20','avere',x.dip+x.dat,'contributi da versare')
   ||public.contabilita_riga(k->>'13.30','avere',x.netto,'netto da pagare ai dipendenti')
   ||public.contabilita_riga(k->>'13.31','avere',x.lordo-x.irpef-x.dip-x.netto,'altre trattenute');
 risposta:='[]'::jsonb;
 FOR x IN SELECT * FROM (VALUES
 ('30.10',h.stipendi,'Retribuzioni e trasferte'),('30.10',h.competenze-h.anticipi,'Altre competenze e rimborsi'),
 ('05.20',h.anticipi,'Anticipi Cassa Edile'),('30.03',h.compensi,'Compensi collaboratori'),
 ('30.11',(totali->>'DM10')::numeric-h.inps+h.erogazioni,'INPS azienda al netto degli incentivi'),
 ('30.11',coalesce((totali->>'CXX')::numeric,0)-h."quotaCxx",'Gestione separata azienda con arrotondamento'),
 ('30.11',h.azienda,'Cassa Edile azienda'),('30.11',h.inail,'INAIL del mese'),
 ('30.12',h.ratei,'Rateo TFR'),('12.01',-h.ratei,'Fondo TFR'),
 ('30.40',h.acc-h.trattenute,'Arrotondamenti netti'),('13.30',-h.netto,'Netti dipendenti e collaboratori'),
 ('13.31',-h.cassa,'Cassa Edile da versare'),('13.31',-h.inail-h."quotaInail",'INAIL da versare')
 ) l(ruolo,cifra,descr) UNION ALL
 SELECT CASE WHEN key IN ('DM10','CXX') THEN '13.20' ELSE '13.12' END,-value::numeric,'F24 '||key FROM jsonb_each_text(totali) ORDER BY 1,3 LOOP
   IF x.cifra=0 THEN CONTINUE; END IF;
   IF NOT k ? x.ruolo THEN RAISE EXCEPTION 'Conto mancante %',x.ruolo; END IF;
   importo:=x.cifra/100;
   saldo:=saldo+importo;
   righe:=righe||public.contabilita_riga(k->>x.ruolo,'dare',importo,x.descr);
   risposta:=risposta||jsonb_build_object('conto',x.ruolo,'voce',x.descr,'centesimi',x.cifra);
 END LOOP;
 IF saldo<>0 THEN RAISE EXCEPTION 'Prospetto non quadrato'; END IF;
 IF p_conferma IS NOT TRUE THEN RETURN risposta; END IF;
 SELECT * INTO esistente FROM public.paghe_prospetti WHERE company_id=p_company AND origine_id=v_origine;
 IF FOUND THEN
   IF esistente.dati IS DISTINCT FROM p_dati OR esistente.impronta<>p_hash OR esistente.versamento_id<>f.id OR esistente.righe<>righe OR esistente.base_paghe<>base THEN RAISE EXCEPTION 'Mese già registrato con dati diversi'; END IF;
 ELSE
   INSERT INTO public.paghe_prospetti(company_id,origine_id,versamento_id,autore,impronta,dati,base_paghe,righe)
     VALUES(p_company,v_origine,f.id,auth.uid(),p_hash,p_dati,base,righe);
 END IF;
 SELECT * INTO vecchia FROM public.contabilita_scritture s WHERE s.company_id=p_company AND s.origine='cedolini' AND s.origine_id=v_origine
   AND NOT EXISTS(SELECT FROM public.contabilita_scritture t WHERE t.storno_di=s.id) FOR UPDATE;
 IF vecchia.a_mano OR (vecchia.id IS NOT NULL AND vecchia.data_registrazione<>mese) THEN RAISE EXCEPTION 'Scrittura manuale o periodo diverso'; END IF;
 PERFORM public.contabilita_genera_da_documenti(p_company,f.anno,v_origine);
 SELECT s.id INTO STRICT attuale FROM public.contabilita_scritture s WHERE s.company_id=p_company AND s.origine='cedolini' AND s.origine_id=v_origine
   AND NOT EXISTS(SELECT FROM public.contabilita_scritture t WHERE t.storno_di=s.id);
 IF EXISTS (SELECT conto_id,dare,avere FROM public.contabilita_righe WHERE scrittura_id=attuale
   EXCEPT ALL SELECT (j->>'conto_id')::uuid,coalesce((j->>'dare')::numeric,0),coalesce((j->>'avere')::numeric,0) FROM jsonb_array_elements(righe) j)
   OR (SELECT count(*) FROM public.contabilita_righe WHERE scrittura_id=attuale)<>jsonb_array_length(righe)
 THEN RAISE EXCEPTION 'Scrittura non confermata'; END IF;
 RETURN jsonb_build_object('id',attuale);
END $$;
REVOKE ALL ON FUNCTION public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.paghe_conferma_stprim(uuid,uuid,text,jsonb,boolean) TO authenticated;
