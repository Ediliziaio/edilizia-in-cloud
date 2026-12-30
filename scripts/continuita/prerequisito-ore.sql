-- PostgreSQL rinvia la risoluzione dei riferimenti PL/pgSQL alla prima chiamata.
-- Interrompi il collaudo prima di sostituire i corpi se lo schema è incompleto.
DO $pre$
BEGIN
  IF to_regprocedure('private.commercial_commesse_tutte_visibili(uuid)') IS NULL THEN
    RAISE EXCEPTION 'ore_commesse richiede prima la migrazione 20300131170100';
  END IF;
END $pre$;
