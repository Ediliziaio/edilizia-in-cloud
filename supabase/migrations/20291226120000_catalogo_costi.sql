-- Dati statici condivisi tra inizializzazione e integrazione facoltativa.
-- Nessuna scrittura sui piani esistenti durante il deploy.
create or replace function public.contabilita_catalogo_standard()
returns table(codice text, descrizione text, natura text, sezione text, voce text, mastro text)
language sql immutable set search_path = '' as $$
  values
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
    ('50.01', 'Imposte sul reddito dell''esercizio', 'costo', 'CE', '20', '50'),
    ('30.22', 'Svalutazioni delle immobilizzazioni', 'costo', 'CE', 'B.10.c', '30'),
    ('30.23', 'Svalutazione crediti commerciali', 'costo', 'CE', 'B.10.d', '30'),
    ('30.24', 'Straordinari', 'costo', 'CE', 'B.9.a', '30'),
    ('30.25', 'Premi di produzione', 'costo', 'CE', 'B.9.a', '30'),
    ('30.26', 'Mensilità aggiuntive', 'costo', 'CE', 'B.9.a', '30'),
    ('30.27', 'Ferie e permessi maturati', 'costo', 'CE', 'B.9.a', '30'),
    ('30.28', 'Trattamenti di quiescenza e simili', 'costo', 'CE', 'B.9.d', '30'),
    ('30.29', 'Altri costi del personale', 'costo', 'CE', 'B.9.e', '30'),
    ('30.31', 'Accantonamenti per rischi', 'costo', 'CE', 'B.12', '30'),
    ('30.32', 'Altri accantonamenti', 'costo', 'CE', 'B.13', '30'),
    ('30.33', 'Compensi collaboratori', 'costo', 'CE', 'B.7', '30'),
    ('30.34', 'Contributi sui compensi amministratori', 'costo', 'CE', 'B.7', '30'),
    ('30.35', 'Contributi sui compensi collaboratori', 'costo', 'CE', 'B.7', '30'),
    ('30.36', 'Elaborazione paghe', 'costo', 'CE', 'B.7', '30'),
    ('30.37', 'Medicina del lavoro', 'costo', 'CE', 'B.7', '30'),
    ('30.38', 'Buoni pasto e mensa', 'costo', 'CE', 'B.7', '30'),
    ('30.39', 'Servizi di ricerca e selezione del personale', 'costo', 'CE', 'B.7', '30'),
    ('30.42', 'Imposta di bollo', 'costo', 'CE', 'B.14', '30'),
    ('30.43', 'Imposta di registro', 'costo', 'CE', 'B.14', '30'),
    ('30.44', 'Tassa rifiuti', 'costo', 'CE', 'B.14', '30'),
    ('30.45', 'Tasse di proprietà automezzi', 'costo', 'CE', 'B.14', '30'),
    ('30.46', 'Diritti camerali', 'costo', 'CE', 'B.14', '30'),
    ('30.47', 'Quote associative', 'costo', 'CE', 'B.14', '30'),
    ('30.48', 'Sanzioni e multe', 'costo', 'CE', 'B.14', '30'),
    ('30.49', 'Perdite su crediti non coperte da fondi', 'costo', 'CE', 'B.14', '30'),
    ('30.50', 'Carburanti e lubrificanti', 'costo', 'CE', 'B.6', '30'),
    ('30.51', 'Dispositivi di protezione individuale di consumo', 'costo', 'CE', 'B.6', '30'),
    ('30.52', 'Abbigliamento da lavoro', 'costo', 'CE', 'B.6', '30'),
    ('30.53', 'Cancelleria e stampati', 'costo', 'CE', 'B.6', '30'),
    ('30.54', 'Inerti e aggregati', 'costo', 'CE', 'B.6', '30'),
    ('30.55', 'Calcestruzzo e malte', 'costo', 'CE', 'B.6', '30'),
    ('30.56', 'Ferro e acciaio da costruzione', 'costo', 'CE', 'B.6', '30'),
    ('30.57', 'Laterizi e prefabbricati', 'costo', 'CE', 'B.6', '30'),
    ('30.58', 'Isolanti e impermeabilizzanti', 'costo', 'CE', 'B.6', '30'),
    ('30.59', 'Materiali elettrici', 'costo', 'CE', 'B.6', '30'),
    ('30.60', 'Materiali idraulici', 'costo', 'CE', 'B.6', '30'),
    ('30.61', 'Pitture e finiture', 'costo', 'CE', 'B.6', '30'),
    ('30.62', 'Ricambi e materiali di manutenzione', 'costo', 'CE', 'B.6', '30'),
    ('30.63', 'Imballaggi', 'costo', 'CE', 'B.6', '30'),
    ('30.64', 'Noleggio mezzi senza operatore', 'costo', 'CE', 'B.8', '30'),
    ('30.65', 'Noleggio attrezzature', 'costo', 'CE', 'B.8', '30'),
    ('30.66', 'Noleggio ponteggi', 'costo', 'CE', 'B.8', '30'),
    ('30.67', 'Leasing automezzi', 'costo', 'CE', 'B.8', '30'),
    ('30.68', 'Leasing macchinari', 'costo', 'CE', 'B.8', '30'),
    ('30.69', 'Locazione depositi e magazzini', 'costo', 'CE', 'B.8', '30'),
    ('30.70', 'Commissioni per servizi bancari', 'costo', 'CE', 'B.7', '30'),
    ('30.71', 'Commissioni POS e carte', 'costo', 'CE', 'B.7', '30'),
    ('30.72', 'Telefonia e internet', 'costo', 'CE', 'B.7', '30'),
    ('30.73', 'Energia elettrica', 'costo', 'CE', 'B.7', '30'),
    ('30.74', 'Gas e riscaldamento', 'costo', 'CE', 'B.7', '30'),
    ('30.75', 'Acqua', 'costo', 'CE', 'B.7', '30'),
    ('30.76', 'Servizi informatici e cloud', 'costo', 'CE', 'B.7', '30'),
    ('30.77', 'Pubblicità e marketing', 'costo', 'CE', 'B.7', '30'),
    ('30.78', 'Provvigioni commerciali', 'costo', 'CE', 'B.7', '30'),
    ('30.79', 'Consulenza contabile e fiscale', 'costo', 'CE', 'B.7', '30'),
    ('30.80', 'Consulenza legale', 'costo', 'CE', 'B.7', '30'),
    ('30.81', 'Progettazione e direzione lavori', 'costo', 'CE', 'B.7', '30'),
    ('30.82', 'Sicurezza di cantiere e coordinamento', 'costo', 'CE', 'B.7', '30'),
    ('30.83', 'Collaudi e prove di laboratorio', 'costo', 'CE', 'B.7', '30'),
    ('30.84', 'Smaltimento e recupero rifiuti', 'costo', 'CE', 'B.7', '30'),
    ('30.85', 'Pulizia locali e cantieri', 'costo', 'CE', 'B.7', '30'),
    ('30.86', 'Vigilanza e custodia', 'costo', 'CE', 'B.7', '30'),
    ('30.87', 'Montaggio e smontaggio ponteggi', 'costo', 'CE', 'B.7', '30'),
    ('30.88', 'Noleggio mezzi con operatore', 'costo', 'CE', 'B.7', '30'),
    ('30.89', 'Manutenzione ordinaria automezzi', 'costo', 'CE', 'B.7', '30'),
    ('30.90', 'Manutenzione ordinaria macchinari', 'costo', 'CE', 'B.7', '30'),
    ('30.91', 'Assicurazioni automezzi', 'costo', 'CE', 'B.7', '30'),
    ('30.92', 'Assicurazioni di cantiere', 'costo', 'CE', 'B.7', '30'),
    ('30.93', 'Pedaggi e parcheggi', 'costo', 'CE', 'B.7', '30'),
    ('30.94', 'Viaggi e pernottamenti', 'costo', 'CE', 'B.7', '30'),
    ('30.95', 'Servizi postali e corrieri', 'costo', 'CE', 'B.7', '30'),
    ('30.96', 'Servizi di certificazione', 'costo', 'CE', 'B.7', '30'),
    ('30.97', 'Servizi di facchinaggio', 'costo', 'CE', 'B.7', '30'),
    ('30.98', 'Allestimento di cantiere da terzi', 'costo', 'CE', 'B.7', '30'),
    ('30.99', 'Servizi di rilievo topografico', 'costo', 'CE', 'B.7', '30')
