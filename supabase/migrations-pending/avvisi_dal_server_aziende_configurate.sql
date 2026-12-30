-- 30/12/2026: nelle aziende con permessi commerciali configurati il server (service_role) non poteva
-- creare avvisi: create_notification chiedeva un utente collegato e rispondeva 42501. Saltava tutta la
-- scrittura che lo chiamava da un trigger (per esempio un'attività assegnata a un'altra persona) e si
-- perdevano gli avvisi mandati direttamente dalle edge function (firme, scadenze, calendario).
-- Il server sceglie il destinatario dai dati: passa dalla stessa funzione interna che usa nelle
-- aziende non configurate. Gli altri ruoli restano come prima.
SET LOCAL lock_timeout = '3s';

GRANT EXECUTE ON FUNCTION private.commercial_raw_rpc_24005(uuid, uuid, text, text, text, text, uuid, text) TO service_role;

DO $mig$
DECLARE
  def text := pg_get_functiondef('public.create_notification'::regproc);
  vecchio constant text := $v$IF coalesce(current_setting('role',true),'')<>'authenticated' OR auth.uid() IS NULL THEN RAISE$v$;
  nuovo constant text := $n$IF current_setting('role',true)='service_role' THEN RETURN private.commercial_raw_rpc_24005($1,$2,$3,$4,$5,$6,$7,$8); END IF; /* AVVISI_SERVER_V1 */ IF coalesce(current_setting('role',true),'')<>'authenticated' OR auth.uid() IS NULL THEN RAISE$n$;
BEGIN
  IF position('AVVISI_SERVER_V1' in def) > 0 THEN RETURN; END IF;
  IF position(vecchio in def) = 0 THEN
    RAISE EXCEPTION 'Testo da sostituire non trovato in create_notification';
  END IF;
  EXECUTE replace(def, vecchio, nuovo);
END $mig$;
