-- Difetto 109: un solo calendario di prenotazione (o una regola commerciale) spegneva la strada veloce di
-- ore_commesse per tutta l'azienda, e la lettura superava gli 8 secondi (Demo 2, 193 commesse).
--
-- Chi vede tutte le commesse dell'azienda in cui lavora, e non ne ha NESSUNA vietata dalle aree riservate
-- (private.commercial_commesse_tutte_visibili, lo stesso controllo delle letture d'ufficio di 20300131170100),
-- prende la strada veloce. Chiunque altro passa da dove passava prima: non cambia chi vede cosa.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

-- PostgreSQL rinvia la risoluzione dei riferimenti PL/pgSQL alla prima chiamata.
-- Interrompi la migrazione prima di sostituire i corpi se lo schema è incompleto.
DO $pre$
BEGIN
  IF to_regprocedure('private.commercial_commesse_tutte_visibili(uuid)') IS NULL THEN
    RAISE EXCEPTION 'ore_commesse richiede prima la migrazione 20300131170100';
  END IF;
END $pre$;

CREATE OR REPLACE FUNCTION private.ore_commesse_strada_unita(p_company uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
begin
  if private.azienda_commesse_senza_eccezioni(p_company) then return true; end if;
  return coalesce(p_company = private.azienda_commesse_tutte_visibili(), false)
     and public.utente_e_cliente_esterno() is false
     and private.commercial_member(auth.uid(), p_company)
     and private.commercial_commesse_tutte_visibili(p_company);
end $f$;
REVOKE ALL ON FUNCTION private.ore_commesse_strada_unita(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.ore_commesse_strada_unita(uuid) TO authenticated, service_role;

-- Il controllo è scritto due volte: in ore_commesse e nella funzione che somma (che altrimenti risponde vuoto).
DO $m$
DECLARE voce record; def text; nuova text;
BEGIN
  FOR voce IN SELECT * FROM (VALUES
    ('public.ore_commesse(uuid,uuid[])', 'private.azienda_commesse_senza_eccezioni(p_company_id)', 'private.ore_commesse_strada_unita(p_company_id)'),
    ('private.ore_commesse_unite(uuid,uuid[])', 'private.azienda_commesse_senza_eccezioni(p_company)', 'private.ore_commesse_strada_unita(p_company)')
  ) AS v(funzione, vecchio, nuovo)
  LOOP
    def := pg_get_functiondef(voce.funzione::regprocedure);
    CONTINUE WHEN position(voce.nuovo IN def) > 0;
    nuova := replace(def, voce.vecchio, voce.nuovo);
    IF nuova = def THEN RAISE EXCEPTION '%: punto da correggere non trovato', voce.funzione; END IF;
    EXECUTE nuova;
  END LOOP;
END $m$;
