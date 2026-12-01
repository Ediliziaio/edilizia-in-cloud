# Guide operative 2027

Pubblicazione/aggiornamento: 1 dicembre 2026. Non usare il 2027 come data di pubblicazione: è l'anno di pianificazione trattato negli articoli.

`manifest.json` collega le sorgenti Markdown agli slug. Quattro guide aggiornano articoli esistenti senza cambiare indirizzo, identificativo o data iniziale; migrazione e budget sono nuovi articoli. La guida generale è in `src/data/blogPostsConfrontoMercato.ts`.

Rigenerare i dati con `node scripts/build-blog-2027.mjs` e l'indice con `node scripts/blog-indice.mjs`. Lo script editoriale rifiuta contenuti sotto 2.000 parole. Aggiornare anche `functions/_blog-bodies.js` e `functions/_blog-meta.js` mediante `scripts/generate-blog-bodies.mjs` prima di pubblicare: le sette guide devono mantenere il testo completo nel fallback. I file derivati non vanno modificati a mano.

Gli importi delle simulazioni e dei CSV sono esempi, non listini o risultati di clienti. Le caratteristiche del prodotto devono essere verificate nel perimetro dei piani e servizi attivati. I CSV riportano intestazioni e ipotesi e non contengono dati di clienti.

Due copertine originali sono state generate con il tool integrato imagegen e convertite in JPG 1200×630 e WebP 1200×630/600×315. Sono scene editoriali illustrative e non rappresentano realizzazioni o clienti identificati. Le copertine di costi e AI sono state revisionate con lo stesso tool e salvate a nuovi indirizzi, eliminando i titoli del 2026. Le altre copertine restano ai loro indirizzi precedenti.

- `migrazione-gestionale-edilizia-2027`: ufficio di una piccola impresa italiana accanto a una ristrutturazione, mani che ordinano documenti, cartella e tablet con schermo non leggibile; fotografia editoriale calda, nessun marchio, testo o schermata software inventata.
- `budget-cantieri-2027`: tavolo di pianificazione con griglia annuale senza testo, tre modellini di edifici in fasi diverse, disegno tecnico, righello e matita; fotografia editoriale con palette blu, avorio e legno, nessun logo o dato finanziario.
- `costo-gestionale-edilizia-2027`: modifica della copertina precedente mantenendo logo, impaginazione e palette; titolo «Quanto costa un gestionale edilizia nel 2027?» e simbolo euro nella bilancia.
- `ai-gestionale-edile-2027`: modifica della copertina precedente mantenendo logo, impaginazione e illustrazione; titolo «AI nel gestionale edile», sottotitolo «Guida pratica per il 2027», senza la vecchia dicitura «8 Use Case Reali».

Gli originali prodotti dal tool restano nella directory `generated_images` di Codex; le risorse pubblicate sono in `public/blog/covers/`.
