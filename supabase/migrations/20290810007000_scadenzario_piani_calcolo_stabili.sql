SET LOCAL lock_timeout='3s';
-- Sul pool PostgREST il piano generico dopo più chiamate stimava male gli
-- array di commesse. I controlli documentali restano identici: cambia soltanto
-- la pianificazione, che deve conoscere azienda e commesse della richiesta.
ALTER FUNCTION private.fattura_crediti_per_commessa_scope(uuid,uuid[],uuid)
 SET plan_cache_mode='force_custom_plan';
