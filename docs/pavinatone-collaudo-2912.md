# Pavinatone · Collaudo del 29 dicembre 2026

**Ambiente** — frontend compilato localmente con Rolldown, browser Chromium e backend Supabase di staging mcp-personale-1512. Nessuna pubblicazione su Cloudflare Pages o modifica alla produzione. Dati interamente sintetici.

## Risultati

| Passaggio | Verifica |
|---|---|
| Primo accesso | Login e selezione di Pavimentisti Interni nel browser. Settore e completamento salvati nel database. |
| DDT del fornitore B | Riconosciuto B-02 con spazi e differenze di maiuscole. Caricati 2 pezzi di Legante. La riga era fuori ordine e non ha alterato le quantità di QA-ODA-1. |
| Fattura del fornitore A | La procedura fattura_crea_bolle ha generato la bolla dalla fattura. La schermata ha atteso la scelta del deposito e proposto Legante per il codice A-01. Confermati 3 pezzi dal browser. |
| Giacenze | Ricerca eseguita separatamente con A-01 e B-02. Entrambe mostrano un unico Legante, codice interno INT, con 5 pezzi disponibili. |
| Ordine collegato | Confermata la consegna di 4 piastrelle. QA-ODA-2 risulta completo, con 4 pezzi accettati su 4 e zero mancanti. |
| Cedolino individuale | Il browser ha registrato un acconto di 400 euro e il saldo di 900 euro sul netto di 1.300 euro. Dopo il ricaricamento il cedolino risulta pagato e la scadenza chiusa. |
| Isolamento tra aziende | Un utente autenticato estraneo all’azienda non ha potuto aggiornare il settore, registrare un passaggio di onboarding o leggere righe ordine, codici fornitore, ricezioni riconosciute, cedolini e scadenze dell’azienda di prova. |
| Ripetizione richieste | Nel test transazionale la ripetizione della stessa richiesta di consegna o acconto non ha duplicato quantità o importi. |
| Codici contrastanti | Il conflitto con un codice interno lascia la scelta all’utente. Il test di fusione ha preservato il collegamento al fornitore e bloccato i duplicati dello stesso fornitore. |

## Perimetro

I dati iniziali di fattura, DDT e cedolino sono stati predisposti in staging. Le prove sono partite dai documenti registrati. Nessun file cliente, bonifico bancario, invio allo SDI o servizio OCR esterno. Il test SQL in scripts/magazzino-integrato/collaudo_ricezione_staging.sql prepara un caso indipendente e termina con rollback. Lo script test_codici_fornitori.sql invece richiede un database locale vuoto.

Le concessioni mirate applicate al ramo di prova sono documentate in pavinatone-permessi-staging.md. La lettura delle righe d’ordine per i DDT è limitata ai dati necessari al confronto. I test non abilitano l’accesso anonimo e non disattivano le policy aziendali. Gli errori storici delle migrazioni del ramo sono esterni a questo collaudo.

## Chiusura

Build completata. Superati 179 test in 16 file, controllo TypeScript mirato e verifica finale Chromium con zero risposte HTTP di errore sulle pagine provate. Dopo la consegna completa non ricompare l’avviso di deposito mancante.

L’azienda sintetica Collaudo codici rimane in staging per conservare lo storico delle consegne e delle registrazioni. L’utente temporaneo è bloccato, senza password, ruoli o sessioni attive. L’abilitazione temporanea del modulo Paghe è scaduta.