$$;
revoke all on function public.contabilita_catalogo_standard() from public, anon;
grant execute on function public.contabilita_catalogo_standard() to authenticated, service_role;

-- Nessun inserimento al deploy. Mantiene firma, autorizzazioni e conti di base.
CREATE OR REPLACE FUNCTION public.contabilita_piano_standard(p_company uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $$
DECLARE v_n integer;
BEGIN
  IF public.contabilita_puo_scrivere(p_company) IS NOT TRUE AND coalesce(auth.role(), '') <> 'service_role' THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  -- Il modello si applica solo all'inizializzazione esplicita di un piano vuoto.
  -- Un piano esistente (anche personalizzato) si integra a richiesta per singolo conto.
  perform pg_advisory_xact_lock(hashtextextended('paghe-conti:'||p_company::text,0));
  IF EXISTS (SELECT 1 FROM public.contabilita_conti WHERE company_id = p_company) THEN
    RETURN 0;
  END IF;
  WITH p AS (select * from public.contabilita_catalogo_standard()), ins AS (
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

-- Solo su richiesta esplicita dell'amministratore. Non registra scritture.
create or replace function public.contabilita_integra_costi(p_company uuid,p_codici text[])
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r record;
  padre uuid;
  conto uuid;
  esito jsonb := '{}';
begin
  if auth.uid() is null or public.utente_bloccato() is not false
    or public.e_amministratore_di(p_company) is not true
    or public.contabilita_puo_scrivere(p_company) is not true then
    raise exception 'Accesso negato' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_codici),0) not between 1 and 150
    or cardinality(p_codici) <> (select count(distinct x) from unnest(p_codici) x)
    then raise exception 'Selezione dei conti non valida'; end if;
  perform pg_advisory_xact_lock(hashtextextended('paghe-conti:'||p_company::text,0));
  for r in
    select codice,descrizione as nome,natura,sezione,voce
    from public.contabilita_catalogo_standard()
    where mastro is not null and (natura='costo' or codice in ('13.21','20.06'))
      and codice=any(p_codici) order by codice
  loop
    select id into padre from public.contabilita_conti
      where company_id=p_company and attivo and not movimentabile
      and codice=split_part(r.codice,'.',1) and natura=r.natura and sezione_cee=r.sezione for share;
    if padre is null then raise exception 'Mastro mancante o incompatibile per %',r.codice; end if;
    if exists(select from public.contabilita_conti where company_id=p_company and codice<>r.codice
      and (codice_standard=r.codice or lower(trim(descrizione))=lower(r.nome))) then
      raise exception 'Conto equivalente già presente per %. Sceglilo dal piano aziendale',r.codice;
    end if;
    select id into conto from public.contabilita_conti where company_id=p_company and codice=r.codice
      and attivo and movimentabile and natura=r.natura and mastro_id=padre and sezione_cee=r.sezione
      and coalesce(codice_standard,codice)=r.codice and lower(trim(descrizione))=lower(r.nome)
      and upper(replace(voce_cee,'.',''))=upper(replace(r.voce,'.','')) for share;
    if conto is null then
      if exists(select from public.contabilita_conti where company_id=p_company and codice=r.codice)
        then raise exception 'Codice % già occupato. Verifica il piano aziendale',r.codice; end if;
      conto := public.contabilita_crea_conto(p_company,r.codice,r.nome,r.natura,r.sezione,r.voce,padre);
    end if;
    esito := esito || jsonb_build_object(r.codice,conto);
  end loop;
  if (select count(*) from jsonb_object_keys(esito)) <> cardinality(p_codici)
    then raise exception 'Conto fuori modello'; end if;
  return esito;
end $$;
revoke all on function public.contabilita_integra_costi(uuid,text[]) from public,anon;
grant execute on function public.contabilita_integra_costi(uuid,text[]) to authenticated;
