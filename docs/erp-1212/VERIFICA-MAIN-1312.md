# Collaudo del 13 dicembre 2026

Ramo locale codex/erp-verifica-1312, integrazione a4c62cc96 con main 69c860efb. La copia è una proiezione dell'ultima estrazione locale di Demo Azienda 2. Il bimestre è sintetico e ripetibile. Nessuna scrittura remota.

## Prove ripetute sulla copia

- laboratorio_docker.py --demo2 --bimestre --http ha applicato 15 migrazioni ERP, provato rollback e seconda applicazione, ripristinato il backup e confrontato 22 impronte. Il controllo negativo riproduce il vecchio errore di fusione. Il test corretto conserva due movimenti e 15 m.
- Sei cantieri, 6 ordini, 178 DDT, 278 XML, 169 valorizzazioni per 16.522 euro, 113 rapportini. Dei 1.943 m ricevuti, 1.717 risultano consumati e 226 residui. La prova HTTP separata di consegna diretta lascia 70 su 100 e 1.000 euro una volta sola. Interruzione e ripresa su 1.100 invii.
- portale_demo2.py ha verificato l'accesso a saldi storici con tre sessioni. Amministratore ammesso, lettore e dipendente esterno respinti. Login Chromium e articolo visibile. In assenza della relazione il dettaglio restituisce PGRST200 e resta visibile il solo conteggio.
- --dettaglio aggiunge una proiezione locale di employees_visibili che usa i permessi del chiamante. Il portale richiede questa vista quando legge il dipendente collegato. Risposta 200 e fornitore della pratica visibile. La prova non certifica le deleghe dell'ambiente ufficiale.
- --oda ha controllato annullamento e nuovo ordine. --fatture ha verificato acquisto da fattura di 50 unità, prezzo 10, un carico, un articolo e ricezione differita di 4 m. --consuntivi ha verificato tra l'altro il passaggio da 200 a 220 euro per 20 pezzi dopo XML ripetuto e la protezione del periodo chiuso.
- --scorte in Chromium a 360 e 1280 px ha ridotto da 40 a 10 il fabbisogno dopo un trasferimento simulato di 30, senza variazioni di stock o movimenti. --scarichi ha verificato concorrenza e ripristino con due movimenti e saldo netto zero.

## Limiti del rilascio

La [matrice](matrice.csv) registra 63 esiti positivi al livello descritto e 37 parziali. La [matrice operativa](../operativo-2/MATRICE.md) resta separata. Il laboratorio esclude funzioni esterne e connessioni in tempo reale. Restano risposte 403 e 404 per configurazioni e servizi accessori. Servono un ambiente completo per il percorso browser fino al rendiconto, profili operativi distinti, prove su dispositivi fisici e un canale WhatsApp di test. Nessun push su main. Per annullare la nuova prova basta rimuovere la modifica ai due script di collaudo. Il database temporaneo viene eliminato a fine esecuzione.

## Verifiche trasversali

La prima selezione Vitest di 259 file ha dato 3.189 successi e due errori su 3.191 prove. Il controllo indirizzi ha superato i 20 secondi durante il carico simultaneo. Il controllo delle versioni ha trovato due migrazioni 20291213203000. Conservata la versione pagamenti già in main e rinumerata solo la migrazione locale rendiconti in 20291213203100, senza cambiarne il contenuto. Ripetendo i due file con lo stesso limite temporale sono passati tutti i 57 test.

La build locale con configurazione pubblica ha superato il limite di tempo di Tailwind al primo tentativo. Ripetuta separatamente, è riuscita in 79 secondi. ESLint sui file TypeScript modificati ha dato zero errori e 17 avvisi. Il test delle presenze con gli stili della vecchia cartella dist ha fallito a 1280 px. Con EIC_DIST_CLONE impostato alla nuova build è passato a 375 px in WebKit e 360, 768 e 1280 px in Chromium. Le quattro letture per mese sono simulate.

Su database effimeri PGlite sono passati gli script di scripts/operativo-2 per computo, segnale dei rendiconti e modelli degli interventi. Verificati anche isolamento, revoca e unicità del vocale in scripts/check-whatsapp-rapportini-local.mjs. Nessun messaggio inviato al provider.

## Ricostruzione integrale su dati sintetici

Dopo la correzione 96c9eeea8, scripts/prove-db/listini-e2e.sh ha concluso con codice 0. Applicate 7.019 migrazioni e 74 prerequisiti storage, zero patch differite. Controllati i riferimenti di 81 attività pianificate senza eseguirle. Passati 35 scenari comprendenti prezzi e scadenze, SAL, esclusione di una seconda azienda, otto ore di lavoro, costo effettivo del rapportino e interazione Chromium a 375 px. Questo laboratorio separato parte da database vuoto con dati sintetici.

Al controllo successivo il ramo remoto è avanzato a 7a1746315 con quattro commit e tre migrazioni aggiuntive, esclusi dagli esiti qui riportati. Prima del rilascio riallineare il ramo e ripetere i controlli sulla revisione candidata.

Il controllo TypeScript in un unico processo ha esaurito 8 GB. La prova facoltativa con compilatore sperimentale è stata interrotta per contenere il consumo di memoria. Il comando ufficiale npm run typecheck:ci ha completato le due parti su 17.702 file, zero errori con soglia zero.
