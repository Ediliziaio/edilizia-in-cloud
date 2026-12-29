# «Vedi come»: il gestionale visto da un'altra persona

## Il nodo
Il «Visualizza come» del superadmin cambia **solo l'interfaccia**: menu e permessi simulati nel browser, ma ogni
lettura parte col token di chi guarda. Esteso all'amministratore avrebbe mostrato righe e importi che la persona non
vede. Una risposta falsa, proprio sulla domanda «che cosa vede?».

## La strada scelta: cambio d'identità dentro il database
L'amministratore usa il suo token più l'intestazione `x-visita`. Prima di ogni richiesta PostgREST chiama
`public.prima_della_richiesta()`, che controlla la visita, mette la persona nelle claims **di quella transazione** e la
rende di sola lettura. Regole di riga, viste e funzioni rispondono come alla persona, perché per loro è lei.

| Strada | Perché no |
|---|---|
| Estendere la simulazione | dati di chi guarda: risposta falsa |
| Sessione vera della persona (link magico) | può scrivere, firmare, inviare; sporca i suoi accessi |
| Token firmato per la persona | PostgREST si può limitare, ma edge function e storage lo accetterebbero come lei |
| Server intermedio | duplica ogni percorso di lettura; non sa quali funzioni scrivono |

## Che cosa la tiene ferma
- **Solo lettura:** `transaction_read_only`, che Postgres non lascia riaprire. Vale anche per le funzioni.
- **Edge function, invii, AI, caricamenti, realtime:** la visita non ha credenziali della persona, e il browser non li
  chiama proprio (`src/lib/visita/rete.ts`). Le pagine che dipendono da una edge function mostrano un avviso.
- **File:** si chiede prima al database quali la persona può aprire (`visita_file_leggibili`).
- **Memoria:** entrata e uscita ricaricano la pagina; durante la visita memoria locale e IndexedDB sono separate e
  buttate. Il segreto sta solo in memoria: ricaricare la pagina chiude la visita.
- **Scadenza:** 30 minuti, controllata dal database a ogni richiesta, come il blocco della persona, il declassamento
  dell'amministratore e la sua disconnessione.

## Che cosa non si vede
Posta personale, chat tra colleghi, conversazioni con Silvio, calendari esterni, credenziali e codici. HR e cedolini si
vedono se li vede la persona: un amministratore li ha già tutti dalla sua utenza.

## I rischi
1. `db_pre_request` gira per **ogni** richiesta di tutti: senza intestazione esce subito, ma se la funzione mancasse si
   fermerebbe l'app. Per questo sta in una migrazione a parte, con controllo prima e una riga per spegnerla.
2. Una funzione `SECURITY DEFINER` nuova che restituisce posta o chat va aggiunta a `private.visita_rpc_personale`.
3. Una edge function può far mancare un pezzo di pagina: è un vuoto dichiarato, non un dato sbagliato.

## Ordine di pubblicazione
Migrazione `…100000` → prova → codice dell'app → migrazione `…100100`. Finché l'interruttore è spento l'app se ne
accorge (`visita_stato`) e non entra.
