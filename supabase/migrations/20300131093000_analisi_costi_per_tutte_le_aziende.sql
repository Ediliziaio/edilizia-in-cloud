-- «Analisi costi» dei preventivi e dei computi attiva per tutte le aziende, comprese quelle nuove (28/12/2026, scelta di Florin).
-- Era nata spenta (20290507120200) e provata nella sola Demo con un'eccezione per azienda: nessun impedimento annotato.
-- È solo l'interruttore: chi può vedere i costi lo decidono ancora «vede i costi» E «vede i margini», nel database
-- (puo_leggere_analisi_preventivo, preventivo_costi_modificabili) e nelle pagine. Nessun preventivo viene riscritto.
-- Un'azienda si spegne da sola con la sua eccezione in company_feature_overrides, che vince su questo valore.
update public.platform_feature_flags
   set default_value = true
 where key = 'preventivi_analisi_costi'
   and default_value is distinct from true;
