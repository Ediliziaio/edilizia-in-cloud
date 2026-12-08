# Incremento 12 — più interventi leggibili nella giornata

5 dicembre 2026. Solo locale, Demo Azienda 2 sintetica, nessun push/deploy.

## Modifiche

Compatta la testata, la prontezza nella sola variante compatta e la barra che
riunisce filtri di copertura e aggiunta alla giornata. Sui desktop ampi ogni
intervento usa tre colonne: cantiere/orario, persone/mezzi, note/lavorazioni.
Tutte le persone e tutti i mezzi restano visibili; note complete senza clamp.
Le lavorazioni mantengono l'anteprima esistente di tre elementi con accesso +N.
Le note lunghe aumentano naturalmente l'altezza. Nomi lunghi vanno a capo e
controlli di rimozione conservano il proprio spazio. Capocantiere duplicato
nascosto solo quando coincide con una persona assegnata effettivamente visibile.

Nessuna modifica a query, schema, permessi, handler o invii. Fixture aggiuntiva
idempotente nel solo database nativo isolato: quattro interventi sintetici del
2 dicembre, bozza senza pubblicazione/notifiche; giornata originale conservata.

## Revisione e verifiche

Due sotto-agenti: autore delle righe e revisore indipendente. Il revisore ha
rilevato e fatto correggere l'overflow di nomi lunghi; verificati identici i 44
attributi evento del frammento prima/dopo, normalizzando gli spazi.

99 casi distinti in 7 file PASS: 55 indipendenti (workspace, risorse,
navigazione, riepilogo UI/logica) e 44 sui consumatori della prontezza. Ulteriore
riesecuzione finale di 32 casi workspace/risorse dopo gli ultimi ritocchi: PASS
(inclusi nei 99, non sommati). Typecheck mirato agli entrypoint UI e dipendenze
transitive PASS; lint dei due componenti 0 errori/avvisi, diff check PASS.
Non è stata rieseguita l'intera suite storica di 1.918 casi.

Build completa PASS, exit 0: prerender 248/248, verifica 249 HTML, 0 errori e
2 avvisi SEO preesistenti. Launcher nativo 2/2 PASS dopo avvio: il primo tentativo
era stato eseguito a server spento (ECONNREFUSED), poi ripetuto a server pronto.
Le prime due build sono state arrestate dalla riserva disco, senza abbassare
il limite di 1.536 MiB. Rimossi solo dist e cache npx Firebase inattiva,
ricreabili; nessun sorgente o dato cliente eliminato.

Il progetto OS 360° completo resta parziale; questo incremento riguarda il
workspace Programmazione esistente e non certifica provider o automazioni reali.

## Prova visiva finale

Confronto sulla stessa giornata originale e viewport 1570×1211, scroll 0:
altezza totale delle due righe da 522 a 352 px (−32,6%); prima riga da y476
a y347. Nessun overflow orizzontale. Nella bozza sintetica del 2 dicembre,
quattro righe da 176 px interamente visibili: ultima termina a y1052,
barra locale a y1147. Persone, mezzo, note intere e lavorazioni osservati.
Categorie Persone/Mezzi e selezione/Fatto provate senza modificare assegnazioni.
Override viewport rimosso; demo lasciata aperta e visibile nel formato normale.

RPC nativa con sessione GoTrue riconferma 4 dicembre bozza v7/2 interventi
invariata e 2 dicembre bozza v1/4 interventi. Freeze 14.529 sorgenti invariato.
Evidenze: work/operations-os360/increment12-validation.json, geometry-before,
geometry-after, native-final e report indipendente. Nessun push/deploy/invio.
