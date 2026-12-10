SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- La nuova data concordata è operativa: non riscrive il documento fiscale,
-- l'XML o le date dei pagamenti già registrati.
CREATE TABLE IF NOT EXISTS public.scadenze_date_concordate (
 scadenza_id uuid PRIMARY KEY REFERENCES public.scadenze(id) ON DELETE CASCADE,
 company_id uuid NOT NULL REFERENCES public.companies(id),
 data_concordata date NOT NULL CHECK(data_concordata BETWEEN date '1900-01-01' AND date '2200-12-31'),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.scadenze_date_concordate ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS lettura ON public.scadenze_date_concordate;
CREATE POLICY lettura ON public.scadenze_date_concordate FOR SELECT TO authenticated
 USING(EXISTS(SELECT 1 FROM public.scadenze s WHERE s.id=scadenza_id AND s.company_id=scadenze_date_concordate.company_id));
DROP POLICY IF EXISTS inserimento ON public.scadenze_date_concordate;
CREATE POLICY inserimento ON public.scadenze_date_concordate FOR INSERT TO authenticated
 WITH CHECK(updated_by=auth.uid() AND public.puo_gestire_documento_fiscale(company_id,'fattura')
 AND NOT EXISTS(SELECT 1 FROM public.staff_permissions p WHERE p.company_id=scadenze_date_concordate.company_id AND p.user_id=auth.uid() AND p.sola_lettura)
 AND EXISTS(SELECT 1 FROM public.scadenze s WHERE s.id=scadenza_id AND s.company_id=scadenze_date_concordate.company_id AND s.status IN('da_pagare','parziale') AND (s.invoice_id IS NOT NULL OR s.notes ~ '\[DOC:[0-9a-f-]{36}\]')));
DROP POLICY IF EXISTS modifica ON public.scadenze_date_concordate;
CREATE POLICY modifica ON public.scadenze_date_concordate FOR UPDATE TO authenticated
 USING(public.puo_gestire_documento_fiscale(company_id,'fattura') AND EXISTS(SELECT 1 FROM public.scadenze s WHERE s.id=scadenza_id AND s.company_id=scadenze_date_concordate.company_id))
 WITH CHECK(updated_by=auth.uid() AND public.puo_gestire_documento_fiscale(company_id,'fattura')
 AND NOT EXISTS(SELECT 1 FROM public.staff_permissions p WHERE p.company_id=scadenze_date_concordate.company_id AND p.user_id=auth.uid() AND p.sola_lettura)
 AND EXISTS(SELECT 1 FROM public.scadenze s WHERE s.id=scadenza_id AND s.company_id=scadenze_date_concordate.company_id AND s.status IN('da_pagare','parziale') AND (s.invoice_id IS NOT NULL OR s.notes ~ '\[DOC:[0-9a-f-]{36}\]')));
GRANT SELECT,INSERT,UPDATE ON public.scadenze_date_concordate TO authenticated;
GRANT SELECT ON public.scadenze_date_concordate TO service_role;
REVOKE ALL ON public.scadenze_date_concordate FROM anon;

CREATE OR REPLACE FUNCTION public.scadenza_documento_data_concordata(p_id uuid,p_data date,p_precedente date)
RETURNS void LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE s public.scadenze; precedente date;
BEGIN
 IF p_data IS NULL OR p_data<date '1900-01-01' OR p_data>date '2200-12-31' THEN RAISE EXCEPTION 'Data non valida' USING ERRCODE='22023';END IF;
 PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('scadenza-data:'||p_id::text,0));
 SELECT * INTO s FROM public.scadenze WHERE id=p_id;
 IF s.id IS NULL OR NOT public.puo_gestire_documento_fiscale(s.company_id,'fattura') THEN RAISE EXCEPTION 'Scadenza non disponibile' USING ERRCODE='42501';END IF;
 SELECT coalesce(d.data_concordata,nullif(s.due_date,date '9999-12-31')) INTO precedente
 FROM (SELECT 1) x LEFT JOIN public.scadenze_date_concordate d ON d.scadenza_id=s.id AND d.company_id=s.company_id;
 IF precedente IS DISTINCT FROM p_precedente THEN RAISE EXCEPTION 'La data è cambiata. Riapri la fattura prima di salvare.' USING ERRCODE='PT409';END IF;
 INSERT INTO public.scadenze_date_concordate(scadenza_id,company_id,data_concordata,updated_by)
 VALUES(s.id,s.company_id,p_data,auth.uid()) ON CONFLICT(scadenza_id) DO UPDATE
 SET data_concordata=excluded.data_concordata,updated_by=auth.uid(),updated_at=clock_timestamp();
END$$;
REVOKE ALL ON FUNCTION public.scadenza_documento_data_concordata(uuid,date,date) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.scadenza_documento_data_concordata(uuid,date,date) TO authenticated;

DO $do$
DECLARE definizione text;
 sorgente text := $s$'due_date', nullif(s.due_date, date '9999-12-31')$s$;
 destinazione text := $s$'due_date', coalesce((select dc.data_concordata from public.scadenze_date_concordate dc where dc.scadenza_id=s.id and dc.company_id=s.company_id),nullif(s.due_date, date '9999-12-31'))$s$;
BEGIN
 definizione:=pg_get_functiondef('public.scadenzario_fonti(uuid)'::regprocedure);
 IF position(sorgente IN definizione)>0 THEN EXECUTE replace(definizione,sorgente,destinazione);
 ELSIF position(destinazione IN definizione)=0 THEN RAISE EXCEPTION 'Proiezione scadenze inattesa';END IF;
END $do$;
NOTIFY pgrst,'reload schema';
