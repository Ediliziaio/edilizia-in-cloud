# POS — percorso guidato e proposte documentate

Data: 2 dicembre 2026. **Priorità desktop**, come richiesto. Perimetro: i primi tre miglioramenti concordati, estendendo i percorsi esistenti senza ricostruirli.

## Esito e versione

**Collaudo con riserve**: verifica locale con dati sintetici e componenti reali, senza prova autenticata su aziende reali. 764 test POS in 80 file superati; sei passaggi browser desktop superati. Risultati definitivi, build, tipi e impronte sono raccolti in `verifiche-finali.json` e `manifest-sorgenti.json`.

Worktree `/Users/andriciuc/worktrees/pos-evoluzione-20261202`, branch `codex/pos-evoluzione-20261202`, base `aec390b7149452a54de003e3985a7e9e68f4f714`. Prima di lavorare è stata confrontata la manifest dei sorgenti della fase2: tutte le impronte coincidevano. Nessun commit, push o deploy; nessun dato aziendale modificato. Non sono state introdotte nuove migrazioni o modifiche backend in questa fase.

## Cosa esisteva e cosa è stato esteso

Esistevano già il dialogo `PreparaBozzaPos`, le proposte da fasi e computo, il catalogo di schede standard, le loro domande tecniche, l’elenco dei contenuti mancanti e la navigazione guidata ai campi. Sono stati riutilizzati questi stessi componenti, i controlli del server e il sistema di salvataggio della fase precedente.

### 1. Scelta guidata delle attività

Nella preparazione della bozza si sceglie un tipo d’intervento: interni/ristrutturazioni, esterni/coperture/scavi, impianti/installazioni oppure catalogo completo. Questo filtra il catalogo esistente; nessuna attività è selezionata automaticamente. Le scelte restano disponibili passando a un altro tipo d’intervento e sono visibili nel riepilogo.

Per le attività selezionate si possono leggere le domande tecniche già previste dalla scheda. L’utente conferma l’inserimento; il gestionale crea schede standard con la loro provenienza, domande ancora senza risposta e verifiche non confermate. Non inventa un’organizzazione del cantiere, non sceglie DPI come già verificati e non dichiara esclusi altri rischi o sezioni.

Sono conservate le lavorazioni adattate dal tecnico. Una scheda già presente o aggiunta contemporaneamente dalle fasi non viene duplicata dal percorso guidato. L’annullamento lascia intatta la bozza. Un’impresa esclusivamente affidataria non riceve suggerimenti automatici di attività esecutive in questo passaggio.

Il tipo d’intervento è un filtro del dialogo: non è una dichiarazione tecnica negativa persistita. A essere salvate nel POS sono le schede confermate e le loro domande, attraverso il salvataggio già esistente.

### 2. Proposte da fasi e computo

Si riusa la lettura già presente del computo prioritario (contrattuale, poi verificato, poi bozza) e delle fasi della commessa. Non viene introdotto un nuovo parser, né una nuova chiamata AI.

Ogni voce distingue uno standard suggerito univocamente, più standard possibili o nessun modello individuato. La fonte è leggibile con nomi, codice e capitolo; gli identificativi rimangono nel collegamento interno per tracciabilità. L’anteprima mostra il testo di partenza e le domande da chiarire. La semplice fornitura senza posa non viene trasformata automaticamente in una lavorazione di posa.

Il titolo da solo rimane una proposta con `origine: modello` e `verificata: false`: questo rende visibile il controllo di conferma dell’editor. Descrizione, procedure e rischi non vengono inventati. Le schede con lo stesso titolo ma fonti differenti producono un avviso, senza essere unite o bloccate indiscriminatamente: possono rappresentare fasi distinte.

La stessa fonte non è reinseribile. Le assegnazioni all’impresa o a una ditta sono esplicite quando richieste. Se una fonte selezionata scompare dopo un aggiornamento, l’inserimento viene bloccato e si possono rimuovere soltanto le scelte non più disponibili. Se una ditta viene rimossa, l’attribuzione resta correggibile anche nel percorso che usa soltanto le fasi. Cambio azienda/commessa e revoca del permesso interrompono il contesto pendente.

### 3. Riepilogo delle cose da completare

L’elenco distingue **Dati da completare** e **Verifiche e riesame**, suddivisi per sezione in pannelli richiudibili. La prima voce è evidenziata come prossimo passo; non è stato aggiunto un altro pulsante principale duplicato.

