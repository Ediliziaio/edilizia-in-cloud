# Preparazione compatibile dei QR pubblici

I link `/qr/<token>` già distribuiti devono continuare a funzionare quando verranno introdotte le autorizzazioni distinte sulla configurazione QR. Il lettore corrente interroga direttamente la tabella delle configurazioni.

Questo rilascio aggiunge un lettore server per un singolo token pubblico e aggiorna la pagina pubblica per utilizzarlo. Restituisce soltanto nome e destinazione, verifica stato e scadenza, conserva la registrazione delle scansioni con il trigger nativo. Nessuna modifica a utenti, permessi, criteri RLS o accessi alle tabelle. I vecchi lettori restano compatibili durante il passaggio.

Ordine di rilascio: verifiche sul commit candidato; applicazione della sola migrazione `20290810075000`; verifica del token vuoto senza scritture; pubblicazione del frontend verificato; controllo dell'asset e della risposta senza cache su `/qr/*`. Le nuove restrizioni della configurazione QR restano sul ramo separato dei permessi e non fanno parte di questo rilascio.

Prove: client con risposte limitate e nessun ripiego sulla tabella; database isolato con accesso anonimo/autenticato, token privato/inattivo/scaduto, metadati non autorevoli e callback delle scansioni; fixture transazionale dopo la ricostruzione completa delle migrazioni. Nessuna scansione di QR aziendali reali durante il collaudo.
