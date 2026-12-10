# Recensioni e loghi della landing

Il componente condiviso da home e pagina promozionale legge i 30 testi forniti dal titolare da `src/data/landingReviews.ts`. I testi sono mantenuti integralmente; le frasi lunghe si possono espandere. I nomi di visualizzazione sono pseudonimi richiesti dal titolare, dichiarati nella nota visibile. Non rappresentano identità o abbinamenti aziendali verificati.

La fascia delle aziende usa `src/data/companyLogos.ts`: 30 loghi distinti, uno per azienda, senza collegamenti alle singole recensioni. Per 15 aziende è stata preferita la cartella fornita `Nuove_varianti`; per le altre è stata usata `Prima_proposta`. I PNG originali sono rimasti intatti. Le risorse pubbliche sono WebP con trasparenza e dimensioni esplicite, in `public/aziende/loghi`.

Non sono stati forniti punteggi numerici: i vecchi richiami al voto 4,9, le vecchie testimonianze strutturate con altri autori e i risultati prima/dopo sono stati rimossi dai blocchi aggiornati. Questi testi non alimentano `Review` o `AggregateRating` nei dati strutturati. I template settoriali conservano gli altri contenuti già presenti: questa modifica riguarda la sezione condivisa e i richiami collegati.

Il movimento usa due tracce CSS con `transform`, parte in vista e si ferma con pausa esplicita, puntatore, focus o scheda nascosta. Con movimento ridotto le tracce restano statiche e si possono scorrere manualmente. Le copie di continuità sono nascoste alle tecnologie assistive. Le recensioni si scorrono manualmente: frecce, tastiera e trascinamento nativo, senza avanzamento automatico del testo.

Verifica locale: 64 test su nuova interfaccia e regressioni del sito pubblico/SEO; lint dei nuovi file senza errori; browser desktop e mobile con 30 loghi accessibili, nessuna immagine rotta, espansione integrale, pausa, focus, navigazione senza salto verticale e movimento ridotto. Profilo della sola animazione: zero eventi Layout/Paint durante il campione. Il test esistente della pagina promozionale sul tracciamento `gtag` della prenotazione fallisce anche se il componente recensioni è sostituito dal suo mock: resta una segnalazione separata; la pagina attuale invia il Pixel e non la chiamata `gtag` ancora attesa dal test.

Il controllo TypeScript locale è rimasto accodato al lock condiviso e non viene dichiarato riuscito. Per il rilascio fanno fede i controlli completi richiesti dalla CI.
