-- Riepilogo giornaliero al titolare sulle azioni del livello "proponi"
-- (private.agente_azioni_in_attesa, creata in
-- supabase/migrations/20290901661000_mcp_livello_proponi.sql).
--
-- Cosa si poteva fare prima: nessuna funzione poteva riassumere la coda per il morning
-- brief. public.agente_azioni_lista(p_company_id, p_ambito) esiste già ma controlla
-- auth.uid() per decidere chi è autorizzato: da service_role (come gira
-- silvio-morning-brief) auth.uid() è NULL, quindi quella funzione negherebbe sempre
-- l'accesso. Serve una funzione pensata apposta per un chiamante service_role.
--
-- Perché una funzione nuova e non un uso diverso di agente_azioni_lista: quella esistente è
-- GRANT a `authenticated` e usa auth.uid() come prova di identità — corretta per la pagina
-- "Da approvare". Qui il chiamante non ha una sessione utente: la funzione nuova si fida del
-- RUOLO con cui viene chiamata (service_role), non di un claim. Per questo il punto critico
-- è il REVOKE/GRANT, non un controllo interno: niente IF nel corpo distingue "chi chiama",
-- perché su Postgres il controllo vero è il privilegio EXECUTE, verificato PRIMA che il corpo
-- della funzione parta. Un GRANT a authenticated qui vorrebbe dire che l'admin di un'azienda
-- può passare il company_id di un'ALTRA azienda e leggerne i conteggi, perché la funzione è
-- SECURITY DEFINER e salta le policy RLS (qui non ce ne sono: la tabella è chiusa del tutto).
--
-- Cosa conta: per le righe dell'azienda create nelle ultime p_ore ore (su creato_il), il
-- conteggio per ciascun valore di `stato`, più l'elenco minimo (tool_name, stato, creato_il)
-- delle righe ancora 'in_attesa' più vecchie di 6 ore — non l'intera riga: args/esito possono
-- contenere dati dell'azienda che il morning brief non deve ripetere in un'email, bastano
-- tool_name e da quando aspetta.
--
-- Ambito: solo 'azienda'. L'ambito 'piattaforma' (p_company_id NULL) non è incluso di
-- proposito: il morning brief gira per azienda (RUOLI_AMMINISTRATORE in
-- supabase/functions/_shared/briefDelMattino.ts), non ha un destinatario superadmin da
-- svegliare su base giornaliera; se servirà un riepilogo piattaforma andrà in un punto
-- diverso (il rapporto di piattaforma), non qui.
--
-- SECURITY DEFINER, owner postgres: bypassa RLS come le altre funzioni della stessa
-- famiglia (agente_azioni_lista, agente_azione_decidi). STABLE: sola lettura, nessun lock.
--
-- Provato in transazione annullata (begin; ...; rollback;) impersonando: service_role (conta
-- righe finte inserite ad-hoc nella stessa transazione, conteggi esatti); un utente
-- authenticated admin della stessa azienda (RIFIUTATO con insufficient_privilege, non zero
-- righe); anon (RIFIUTATO). Deve continuare a funzionare, e non è toccato da questa
-- migrazione: agente_azioni_lista, agente_azione_decidi, agente_azione_coda,
-- agente_azione_reclama — nessuno di questi viene modificato.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

CREATE OR REPLACE FUNCTION public.agente_azioni_riepilogo_giornaliero(
  p_company_id uuid,
  p_ore integer DEFAULT 24
) RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_conteggi jsonb;
  v_in_attesa_vecchie jsonb;
BEGIN
  IF p_company_id IS NULL THEN
    RETURN jsonb_build_object('conteggi', '{}'::jsonb, 'in_attesa_vecchie', '[]'::jsonb);
  END IF;

  SELECT coalesce(jsonb_object_agg(stato, n), '{}'::jsonb)
    INTO v_conteggi
  FROM (
    SELECT a.stato, count(*) AS n
    FROM private.agente_azioni_in_attesa a
    WHERE a.ambito = 'azienda'
      AND a.company_id = p_company_id
      AND a.creato_il >= now() - (greatest(p_ore, 0) || ' hours')::interval
    GROUP BY a.stato
  ) c;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'tool_name', a.tool_name,
           'stato', a.stato,
           'creato_il', a.creato_il
         ) ORDER BY a.creato_il ASC), '[]'::jsonb)
    INTO v_in_attesa_vecchie
  FROM private.agente_azioni_in_attesa a
  WHERE a.ambito = 'azienda'
    AND a.company_id = p_company_id
    AND a.stato = 'in_attesa'
    AND a.creato_il < now() - interval '6 hours'
  LIMIT 50;

  RETURN jsonb_build_object(
    'conteggi', v_conteggi,
    'in_attesa_vecchie', v_in_attesa_vecchie
  );
END;
$$;

REVOKE ALL ON FUNCTION public.agente_azioni_riepilogo_giornaliero(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.agente_azioni_riepilogo_giornaliero(uuid, integer) TO service_role;
