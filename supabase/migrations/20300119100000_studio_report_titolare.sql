-- Report del periodo per il titolare dell'impresa.
-- Dopo 20300119090000_area_studio_commercialista, 20300119094000 e 20300119095000.
--
-- Lo studio prepara, per un cliente e un mese o trimestre, una pagina con i numeri del periodo, le tre
-- criticità che sceglie (con motivo, azione, chi la fa e per quando) e un commento. La salva in bozza e,
-- quando l'ha stampata o mandata, la segna consegnata. I numeri NON si salvano: la pagina li rilegge ogni
-- volta dalle stesse funzioni dello studio, così il report non diventa una copia che invecchia.
-- La consegna digitale all'impresa (una pagina nel gestionale del cliente) non c'è: vedi il documento di audit.
--
-- Prova (transazione annullata, impersonando un collaboratore dello studio):
--   begin;
--   set local request.jwt.claims = '{"sub":"<collaboratore>","role":"authenticated"}';
--   set local role authenticated;
--   select public.studio_report_salva('<studio>', '<azienda>', '2026-11-01', '2026-11-30', 'Commento',
--     '[{"chiave":"scaduti","titolo":"Crediti scaduti","motivo":"12.000 € oltre 90 giorni","azione":"Sollecitare","responsabile":"impresa","scadenza":"2026-12-31"}]'::jsonb, 0); -- 1
--   select public.studio_report_salva(... stessa chiamata ..., 0);   -- PT409: la revisione è già 1
--   select * from public.studio_report_cliente('<studio>', '<azienda>', '2026-11-01', '2026-11-30');
--   select * from public.studio_cliente_scaduti_fasce('<studio>', '<azienda>');
--   rollback;
--   Con un lettore: studio_report_salva → 42501. Con un'azienda senza delega attiva → errore di studio_verifica_azienda.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE TABLE IF NOT EXISTS public.studio_report (
  firm_id uuid NOT NULL REFERENCES public.accountant_firms(id) ON DELETE CASCADE,
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  dal date NOT NULL,
  al date NOT NULL,
  stato text NOT NULL DEFAULT 'bozza' CHECK (stato IN ('bozza', 'consegnato')),
  commento text CHECK (commento IS NULL OR length(commento) <= 4000),
  criticita jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(criticita) = 'array' AND jsonb_array_length(criticita) <= 3),
  revisione integer NOT NULL DEFAULT 1,
  aggiornato_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  aggiornato_il timestamptz NOT NULL DEFAULT now(),
  consegnato_da uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  consegnato_il timestamptz,
  PRIMARY KEY (firm_id, company_id, dal, al)
);
CREATE INDEX IF NOT EXISTS studio_report_company ON public.studio_report(company_id);
ALTER TABLE public.studio_report ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_report FROM PUBLIC, anon, authenticated;

