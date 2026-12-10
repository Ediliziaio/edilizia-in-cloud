-- "Oneri sicurezza" per voce, uguale negli otto preventivatori edili: un'etichetta che una persona
-- attiva su una riga del computo per riconoscerla a colpo d'occhio, senza nuova logica di calcolo.
-- Solo schema, additivo: colonna con default costante, nessuna riga viene riscritta, ALTER istantaneo.
-- La RPC computo_salva_atomico mappa le colonne dalle chiavi delle righe: la nuova viaggia da sola.

SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '30s';

DO $$
DECLARE m text;
BEGIN
  FOREACH m IN ARRAY ARRAY['bgn','tet','clm','ele','idr','pav','pis','rst'] LOOP
    EXECUTE format('ALTER TABLE public.%I_computo_voci ADD COLUMN IF NOT EXISTS oneri_sicurezza boolean NOT NULL DEFAULT false', m);
  END LOOP;
END $$;