Il riepilogo e la guida dell’editor condividono la stessa funzione di ordinamento, mantenendo prioritario il controllo di applicabilità del PSC quando presente. Tutte le voci restano raggiungibili, comprese quelle dentro gruppi prodotti e quelle appartenenti a sezioni non ancora conosciute da un client meno recente. L’ordine dei gruppi visualizzati coincide con quello della navigazione.

La classificazione è soltanto presentazionale: non cambia gravità, applicabilità, validazioni o possibilità di approvare. I casi non riconosciuti rimangono nel riesame. La conferma massiva dell’elenco prodotti rimane separata dalla valutazione del rischio chimico; la spunta è legata all’identità e ai contenuti effettivi delle schede, così non si trasferisce a un gruppo cambiato.

### Lingue e dipendenze

35 nuove chiavi in ciascuno degli 8 dizionari, per 280 aggiunte. Valori precedenti, chiavi e placeholder sono stati verificati con un confronto strutturale rispetto ai sorgenti della fase2. I testi tecnici del catalogo sono quelli preesistenti; si riutilizzano le traduzioni disponibili. Nessuna nuova libreria, tabella, servizio a pagamento o dipendenza generativa obbligatoria.

## Copertura test

| Flusso | Ambiente e ruolo | Prova svolta | Esito ed evidenza |
|---|---|---|---|
| Regressione POS complessiva | Vitest, ruoli e dati sintetici | Suite precedente più guida, checklist, proposte e integrazione editor | 764/764, 80 file; `test-pos-finale.log` |
| Scelta attività | Logica e dialogo nativi | Nessuna preselezione, domande pertinenti, annullamento, scelte tra categorie, deduplicazione, affidataria | `posAttivitaGuidate.test.ts` e `.tsx` |
| Fasi e computo | Componenti e helper nativi, dati simulati | Ambiguità, titolo senza modello, doppioni, fonte persa, ditte rimosse, tenant/permessi e assegnazioni | `posProposteLavorazioni.test.ts` e `.tsx` |
| Riepilogo | Componente e helper nativi | Tutte le voci conservate, dati/riesame, PSC prioritario, gruppi/contesti cambiati, sola lettura | `posCosaManca.test.tsx`, prove editor e UX esistenti |
| Editor completo | UI reale con fonti simulate | Guida/elenco sul medesimo campo, focus, apertura schede, salvataggio e approvazione preservati | `posEditor.test.tsx` e suite POS |
| Desktop, attività guidate | Chrome 1440×1000 e 1280×720 | Selezione, riapertura, annullamento, stato da verificare e pulsanti raggiungibili | `browser-test.json`, `guida-desktop.png`, `guida-desktop-1280.png` |
| Desktop, computo | SDK e componenti reali con HTTP intercettato | Lettura da archivio sintetico, sola fornitura senza modello inventato, fonte salvata nella bozza, reinserimento impedito | `browser-test.json`, `computo-desktop.png` |
| Desktop, riepilogo | Componente nativo con dati sintetici | Due categorie, pannelli e collegamento al prossimo campo | `browser-test.json`, `riepilogo-desktop.png` |
| Tipi, lint e compilazione | Worktree locale | Controllo mirato dei tipi, lint dedicato e compilazione app completa | Log dedicati e `verifiche-finali.json` |
| Server e migrazioni precedenti | Sorgenti confrontati con fase2 | Nessun cambiamento backend/schema in fase3; le verifiche Deno della fase2 restano riferite alla stessa versione | Confronto impronte nel riepilogo finale; non dichiarato un nuovo run dei 115 test server |
| Gestionale live e dati aziendali | Non eseguito | Nessuna scrittura reale o pubblicazione | Riserva esplicita sul rilascio |

Il browser ha verificato sei passaggi, con zero errori JavaScript e zero richieste verso servizi esterni. Le chiamate del client alle API sono state intercettate localmente: soltanto letture delle fasi, del computo e delle sue voci. Non è stato eseguito un collaudo su record di aziende reali.

## Problemi e correzioni

