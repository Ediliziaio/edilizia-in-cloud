-- Il «Motivo storno» scelto nella bozza di una nota di credito non aveva una colonna: si perdeva al salvataggio.
-- È un appunto interno dell'azienda: non entra nell'XML, nel PDF né nelle email.
-- Nessuna riga esistente viene toccata.
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.documenti_fiscali ADD COLUMN IF NOT EXISTS motivo_storno text;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.documenti_fiscali'::regclass
                    AND conname = 'documenti_fiscali_motivo_storno_check') THEN
    ALTER TABLE public.documenti_fiscali ADD CONSTRAINT documenti_fiscali_motivo_storno_check
      CHECK (motivo_storno IS NULL OR motivo_storno IN ('reso','annullamento','errore','sconto_postvendita','altro'));
  END IF;
END $$;

COMMENT ON COLUMN public.documenti_fiscali.motivo_storno IS
  'Nota di credito: perché si storna. Appunto interno, non va nell''XML.';

-- Chi ha i permessi per azione salva solo i campi di questo elenco: senza, ogni suo salvataggio verrebbe rifiutato.
CREATE OR REPLACE FUNCTION public.authorization_billing_edit_fields()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 SELECT ARRAY['righe','cliente_snapshot','anagrafica_id','note_documento','note_interne','documento_correlato_id','motivo_storno',
 'fattura_riferimento','data_emissione','data_scadenza','metodo_pagamento_codice','iban_pagamento','bic_pagamento',
 'nome_banca','intestatario_conto','sconto_globale_percentuale','sconto_globale_valore','bollo_virtuale','bollo_importo',
 'ritenuta_acconto','ritenuta_aliquota','ritenuta_tipo','ritenuta_causale','cassa_previdenziale','cassa_tipo',
 'cassa_aliquota','cassa_imponibile','cassa_aliquota_iva','cassa_ritenuta','rivalsa_inps','rivalsa_tipo','rivalsa_aliquota',
 'altra_ritenuta','altra_ritenuta_tipo','altra_ritenuta_aliquota','altra_ritenuta_causale','scadenze_pagamento','serie',
 'causale','cig','cup','arrotondamento','data_validita','probabilita_chiusura','testo_intro','testo_conclusivo',
 'esigibilita_iva','allega_pdf_sdi','emesso_in_seguito_a','codice_commessa_convenzione','riferimenti_pa','ufficio_pa_id',
 'ordine_id','ddt_causale_trasporto','ddt_numero_colli','ddt_peso','ddt_aspetto_beni','ddt_porto','ddt_mezzo_trasporto',
 'ddt_data_ora_consegna','ddt_indirizzo_consegna','ddt_vettore','riepilogo_iva','subtotale','imponibile_totale','iva_totale',
 'totale_documento','totale_da_pagare','ritenuta_importo','cassa_importo','rivalsa_importo','altra_ritenuta_importo']::text[];
$function$;
