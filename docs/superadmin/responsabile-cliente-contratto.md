# Responsabile cliente e Oggi

La relazione stabile è separata e univoca per company_id. Installazione senza backfill: i clienti esistenti restano Non assegnato. Nessuna modifica alle anagrafiche, ai permessi delle aziende o alle assegnazioni task.

La scrittura richiede superadmin sul server e un responsabile del team interno. La revisione viene acquisita all’inizio della bozza: un aggiornamento concorrente, anche letto in background, non autorizza una sovrascrittura. Cambio e rimozione sono registrati nel nuovo audit e non riassegnano attività. L’identità storica resta conservata anche dopo la rimozione dell’account interno. Nessun grant di scrittura diretta dal browser.

Elenco clienti: responsabile della pagina corrente, lettura batch. Scheda unica: assegnazione, modifica, rimozione esplicite; errore e recupero distinti da assenza.

Oggi legge cs_tasks come le altre viste. Separa scadute, oggi e senza data, con filtro personali/team; mantiene le future nella gestione completa. Completamento esplicito, controllo dello stato ancora aperto e invalidazione condivisa. Giorno Europe/Rome aggiornato ogni minuto; massimo venti righe per gruppo e collegamento all’elenco completo. Nessun errore rappresentato come elenco vuoto.

Prove isolate: RLS/dinieghi, revisione obsoleta, no-op, audit, rimozione, conservazione aziende e task; UI con servizi simulati e browser senza rete esterna. Il collaudo non assegna responsabili né completa attività reali.
