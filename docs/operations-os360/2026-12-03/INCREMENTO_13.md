# Incremento 13 — Settimana coerente con Giornata

5 dicembre 2026. Solo locale, Demo Azienda 2 sintetica, nessun push/deploy.

## Modifiche

Riutilizzato il planner settimanale esistente nei due raggruppamenti Persona e
Cantiere. Toolbar più bassa, intestazioni e righe senza altezze minime eccessive;
schede alleggerite con separatore laterale, titoli 14px e metadati 12px.
Orario e codice vicini nella vista Persona; mezzi nominati nella scheda.
Nella vista Cantiere, persone e mezzi completi con icone distinte e contenuto
allineato in alto. Nomi lunghi a capo e fallback esplicito quando non disponibili,
senza mostrare ID. Il nuovo parametro opzionale mezzi riusa il reader corrente,
senza nuove richieste o promesse di disponibilità verificata.

Nessuna modifica a schema, query, permessi, handler, versioni, conferme o invii.
Anteprima esistente di tre interventi e accesso +N conservati: più persone,
mezzi o testi lunghi fanno crescere naturalmente le celle. Fine settimana
facoltativo, paginazione cantieri e navigazione al giorno conservati.

## Revisione e verifiche

Autore e revisore indipendente separati. Parità AST dei 24 handler conservata.
Revisore: 54 test in 4 file PASS (Settimana UI/logica, autorità e navigazione),
compresi tre nuovi casi per nomi mezzi/fallback ed errore/caricamento.
Autore: 36 test finali UI/logica PASS dopo i ritocchi browser, sovrapposti ai 54.
Coordinatore: 32 casi workspace/risorse PASS. Totale distinto 86 casi/6 file.
Typecheck mirato entrypoint UI e dipendenze PASS, lint di 3 componenti: 0 errori/avvisi.
Non rieseguita l'intera suite storica. Build completa PASS: prerender 248/248, verifica 249 HTML, 0 errori e 2 avvisi
SEO preesistenti. Launcher nativo 2/2 PASS dopo avvio dei servizi locali.

## Miglioramenti successivi suggeriti

1. Dettaglio laterale rapido dell'intervento dalla Settimana, con note e
   lavorazioni, mantenendo posizione e filtri della griglia.
2. Ricerca unica per persona, mezzo o cantiere, con filtri attivi espliciti.
3. Conflitti accanto agli orari, distinti dal semplice conteggio di assegnazioni,
   soltanto quando le fonti su assenze, sovrapposizioni e mezzi sono verificate.

Non implementati in questo incremento: richiedono un flusso dedicato e prove
appropriate. Il progetto OS360 completo resta parziale.

## Prova visiva finale

Entrambi i raggruppamenti verificati sulla settimana 30 novembre–6 dicembre,
con dati sintetici già esistenti, nomi completi e nessuna scrittura business.
A 1570×1211: contenitore Persona da 848 a 753 px (95 px recuperati); scheda campione
Verifica del supporto da 85 a 68 px, ora include anche il mezzo. Confronto della
medesima giornata e risorsa, non una promessa per ogni lunghezza di contenuto.
Cantiere: 542 px e nomi persone/mezzi presenti; nessun overflow orizzontale nei due
contenitori a tale larghezza. Toggle weekend provato e poi ripristinato lun–ven.
Sessione sintetica rinnovata attraverso il selettore locale, nessuna modifica
a controlli di accesso. Override viewport rimosso; tab 23 mostrata e conservata
in Settimana per cantiere. Source freeze di 14.529 file invariato a chiusura.

Evidenze: work/operations-os360/increment13-validation.json, geometry-before,
geometry-after, log di test/build e report indipendente. Nessun push/deploy,
nessuna pubblicazione o invio, nessuna modifica ai dati business per queste prove.
