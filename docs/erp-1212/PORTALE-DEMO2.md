# Portale autenticato sulla copia · 13 dicembre 2026

Il collaudo usa il ripristino locale di [Demo Azienda 2](COPIA-DEMO2.md). I servizi sono PostgreSQL 17, GoTrue e PostgREST in un ambiente temporaneo senza porte pubblicate. Chromium esegue il codice del portale compilato per un indirizzo locale fittizio. Il collegamento di prova inoltra le richieste di accesso e dati ai servizi isolati e rifiuta quelle esterne.

## Cosa è stato verificato

- La versione iniziale del laboratorio non rendeva visibile l'azienda e non includeva la selezione dell'azienda attiva. Ripristinate le parti pertinenti delle migrazioni locali. Il settore e lo stato di configurazione iniziale della demo sono stati verificati in lettura.
- Un amministratore di prova accede dal modulo del portale. Dopo la navigazione al magazzino la verifica richiede un nome articolo visibile che coincida con un record della copia. Un semplice cambio di indirizzo non supera la prova.
- Tre credenziali effimere producono altrettante sessioni GoTrue. Il caso 99 controlla una commessa storica con almeno un saldo. L'amministratore riceve i saldi. Il lettore e l'utente di un'azienda sintetica esterna ricevono HTTP 403 e il messaggio previsto. Per questi due utenti è respinto anche il salvataggio del rendiconto. La prova dei tre ruoli avviene via API. Chromium esegue il percorso dell'amministratore.
- Il riepilogo di magazzino restituisce 69 articoli prima delle scritture di prova e 70 dopo l'inserimento dell'articolo sintetico. Valore e conteggio coincidono con il calcolo indipendente sulle righe in entrambi i momenti. Vengono lette anche le segnalazioni sotto scorta, le righe da abbinare, le bolle senza fattura e le discordanze.
- Due conferme parallele del rendiconto scaricano 20 una sola volta. Il saldo centrale passa da 100 a 80. Due conferme del DDT destinato al cantiere producono una consegna da 100. Il rapportino da 30 lascia 70 in cantiere e 80 in deposito. Due richieste generano una sola bozza. La valorizzazione successiva è 1.000 euro una volta sola. Sono presenti preparazioni SQL per ordine, rapportino approvato, fattura e collegamenti. La prova non copre il caricamento di file e l'approvazione da interfaccia.
- Sulla copia mancava la relazione fra acquisti e vista protetta dei dipendenti. La scheda intercetta il codice PGRST200 e chiede solo il conteggio esatto con gli stessi filtri. Un errore di autorizzazione non avvia questa richiesta. Il conteggio assente resta un errore. Quando i dettagli non sono disponibili la scheda non propone registrazioni, rifiuti o rimborsi. Anche un errore di aggiornamento nasconde le azioni sui dati in cache.

## Limiti della verifica

La copia ha uno schema ridotto. La prova della scheda in mancanza di relazione utilizza un acquisto sintetico dell'utente corrente. La regola locale limita la lettura al proprietario nella sua azienda. Non riproduce le deleghe dell'ufficio. Sono assenti le viste complete dei dipendenti e delle commesse, le funzioni esterne di controllo login e invio codici, posta, notifiche, chat, aggiornamenti in tempo reale e parte dei servizi di piattaforma. Le chiamate mancanti restituiscono errori. La validazione a due fattori e le automazioni esterne restano da provare in un ambiente dotato di questi servizi. Il risultato del browser riguarda il percorso descritto, non certifica l'intero portale.

La copia contiene solo una proiezione dei documenti. Le simulazioni usano XML sintetici. Il controllo dei rapportini approvati individua 13 righe prive di una consegna o di uno scarico abbinato nella proiezione. Per otto righe, 32 pezzi in totale, lo stato della voce varia tra da ordinare, ordinato e in magazzino. Le altre cinque righe hanno 30 registrazioni in pezzi contro una previsione in metri quadrati. Senza prova dell'origine e delle equivalenze non è possibile dedurre gli acquisti mancanti o una conversione. Le righe a corpo restano separate. Nessuna rettifica automatica.

## Riproduzione

Richiede gli archivi locali, le dipendenze del progetto, Chromium e le immagini già disponibili. Il comando di build crea un pacchetto di collaudo che non deve essere distribuito.

```sh
VITE_SUPABASE_URL=https://demo2.invalid VITE_SUPABASE_PUBLISHABLE_KEY=demo2-local-only EIC_BUILD_RUNTIME=rolldown npm run build:bundle
python3 -B scripts/magazzino-integrato/portale_demo2.py
python3 -B scripts/magazzino-integrato/anomalie_copia.py
```

I dettagli pseudonimizzati per riga vengono salvati in da-verificare.json accanto agli archivi locali. La [matrice](matrice.csv) distingue le verifiche di singoli passaggi dai percorsi ancora aperti. Il rilascio rimane sospeso.

## Consuntivo

[Verbale delle prove con gli errori residui](evidenze-portale.txt). Sono riusciti 470 test mirati in 31 file, lint e controllo dei tipi sui due file TypeScript modificati e build del portale locale. Un'esecuzione preliminare comprendeva 87 degli stessi test. La prova Chromium conferma una pratica in attesa senza dati del fornitore quando manca la relazione protetta. Il 400 della relazione è riprodotto per esercitare questa condizione. Le risposte 403 e 404 su configurazioni e moduli assenti restano esplicite nel verbale.

Dei 66 scenari in precedenza parziali, il 99 soddisfa ora il risultato previsto per i saldi sulla copia. Gli altri 65 restano parziali. Il 100 passa da bloccato a parziale perché è stato eseguito l'accesso reale al portale locale e verificato l'articolo. La parte restante del ciclo completo è ancora bloccata. Totale 34 scenari superati nel perimetro dichiarato e 66 parziali. I 470 test non equivalgono a 470 scenari aziendali. Nessuna delle 74 sezioni complessive viene certificata sulla sola base di questo collaudo.