| Gravità | Difetto / causa | Correzione | Retest |
|---|---|---|---|
| P2 | Un’importazione solo titolo ereditava lo stato verificato della scheda vuota | Proposta sempre da adattare e verificare, controllo esplicito visibile | Helper, UI, editor e browser |
| P2 | Una fonte selezionata scomparsa durante refetch poteva essere omessa silenziosamente | Blocco dell’inserimento e rimozione esplicita delle sole selezioni indisponibili | Test UI del cambio fonti |
| P2 | Ditta rimossa nel percorso sole fasi: scelta precedente invalida ma selettore scomparso | Attribuzione pendente mantenuta correggibile | Test UI senza permesso computo |
| P2 | Spunta di conferma prodotti trasferibile a un gruppo modificato | Identità di conferma legata a voci e schede correnti; controlli su duplicati, assenze e sola lettura | Test del cambiamento del gruppo |
| P3 | Nuovo riepilogo e guida inizialmente avevano priorità differenti | Ordinamento comune, PSC prioritario e gruppi nello stesso ordine visuale | Test editor e prova indipendente con voci intercalate |

Questi cinque difetti sono stati corretti nel perimetro locale. La revisione indipendente non ha rilevato criticità bloccanti residue. Le guardie aggiuntive sono state provate con contesti simulati; non sono attribuiti questi difetti a operazioni effettive di un’azienda.

## Performance

| Flusso | Prima | Dopo | Condizioni e limiti |
|---|---|---|---|
| Preparazione attività | Catalogo e inserimenti già disponibili in percorsi separati | Scelta per tipo d’intervento nello stesso dialogo di preparazione, con conferma finale | Verificata operatività, non misurato un risparmio medio di tempo |
| Proposte documentali | Stesse letture di fasi e computo | Letture esistenti riusate; anteprime e controlli locali senza chiamate AI | Registrate richieste HTTP di sola lettura nel simulatore; latenza produzione non misurata |
| Riepilogo | Lista prevalentemente piatta | Pannelli per sezione e distinzione dati/riesame, un solo prossimo passo | Tutte le voci preservate; non dichiarata riduzione numerica dei controlli |
| Compilazione app | Baseline non direttamente confrontabile | Tempi e picco RAM registrati in `build-memory-finale.json` | Macchina locale, configurazione sintetica; non benchmark della produzione |

Non sono dichiarate percentuali di accuratezza, scalabilità o risparmio non misurate.

## Revisione e coordinamento

Tre sottoagenti Codex effettivamente utilizzati: `pos_audit_engine` per proposte da documenti; `pos_audit_ux` per riepilogo e traduzioni; `pos_fase2_revisione` per revisione indipendente della nuova fase. Il coordinatore ha realizzato scelta attività, integrazione, prove desktop e raccolta finale. Il modello è quello Codex ereditato dall’ambiente; consumo token e costo per agente non sono esposti e non sono inventati.

I test indipendenti si sovrappongono alla suite complessiva: non vanno sommati ai 764. Il rapporto indipendente distingue le prove eseguite dal revisore dalle evidenze browser del coordinatore.

## Riserve e prossimi incrementi

- Manca la verifica autenticata sul gestionale live, dopo un eventuale rilascio autorizzato. Questa attività non pubblica codice né applica la migrazione della fase2.
- Il percorso guidato aiuta a selezionare schede e organizzare il lavoro: non certifica la correttezza tecnica o normativa del POS, non risponde da solo ai quesiti e non esclude rischi.
- Le fonti documentali sono quelle già lette dal gestionale. Non è stata aggiunta una nuova estrazione automatica da qualunque PDF/scansione di cronoprogramma; si usano fasi e computo presenti nella commessa.
- Confronto editoriale completo prima/dopo delle revisioni, indice Word avanzato, nuova estetica editoriale dei PDF e quadro aziendale delle scadenze con notifiche fuori dall’editor restano incrementi successivi; non sono dichiarati implementati in questa fase.

## Rilascio e ripristino

Per un futuro rilascio, riallineare prima il worktree con main e con le altre sessioni, poi eseguire i controlli richiesti. Le modifiche della fase3 non richiedono migrazioni aggiuntive; quelle già preparate nella fase2 seguono il loro piano. Pubblicare soltanto con l’autorizzazione prevista, senza commit o preview intermedi Cloudflare.

Il ripristino della sola fase3 consiste nel tornare alla versione applicativa precedente: non sono state modificate strutture dati e non è prevista alcuna cancellazione aziendale. Le schede create con il percorso guidato sono normali schede POS del formato già supportato e conservano le proprie fonti.
