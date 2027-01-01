# SdI 1.10 e RF21

## Entrata in uso

L’[Agenzia delle Entrate](https://www.agenziaentrate.gov.it/portale/specifiche-tecniche-versione-1.10-utilizzabili-dall-11-gennaio-2027) indica l’11 gennaio 2027 per la versione 1.10. Il gestionale usa la mezzanotte italiana per abilitare RF21 nelle impostazioni e per verificarlo alla generazione e all’invio. La data scritta in fattura resta distinta dalla data in cui si usa il tracciato. La lettura di un XML originale non ha una soglia temporale.

In **Fatturazione → Impostazioni → Regime fiscale**, scegliere RF21 solo per APS e ODV che hanno verificato i requisiti e optato per il [regime dell’articolo 86 del Codice del Terzo settore](https://www.normattiva.it/uri-res/N2Ls?urn:nir:stato:decreto.legislativo:2017-07-03;117~art86). L’applicazione non determina l’ammissibilità, non esercita l’opzione e non converte le aziende RF19. Prima del primo invio rivedere anche le bozze, le causali manuali e i valori IVA importati dalle commesse.

## Confronto tecnico

Confronto dell’[Allegato A](https://www.agenziaentrate.gov.it/portale/documents/d/guest/allegato-a-specifiche-tecniche-vers-1-10_) con la versione 1.9.1 e degli schemi XSD, escludendo le annotazioni descrittive.

| Ambito | Esito e applicazione |
| --- | --- |
| Ordinaria 1.2.3 → 1.2.4 | Aggiunto RF21. Restano FPR12 e FPA12. Un generatore condiviso per anteprima, download e invio. |
| Semplificata 1.0.2 → 1.0.3 | Aggiunto RF21 e rimosso il tipo inutilizzato Art73Type. FSM10 resta un formato di lettura. Nessuna emissione semplificata. |
| Riferimenti | Il testo aggiorna i rimandi al D.Lgs. 10/2026. RF13 richiama l’art. 39, c. 6 del D.Lgs. 33/2025. RF19 richiama gli artt. 232–243 del D.Lgs. 117/2026. RF21 richiama il D.Lgs. 117/2017. |
| Controlli | Stesso insieme di codici estratti dalle voci “Codice” degli allegati. L’identità dei codici non dimostra l’identità di ogni regola. Per 00460 il validatore locale somma gli importi per corpo e distingue le rettifiche e le deroghe RF19/RF20 dalla regola ordinaria di 400 euro. |
| Operazioni nazionali in regime art. 86 | IVA zero e Natura N2.2 secondo la [circolare 1/E, pagina 97](https://def.finanze.it/DocTribFrontend/getContent.do?id=%7B60B48B9C-0300-C8CA-AB90-471E28AFA9D8%7D#page=97). Le anticipazioni N1 rimangono distinte. Controlli applicativi su righe, riepilogo, cassa, split payment e note. Nessuna esclusione dalla ritenuta mutuata da RF19. |
| Acquisti e operazioni particolari | Per TD16–TD20 il regime appartiene al fornitore. Le regole nazionali non vengono estese automaticamente a operazioni estere o splafonamento. Verificare separatamente operazioni miste, casi speciali e trattamento del bollo. |
| Ricezione | Regime letto dal cedente. Per FSM10 si leggono gli importi dai blocchi DatiBeniServizi. Se l’imposta è l’unico dato IVA disponibile senza aliquota né Natura, i lettori contabili richiedono verifica e non deducono un’aliquota. Conservare sempre l’originale. |

## Prove e rilascio

Eseguire `node_modules/.bin/vitest run rf21 fatturaPaXml fatturaCasiFiscaliPdfXml fatturaRicevutaXml bulkXmlImport ricevuteOpenapi` con xmllint installato. I test usano l’import della firma W3C già locale e disabilitano la rete. Le prove XSD verificano la struttura dei file. Non comprovano il superamento dei controlli anagrafici, delle verifiche del provider o dello SdI.

Le copie degli schemi in `src/test/fixtures/fatturapa-1.10` conservano i nomi pubblicati con estensione .xsd aggiunta. Sono stati normalizzati BOM, terminatori di riga e spazi bianchi di formattazione. I download originali hanno i seguenti valori SHA-256.

- [Ordinaria](https://www.agenziaentrate.gov.it/portale/documents/d/guest/schema_vfpr12_v1-2-4_24112026) `0b238434b0ad24c4cfc543afd6d1adcabc5978cdeab0b4235b0bc72f748e7b31`
- [Semplificata](https://www.agenziaentrate.gov.it/portale/documents/d/guest/schema_vfsm10_v1-0-3_24112026) `1935e450005087ea69dc20abe5200db7f9c2cbbb59985aae8f7552b5036f3f8c`

Per il rilascio distribuire le funzioni Supabase che importano i moduli condivisi, incluse emissione, importazione, ricezione e PDF, insieme al frontend. Nessuna migrazione di anagrafiche. Confermare in ambiente di prova l’accettazione RF21 del provider prima dell’uso reale. Verificare che un documento RF19 storico mantenga l’originale e che la prima fattura RF21 non contenga le diciture del forfettario persone fisiche.