-- Il report salvato di un cliente e periodo (zero o una riga).
CREATE OR REPLACE FUNCTION public.studio_report_cliente(p_studio uuid, p_azienda uuid, p_dal date, p_al date)
RETURNS TABLE (stato text, commento text, criticita jsonb, revisione integer, aggiornato_da text, aggiornato_il timestamptz,
               consegnato_da text, consegnato_il timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  RETURN QUERY
  SELECT r.stato, r.commento, r.criticita, r.revisione, private.studio_nome(r.aggiornato_da), r.aggiornato_il,
         private.studio_nome(r.consegnato_da), r.consegnato_il
    FROM public.studio_report r
   WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al;
END;
$function$;

-- Salva la bozza. p_revisione: quella letta (0 se non c'era): se un collega ha salvato nel frattempo, PT409.
-- Salvare un report già consegnato lo riporta in bozza: quello consegnato non è più quello che si vede.
CREATE OR REPLACE FUNCTION public.studio_report_salva(
  p_studio uuid, p_azienda uuid, p_dal date, p_al date, p_commento text, p_criticita jsonb, p_revisione integer
)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE
  v_commento text := nullif(btrim(coalesce(p_commento, '')), '');
  v_c jsonb;
  v_resp text;
  v_ora integer;
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  PERFORM private.studio_verifica_periodo(p_dal, p_al);
  IF p_revisione IS NULL OR length(coalesce(v_commento, '')) > 4000 OR p_criticita IS NULL
     OR jsonb_typeof(p_criticita) <> 'array' OR jsonb_array_length(p_criticita) > 3 THEN
    RAISE EXCEPTION 'Dati del report non validi: al massimo tre criticità.' USING ERRCODE = '22023';
  END IF;
  FOR v_c IN SELECT * FROM jsonb_array_elements(p_criticita) LOOP
    v_resp := v_c ->> 'responsabile';
    IF jsonb_typeof(v_c) <> 'object'
       OR length(btrim(coalesce(v_c ->> 'titolo', ''))) NOT BETWEEN 3 AND 200
       OR length(btrim(coalesce(v_c ->> 'motivo', ''))) NOT BETWEEN 5 AND 1000
       OR length(coalesce(v_c ->> 'azione', '')) > 1000
       OR length(coalesce(v_c ->> 'chiave', '')) > 60
       OR (v_c ->> 'scadenza' IS NOT NULL AND (v_c ->> 'scadenza') !~ '^\d{4}-\d{2}-\d{2}$') THEN
      RAISE EXCEPTION 'Ogni criticità ha un titolo e un motivo scritti.' USING ERRCODE = '22023';
    END IF;
    IF v_resp IS NOT NULL AND v_resp NOT IN ('impresa', 'studio') THEN
      IF v_resp !~ '^[0-9a-f-]{36}$' THEN
        RAISE EXCEPTION 'Responsabile non valido' USING ERRCODE = '22023';
      END IF;
      PERFORM private.studio_verifica_collega(p_studio, v_resp::uuid);
    END IF;
  END LOOP;

  PERFORM pg_advisory_xact_lock(hashtextextended('studio-report:' || p_studio || p_azienda || p_dal || p_al, 0));
  SELECT r.revisione INTO v_ora FROM public.studio_report r
   WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al;
  IF coalesce(v_ora, 0) <> p_revisione THEN
    RAISE EXCEPTION 'Un collega ha appena salvato questo report: ricarica e riprova.' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.studio_report AS r (firm_id, company_id, dal, al, commento, criticita, aggiornato_da)
  VALUES (p_studio, p_azienda, p_dal, p_al, v_commento, p_criticita, auth.uid())
  ON CONFLICT (firm_id, company_id, dal, al) DO UPDATE
    SET commento = excluded.commento, criticita = excluded.criticita, stato = 'bozza',
        consegnato_da = NULL, consegnato_il = NULL,
        revisione = r.revisione + 1, aggiornato_da = excluded.aggiornato_da, aggiornato_il = now()
  RETURNING r.revisione INTO v_ora;
  RETURN v_ora;
END;
$function$;

-- Segna il report consegnato al titolare (stampato o mandato fuori dall'app), alla revisione vista.
CREATE OR REPLACE FUNCTION public.studio_report_consegnato(p_studio uuid, p_azienda uuid, p_dal date, p_al date, p_revisione integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
BEGIN
  PERFORM private.studio_puo_scrivere(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  UPDATE public.studio_report r
     SET stato = 'consegnato', consegnato_da = auth.uid(), consegnato_il = now()
   WHERE r.firm_id = p_studio AND r.company_id = p_azienda AND r.dal = p_dal AND r.al = p_al AND r.revisione = p_revisione;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Salva il report prima di segnarlo consegnato, o ricarica: un collega l''ha cambiato.' USING ERRCODE = 'PT409';
  END IF;
END;
$function$;

-- Crediti e debiti scaduti per fascia di ritardo, sul residuo aperto (non sul valore originario).
-- Alla data di OGGI: le scadenze tengono il pagato attuale, non quello di un giorno passato.
CREATE OR REPLACE FUNCTION public.studio_cliente_scaduti_fasce(p_studio uuid, p_azienda uuid)
RETURNS TABLE (verso text, fascia text, quante bigint, residuo numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO ''
AS $function$
DECLARE v_oggi date := (now() AT TIME ZONE 'Europe/Rome')::date;
BEGIN
  PERFORM private.studio_ruolo(p_studio);
  PERFORM private.studio_verifica_azienda(p_studio, p_azienda);
  RETURN QUERY
  SELECT s.direction,
         CASE WHEN v_oggi - s.due_date <= 30 THEN '1_30' WHEN v_oggi - s.due_date <= 60 THEN '31_60'
              WHEN v_oggi - s.due_date <= 90 THEN '61_90' ELSE 'oltre_90' END,
         count(*), round(sum(r.res), 2)
    FROM public.scadenze s
    CROSS JOIN LATERAL (SELECT greatest(coalesce(s.amount, 0) - coalesce(s.paid_amount, 0), 0) AS res) r
   WHERE s.company_id = p_azienda AND s.status IN ('da_pagare', 'parziale') AND s.due_date < v_oggi
     AND s.direction IN ('entrata', 'uscita') AND NOT coalesce(s.is_previsionale, false) AND r.res > 0
   GROUP BY 1, 2;
END;
$function$;

REVOKE ALL ON FUNCTION
  public.studio_report_cliente(uuid, uuid, date, date),
  public.studio_report_salva(uuid, uuid, date, date, text, jsonb, integer),
  public.studio_report_consegnato(uuid, uuid, date, date, integer),
  public.studio_cliente_scaduti_fasce(uuid, uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.studio_report_cliente(uuid, uuid, date, date),
  public.studio_report_salva(uuid, uuid, date, date, text, jsonb, integer),
  public.studio_report_consegnato(uuid, uuid, date, date, integer),
  public.studio_cliente_scaduti_fasce(uuid, uuid)
TO authenticated;
