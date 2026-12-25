-- Lo studio con delega OPERATIVA: ricezione degli acquisti, IVA non detraibile, rettifica di una scrittura.
--
-- La contabilità, le liquidazioni IVA e gli F24 allo studio li ha aperti 20300115091000_contabilita_studio_esterno. Restavano
-- tre comandi della stessa pagina che gli rispondevano «Operazione fiscale non autorizzata» o «Scrittura non trovata»:
--   fiscalita_dichiara_ricezione, fiscalita_imposta_detraibilita → chi può scrivere il fisco (fisco_puo_scrivere, la stessa
--     regola di F24 e liquidazioni), non solo l'amministratore. fiscalita_verifica_scrittura non cambia: la usano anche
--     svincolo delle garanzie, chiusura dei periodi e bonifici parlanti, che allo studio non si aprono;
--   contabilita_rettifica_scrittura → la scrittura può essere di un'azienda di cui si ha la delega operativa. Il permesso
--     vero lo ricontrollano comunque lo storno e la nuova registrazione.
--
-- Più private.studio_aziende_delegate: le aziende con delega attiva di chi chiama, una volta per query nelle regole:
--   company_id = ANY ((SELECT private.studio_aziende_delegate(false))::uuid[]).

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

CREATE OR REPLACE FUNCTION private.studio_aziende_delegate(p_scrittura boolean)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT coalesce(array_agg(DISTINCT aca.company_id), '{}'::uuid[])
    FROM public.accountant_company_access aca
    JOIN public.accountant_firm_members fm ON fm.firm_id = aca.firm_id
    JOIN public.accountant_firms f ON f.id = aca.firm_id AND f.status = 'active'
   WHERE fm.user_id = auth.uid() AND fm.status = 'active' AND aca.status = 'active'
     AND (NOT coalesce(p_scrittura, true) OR (aca.access_mode = 'operational' AND fm.role IS DISTINCT FROM 'viewer'))
     AND NOT public.utente_bloccato();
$f$;
REVOKE ALL ON FUNCTION private.studio_aziende_delegate(boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.studio_aziende_delegate(boolean) TO authenticated, service_role;

-- Un punto solo per funzione, sulla definizione in uso: se il testo atteso non c'è una volta sola ci si ferma.
DO $do$
DECLARE
  r record; v_def text;
  v_fisco constant text := 'if private.fisco_puo_scrivere(p_company) is not true or public.utente_bloccato() or public.utente_sola_lettura(p_company)'
    || E'\n   then perform public.fiscalita_verifica_scrittura(p_company); end if;';
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.fiscalita_dichiara_ricezione(uuid,uuid[],date)', 'perform public.fiscalita_verifica_scrittura(p_company);', v_fisco, 'private.fisco_puo_scrivere(p_company)'),
    ('public.fiscalita_imposta_detraibilita(uuid,uuid[],numeric)', 'PERFORM public.fiscalita_verifica_scrittura(p_company);', v_fisco, 'private.fisco_puo_scrivere(p_company)'),
    ('public.contabilita_rettifica_scrittura(uuid,date,text,text,text,date,jsonb)', 's.company_id is distinct from public.get_effective_company_id()',
     '(s.company_id is distinct from public.get_effective_company_id() and public.user_can_write_accountant_company(s.company_id) is not true)', 'user_can_write_accountant_company(s.company_id)')
  ) AS x(funzione, prima, dopo, segno) LOOP
    v_def := pg_get_functiondef(r.funzione::regprocedure);
    CONTINUE WHEN strpos(v_def, r.segno) > 0;
    IF (length(v_def) - length(replace(v_def, r.prima, ''))) / length(r.prima) <> 1 THEN
      RAISE EXCEPTION '% è cambiata: rileggere prima di ammettere lo studio', r.funzione;
    END IF;
    EXECUTE replace(v_def, r.prima, r.dopo);
  END LOOP;
END $do$;
