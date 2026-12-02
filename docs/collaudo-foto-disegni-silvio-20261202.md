# Foto e disegni nei preventivi — verifica locale

## Obiettivo

Usare foto dello stato attuale, immagini del risultato desiderato e disegni di riferimento nella chat del preventivo, inclusa la chat principale inline. Nessuna preview o push.

## Implementazione

Massimo quattro foto con anteprime, rimozione e tipo selezionabile, insieme a una planimetria. Analisi visiva esplicita: composizione locale etichettata e ricodificata sul contratto API esistente, senza richiedere un deployment backend. Le immagini non costituiscono misure, prezzi o verifica di impianti nascosti.

Dalla chat principale: validazione preventiva di numero, formati e dimensione; tutti gli allegati ammessi passano alla stessa sessione. Il caricamento della chat generale mantiene il proprio percorso esistente di upload; nel workspace i nuovi file restano nel browser fino all’analisi visiva.

## Coordinamento

Implementazione delegata a foto_preventivo_impl; revisione indipendente a foto_preventivo_review; integrazione main e verifica end-to-end al coordinatore. Modello ereditato dalla sessione, senza override; metriche di costo non esposte.

## Evidenze

Suite integrata: 212/212 test passati, zero fallimenti. Include precedente flusso main, wizard/memoria, prezzi unitari, Economia e nuove prove foto/abort/batch fallito. TypeScript mirato (config tsconfig-foto-preventivo.json) passato senza errori. Lint sorgenti e test coinvolti: zero errori e avvisi. Nessuna build completa rieseguita per questa modifica.

Browser reale: caricate tre immagini stock già presenti nel repository (bagni/1.jpg, bagni/2.jpg e planimetria-esempio.jpg), assegnati i tre ruoli e richiesta analisi esplicita. La risposta distingue vasca/rubinetteria/vetrata della prima, mobile sospeso/specchio/illuminazione della seconda e locali della pianta; chiede quale locale rinnovare. Nessuna misura/prezzo o riga aggiunta. Il campo tecnico visionUsed non è stato letto e non viene dichiarato verificato.

Ripresa main dopo ritorno alla chat generale, ricaricamento e selezione dal registro: tre immagini e ruolo desiderato conservati, nessun dialogo. Chat nel preventivo esistente: caricata una foto, Salva e chiudi, riapertura con foto presente. Verifica visiva desktop della gallery e degli spazi completata; mobile non collaudato completamente.

Audit SQL locale: documento 856739e9-5646-4213-b597-bcc5067289be invariato (revisione 2, tre voci, imponibile 1190 €). Gli allegati della chat non alterano automaticamente il preventivo.

Revisione indipendente chiusa senza blocchi residui. Corretti lock dopo abort, batch con disegno illeggibile e foto-only non riconosciuto come lavoro da salvare. I risultati tardivi vengono scartati. Foto e ruoli persistono solo nel browser per le chat del preventivo; nel laboratorio sono esplicitamente limitati alla sessione e non inclusi nelle copie. Nessuna sincronizzazione tra dispositivi aggiunta.
