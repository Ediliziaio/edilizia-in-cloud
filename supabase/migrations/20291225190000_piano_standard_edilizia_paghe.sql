-- Nessun inserimento al deploy. Mantiene firma, autorizzazioni e conti di base.
CREATE OR REPLACE FUNCTION public.contabilita_piano_standard(p_company uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE v_n integer;
BEGIN
  IF NOT public.contabilita_puo_scrivere(p_company) AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Il modello si applica solo all'inizializzazione esplicita di un piano vuoto.
  -- Un piano esistente (anche personalizzato) si integra a richiesta per singolo conto.
  IF EXISTS (SELECT 1 FROM public.contabilita_conti WHERE company_id = p_company) THEN
    RETURN 0;
  END IF;
  WITH p(codice, descrizione, natura, sezione, voce, mastro) AS (VALUES
    ('01', 'Immobilizzazioni immateriali', 'attivo', 'SPA', 'B.I', NULL),
    ('01.01', 'Software e licenze', 'attivo', 'SPA', 'B.I.3', '01'),
    ('01.02', 'Altre immobilizzazioni immateriali', 'attivo', 'SPA', 'B.I.7', '01'),
    ('02', 'Immobilizzazioni materiali', 'attivo', 'SPA', 'B.II', NULL),
    ('02.01', 'Terreni e fabbricati', 'attivo', 'SPA', 'B.II.1', '02'),
    ('02.02', 'Impianti e macchinari', 'attivo', 'SPA', 'B.II.2', '02'),
    ('02.03', 'Attrezzature di cantiere', 'attivo', 'SPA', 'B.II.3', '02'),
    ('02.04', 'Automezzi', 'attivo', 'SPA', 'B.II.4', '02'),
    ('02.05', 'Mobili e macchine d''ufficio', 'attivo', 'SPA', 'B.II.4', '02'),
    ('02.90', 'Fondo ammortamento fabbricati', 'attivo', 'SPA', 'B.II.1', '02'),
    ('02.91', 'Fondo ammortamento impianti e macchinari', 'attivo', 'SPA', 'B.II.2', '02'),
    ('02.92', 'Fondo ammortamento attrezzature', 'attivo', 'SPA', 'B.II.3', '02'),
    ('02.93', 'Fondo ammortamento altri beni', 'attivo', 'SPA', 'B.II.4', '02'),
    ('03', 'Immobilizzazioni finanziarie', 'attivo', 'SPA', 'B.III', NULL),
    ('03.01', 'Partecipazioni', 'attivo', 'SPA', 'B.III.1', '03'),
    ('04', 'Rimanenze', 'attivo', 'SPA', 'C.I', NULL),
    ('04.01', 'Materie prime e materiali', 'attivo', 'SPA', 'C.I.1', '04'),
    ('04.02', 'Lavori in corso su ordinazione', 'attivo', 'SPA', 'C.I.3', '04'),
    ('05', 'Crediti', 'attivo', 'SPA', 'C.II', NULL),
    ('05.01', 'Crediti verso clienti', 'attivo', 'SPA', 'C.II.1', '05'),
    ('05.02', 'Fatture da emettere', 'attivo', 'SPA', 'C.II.1', '05'),
    ('05.03', 'Ritenute a garanzia da incassare', 'attivo', 'SPA', 'C.II.1', '05'),
    ('05.10', 'IVA su acquisti', 'attivo', 'SPA', 'C.II.5-bis', '05'),
    ('05.11', 'Erario c/IVA a credito', 'attivo', 'SPA', 'C.II.5-bis', '05'),
    ('05.12', 'Crediti d''imposta e acconti', 'attivo', 'SPA', 'C.II.5-bis', '05'),
    ('05.13', 'Crediti d''imposta da bonus edilizi', 'attivo', 'SPA', 'C.II.5-bis', '05'),
    ('05.20', 'Crediti diversi', 'attivo', 'SPA', 'C.II.5-quater', '05'),
    ('05.21', 'Anticipi a fornitori', 'attivo', 'SPA', 'C.II.5-quater', '05'),
    ('06', 'Disponibilità liquide', 'attivo', 'SPA', 'C.IV', NULL),
    ('06.01', 'Banca c/c', 'attivo', 'SPA', 'C.IV.1', '06'),
    ('06.02', 'Cassa', 'attivo', 'SPA', 'C.IV.3', '06'),
    ('07', 'Ratei e risconti attivi', 'attivo', 'SPA', 'D', NULL),
    ('07.01', 'Ratei attivi', 'attivo', 'SPA', 'D', '07'),
    ('07.02', 'Risconti attivi', 'attivo', 'SPA', 'D', '07'),
    ('10', 'Patrimonio netto', 'passivo', 'SPP', 'A', NULL),
    ('10.01', 'Capitale sociale', 'passivo', 'SPP', 'A.I', '10'),
    ('10.02', 'Riserva legale', 'passivo', 'SPP', 'A.IV', '10'),
    ('10.03', 'Altre riserve', 'passivo', 'SPP', 'A.VI', '10'),
    ('10.04', 'Utili (perdite) portati a nuovo', 'passivo', 'SPP', 'A.VIII', '10'),
    ('10.05', 'Utile (perdita) dell''esercizio', 'passivo', 'SPP', 'A.IX', '10'),
    ('11', 'Fondi per rischi e oneri', 'passivo', 'SPP', 'B', NULL),
    ('11.01', 'Fondo rischi', 'passivo', 'SPP', 'B.4', '11'),
    ('12', 'Trattamento di fine rapporto', 'passivo', 'SPP', 'C', NULL),
    ('12.01', 'Fondo TFR', 'passivo', 'SPP', 'C', '12'),
    ('13', 'Debiti', 'passivo', 'SPP', 'D', NULL),
    ('13.01', 'Debiti verso banche', 'passivo', 'SPP', 'D.4', '13'),
    ('13.02', 'Finanziamenti', 'passivo', 'SPP', 'D.4', '13'),
    ('13.03', 'Acconti da clienti', 'passivo', 'SPP', 'D.6', '13'),
    ('13.04', 'Debiti verso fornitori', 'passivo', 'SPP', 'D.7', '13'),
    ('13.05', 'Fatture da ricevere', 'passivo', 'SPP', 'D.7', '13'),
    ('13.06', 'Ritenute a garanzia verso subappaltatori', 'passivo', 'SPP', 'D.7', '13'),
    ('13.10', 'IVA su vendite', 'passivo', 'SPP', 'D.12', '13'),
    ('13.11', 'Erario c/IVA a debito', 'passivo', 'SPP', 'D.12', '13'),
    ('13.12', 'Erario c/ritenute', 'passivo', 'SPP', 'D.12', '13'),
    ('13.13', 'Debiti per imposte', 'passivo', 'SPP', 'D.12', '13'),
    ('13.20', 'Debiti verso istituti previdenziali', 'passivo', 'SPP', 'D.13', '13'),
    ('13.21', 'Debiti verso Cassa Edile', 'passivo', 'SPP', 'D.13', '13'),
    ('13.30', 'Debiti verso dipendenti', 'passivo', 'SPP', 'D.14', '13'),
    ('13.31', 'Debiti diversi', 'passivo', 'SPP', 'D.14', '13'),
    ('13.90', 'Partite da verificare', 'passivo', 'SPP', 'D.14', '13'),
    ('14', 'Ratei e risconti passivi', 'passivo', 'SPP', 'E', NULL),
    ('14.01', 'Ratei passivi', 'passivo', 'SPP', 'E', '14'),
    ('14.02', 'Risconti passivi', 'passivo', 'SPP', 'E', '14'),
    ('20', 'Valore della produzione', 'ricavo', 'CE', 'A', NULL),
    ('20.01', 'Ricavi da lavori e prestazioni', 'ricavo', 'CE', 'A.1', '20'),
    ('20.02', 'Ricavi da vendite', 'ricavo', 'CE', 'A.1', '20'),
    ('20.03', 'Variazione lavori in corso su ordinazione', 'ricavo', 'CE', 'A.3', '20'),
    ('20.04', 'Altri ricavi e proventi', 'ricavo', 'CE', 'A.5', '20'),
    ('20.05', 'Contributi in conto esercizio', 'ricavo', 'CE', 'A.5', '20'),
    ('20.06', 'Arrotondamenti attivi', 'ricavo', 'CE', 'A.5', '20'),
    ('30', 'Costi della produzione', 'costo', 'CE', 'B', NULL),
    ('30.01', 'Acquisto materiali', 'costo', 'CE', 'B.6', '30'),
    ('30.02', 'Subappalti', 'costo', 'CE', 'B.7', '30'),
    ('30.03', 'Servizi e consulenze', 'costo', 'CE', 'B.7', '30'),
    ('30.04', 'Utenze', 'costo', 'CE', 'B.7', '30'),
    ('30.05', 'Carburanti e trasporti', 'costo', 'CE', 'B.7', '30'),
    ('30.06', 'Noli e godimento beni di terzi', 'costo', 'CE', 'B.8', '30'),
    ('30.07', 'Affitti passivi', 'costo', 'CE', 'B.8', '30'),
    ('30.08', 'Materiali di consumo', 'costo', 'CE', 'B.6', '30'),
    ('30.09', 'Attrezzature minute di consumo', 'costo', 'CE', 'B.6', '30'),
    ('30.10', 'Salari e stipendi', 'costo', 'CE', 'B.9.a', '30'),
    ('30.11', 'Oneri sociali', 'costo', 'CE', 'B.9.b', '30'),
    ('30.12', 'Accantonamento TFR', 'costo', 'CE', 'B.9.c', '30'),
    ('30.13', 'Trasporti e spedizioni', 'costo', 'CE', 'B.7', '30'),
    ('30.14', 'Contributi Cassa Edile', 'costo', 'CE', 'B.9.b', '30'),
    ('30.15', 'Compensi amministratori', 'costo', 'CE', 'B.7', '30'),
    ('30.16', 'Premi INAIL dipendenti', 'costo', 'CE', 'B.9.b', '30'),
    ('30.17', 'Assicurazioni aziendali', 'costo', 'CE', 'B.7', '30'),
    ('30.18', 'Manutenzioni ordinarie e riparazioni', 'costo', 'CE', 'B.7', '30'),
    ('30.19', 'Formazione del personale', 'costo', 'CE', 'B.7', '30'),
    ('30.20', 'Ammortamento immobilizzazioni immateriali', 'costo', 'CE', 'B.10.a', '30'),
    ('30.21', 'Ammortamento immobilizzazioni materiali', 'costo', 'CE', 'B.10.b', '30'),
    ('30.30', 'Variazione delle rimanenze di materiali', 'costo', 'CE', 'B.11', '30'),
    ('30.40', 'Oneri diversi di gestione', 'costo', 'CE', 'B.14', '30'),
    ('30.41', 'Arrotondamenti passivi', 'costo', 'CE', 'B.14', '30'),
    ('40', 'Proventi e oneri finanziari', 'costo', 'CE', 'C', NULL),
    ('40.01', 'Interessi attivi e proventi finanziari', 'ricavo', 'CE', 'C.16', '40'),
    ('40.02', 'Interessi passivi e oneri bancari', 'costo', 'CE', 'C.17', '40'),
    ('50', 'Imposte', 'costo', 'CE', '20', NULL),
    ('50.01', 'Imposte sul reddito dell''esercizio', 'costo', 'CE', '20', '50')
  ), ins AS (
    INSERT INTO public.contabilita_conti (company_id, codice, descrizione, natura, sezione_cee, voce_cee, movimentabile)
    SELECT p_company, codice, descrizione, natura, sezione, voce, mastro IS NOT NULL FROM p
    ON CONFLICT (company_id, codice) DO NOTHING
    RETURNING id
  )
  SELECT count(*) INTO v_n FROM ins;
  UPDATE public.contabilita_conti c SET mastro_id = m.id
    FROM public.contabilita_conti m
   WHERE c.company_id = p_company AND m.company_id = p_company AND c.mastro_id IS NULL
     AND c.codice LIKE '%.%' AND m.codice = split_part(c.codice, '.', 1);
  RETURN v_n;
END $$;
