# Incremento 10 — semplificazione del lavoro quotidiano

5 dicembre 2026. Solo locale, frontend ufficiale e dati sintetici Demo Azienda 2.
Nessun push/deploy, modifica online, migrazione o nuova automazione.

## Composizione

La testata passa da tre a due righe: titolo e viste insieme; data e Pubblica
nella barra successiva. Consuntivi e conteggi completi in «Riepilogo giornata»;
undo, riempimento e azioni avanzate in «Strumenti». Il numero degli avvisi resta
visibile. Il salvataggio condiviso e i controlli reali conservano i propri stati.

Un solo ingresso «Aggiungi alla giornata» riusa il catalogo autorizzato,
creazione cantiere e interventi nativi. «Attività libera» conserva il percorso
generico; ritiro, acquisto, assistenza e sopralluogo restano disponibili. Il
cambio giorno/autorità e la sola lettura conservano le guardie precedenti.

Risorse separate in Persone/Mezzi; ricerca trasversale include attrezzature,
assenti ed esterni. Nomi leggibili e conteggi del piano espliciti, senza
promettere disponibilità verificata. Selezione, tastiera e dropzone rimangono.

Schede con titolo, indirizzo, orario/fabbisogno e persone su righe. Note,
avanzamento, abilitazioni e costi sono in «Dettagli intervento». Ritardi,
conflitti, assenze, documenti e fabbisogni mancanti restano visibili. Aiuto lungo
apribile, anziché sempre sotto le schede. Nessuna presenza/ora lavorata deriva
dalla pianificazione.

Settimana con toolbar leggera, accessi ai giorni vuoti senza riquadri ripetuti,
nomi senza duplicazioni e istruzioni progressive. Native copy/preview/versioni,
errori, permessi, shortcut e raggruppamenti conservati.

## Revisione

Autori separati risorse e settimana, coordinatore testata/schede. Revisore
indipendente per root e risorse; coordinatore controlla la Settimana. Due
regressioni di interfaccia rilevate e corrette prima della build: clipping dei
pannelli dovuto all'overflow della testata e accesso generico all'attività libera.
Esiti effettivi nel report work/operations-os360/increment10-validation.json.

Nessun completamento implicito del piano OS 360° residuo, benchmark prestazioni,
Realtime o integrazioni provider. Le nuove automazioni OS restano Meta, non Locale.

## Esito finale

1.877 test/84 file PASS, exit0 senza errori asincroni; typecheck mirato PASS;
lint3 componenti e2 test0/0. Build completa `npm run build` exit0:248
prerender, verifica SEO0 errori/2 avvisi preesistenti. Primo tentativo arrestato
dalla riserva disco; rimossi esclusivamente dist/cache Vite generati e compressa
cache npm di esecuzione con confronto SHA256 e permessi; guardie non ridotte.

Browser: testata, categorie, Strumenti non tagliato, modulo libero, aggiunta
cantiere e assegnazione persona effettivamente persistite nel database nativo.
Ripristino con versione ottimistica e confronto degli originali: due interventi
originali conservati, bozza versione7, nessuna pubblicazione. Verificate entrambe
le viste settimanali e lasciate aperte le schede della demo.

Ultima correzione solo nel launcher locale: la toolbar di collaudo copriva
Fatto. La distanza delle barre di stato fisse dal fondo usa ora l'altezza reale
della toolbar tramite ResizeObserver/CSSvar. Verificato con screenshot e click
effettivo Fatto che termina la selezione; launcher2/2 PASS, revisione indipendente
del fix PASS. Questa sola modifica harness è successiva alla build prodotto,
il cui sorgente rimane invariato. Nessun cambiamento a auth/CSP/isolamento.
