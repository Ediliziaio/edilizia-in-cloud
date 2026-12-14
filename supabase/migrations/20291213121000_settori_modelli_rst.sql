-- Estende il vincolo RST ai 133 interventi specialistici. Stesse verifiche azienda e dimensioni.
set local lock_timeout = '3s';
set local statement_timeout = '60s';

do $$
declare
  v record;
begin
  for v in
    select * from (values
      ('rst_progetti', array['completa', 'parziale', 'commerciale', 'spazi', 'computo', 'cucina', 'sottotetto', 'aperture-portanti', 'condominio', 'montascale', 'tinteggiatura-interna', 'carta-da-parati', 'cartongesso', 'controsoffitti', 'decorativi', 'umidita', 'acustica', 'pergola-bioclimatica', 'pergola-telo', 'tende-sole', 'vetrate', 'carport', 'cappotto', 'rifacimento', 'balconi', 'tinteggiatura', 'interno', 'riparazioni', 'ventilata', 'pietra', 'pulizia', 'sport-calcio', 'sport-calcio-rinnovo', 'sport-padel', 'sport-padel-rinnovo', 'sport-tennis', 'sport-tennis-rinnovo', 'sport-basket', 'sport-basket-rinnovo', 'sport-polivalente', 'sport-polivalente-rinnovo', 'sport-atletica', 'sport-atletica-rinnovo', 'sport-indoor', 'sport-manutenzione', 'sport-coperture', 'sport-illuminazione', 'sport-recinzioni', 'sport-centro', 'costruzioni-villa-chiavi-in-mano', 'costruzioni-villa-bifamiliare', 'costruzioni-costruzione-al-grezzo', 'costruzioni-grezzo-avanzato', 'costruzioni-palazzina-residenziale', 'costruzioni-demolizione-e-ricostruzione', 'costruzioni-ampliamento-abitazione', 'costruzioni-sopraelevazione', 'costruzioni-garage-e-autorimesse', 'costruzioni-costruzione-su-progetto', 'scavi-scavi-per-fondazioni', 'scavi-sbancamento', 'scavi-demolizioni', 'scavi-trasporto-e-conferimento', 'scavi-preparazione-del-terreno', 'scavi-fognature-e-sottoservizi', 'scavi-drenaggi', 'scavi-muri-di-contenimento', 'scavi-sistemazione-piazzali', 'scavi-noleggio-mezzi-con-operatore', 'industria-nuovo-capannone', 'industria-ristrutturazione-capannone', 'industria-coperture-industriali', 'industria-pavimenti-industriali', 'industria-ampliamento-stabilimento', 'industria-soppalchi-industriali', 'industria-coibentazione-industriale', 'industria-portoni-industriali', 'industria-magazzini-e-logistica', 'industria-manutenzione-stabilimenti', 'metallo-cancelli-carrabili-e-pedonali', 'metallo-recinzioni-metalliche', 'metallo-ringhiere-e-parapetti', 'metallo-scale-in-ferro', 'metallo-soppalchi-in-acciaio', 'metallo-strutture-metalliche', 'metallo-pensiline', 'metallo-tettoie-metalliche', 'metallo-inferriate-su-misura', 'metallo-cancelli-automatici', 'metallo-carpenteria-su-disegno', 'metallo-riparazioni-metalliche', 'legno-casa-in-legno-chiavi-in-mano', 'legno-casa-a-telaio', 'legno-casa-in-xlam', 'legno-modulo-abitativo-prefabbricato', 'legno-ampliamento-in-legno', 'legno-sopraelevazione-in-legno', 'legno-bungalow-prefabbricato', 'legno-garage-prefabbricato', 'strade-asfaltatura-strade', 'strade-rifacimento-asfalto', 'strade-piazzali-carrabili', 'strade-parcheggi', 'strade-marciapiedi', 'strade-cordoli-stradali', 'strade-segnaletica-orizzontale', 'strade-ripristini-dopo-scavo', 'risanamento-terrazzo-con-demolizione', 'risanamento-terrazzo-senza-demolizione', 'risanamento-impermeabilizzazione-balconi', 'risanamento-protezione-delle-fondazioni', 'risanamento-cantine-e-seminterrati', 'risanamento-umidita-di-risalita', 'risanamento-infiltrazioni-localizzate', 'risanamento-membrane-industriali', 'risanamento-vasche-e-serbatoi', 'risanamento-ricerca-perdite', 'condomini-rinnovo-androne', 'condomini-tinteggiatura-vano-scala', 'condomini-cortile-condominiale', 'condomini-autorimessa-comune', 'condomini-lastrico-solare', 'condomini-colonne-di-scarico', 'condomini-illuminazione-parti-comuni', 'condomini-recupero-balconi-in-serie', 'condomini-manutenzione-condominiale', 'condomini-interventi-per-l-assemblea', 'strutture-consolidamento-fondazioni', 'strutture-rinforzo-murature', 'strutture-rinforzo-solai', 'strutture-recupero-calcestruzzo', 'strutture-miglioramento-sismico', 'strutture-cerchiature-strutturali', 'strutture-ripristino-travi-e-pilastri', 'strutture-monitoraggio-fessure', 'ponteggi-ponteggio-di-facciata', 'ponteggi-ponteggio-multidirezionale', 'ponteggi-noleggio-mensile-ponteggio', 'ponteggi-piattaforma-aerea', 'ponteggi-trabattelli', 'ponteggi-noleggio-macchine-edili', 'ponteggi-coperture-provvisorie', 'antincendio-rete-idranti', 'antincendio-impianto-sprinkler', 'antincendio-rivelazione-incendi', 'antincendio-porte-tagliafuoco', 'antincendio-fornitura-estintori', 'antincendio-manutenzione-antincendio', 'antincendio-compartimentazioni', 'ascensori-ascensore-condominiale', 'ascensori-ascensore-esterno', 'ascensori-piattaforma-elevatrice', 'ascensori-servoscala', 'ascensori-ammodernamento-ascensore', 'ascensori-manutenzione-ascensori', 'falegnameria-cucina-su-misura', 'falegnameria-armadio-a-muro', 'falegnameria-cabina-armadio', 'falegnameria-libreria-su-misura', 'falegnameria-mobile-bagno', 'falegnameria-boiserie', 'falegnameria-scala-in-legno', 'falegnameria-arredi-per-negozi', 'falegnameria-arredi-per-uffici', 'falegnameria-restauro-mobili', 'pulizie-pulizia-di-fine-cantiere', 'pulizie-pulizia-post-ristrutturazione', 'pulizie-pulizia-uffici', 'pulizie-pulizia-condomini', 'pulizie-pulizie-industriali', 'pulizie-vetri-e-vetrate', 'pulizie-trattamento-pavimenti', 'studi-rilievo-architettonico', 'studi-studio-di-fattibilita', 'studi-progettazione-architettonica', 'studi-progettazione-strutturale', 'studi-progettazione-impiantistica', 'studi-direzione-lavori', 'studi-coordinamento-sicurezza', 'studi-pratiche-edilizie', 'studi-aggiornamento-catastale', 'studi-computo-metrico-e-capitolato'])
    ) as t(tabella, modelli)
  loop
    execute format('alter table public.%I drop constraint if exists %I', v.tabella, v.tabella || '_modello_valido');
    execute format($sql$
      alter table public.%I add constraint %I check (
        modello_snapshot is null or coalesce((
          jsonb_typeof(modello_snapshot) = 'object'
          and modello_snapshot ->> 'version' = '1'
          and modello_snapshot ->> 'modelId' = any (%L::text[])
          and modello_snapshot ->> 'companyId' = company_id::text
          and jsonb_typeof(modello_snapshot -> 'template') = 'object'
          and modello_snapshot #>> '{template,company_id}' = company_id::text
          and modello_snapshot #>> '{template,pdf_blocchi,modulo_intervento}' = modello_snapshot ->> 'modelId'
          and octet_length(modello_snapshot::text) <= 8388608
        ), false)
      )$sql$, v.tabella, v.tabella || '_modello_valido', v.modelli);
  end loop;
end;
$$;

do $$
begin
  if not exists (select 1 from pg_trigger g where g.tgrelid = 'public.rst_progetti'::regclass and g.tgname = 'preventivo_modello_immutabile') then
    raise exception 'rst_progetti: manca il trigger preventivo_modello_immutabile';
  end if;
end;
$$;
