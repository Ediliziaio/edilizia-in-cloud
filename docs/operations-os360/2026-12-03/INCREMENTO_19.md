# Incremento 19 — Catalogo operativo e approvazioni in ordine

Solo locale, nessun push/deploy, provider, invio o dato cliente reale. Si riusano galleria, template, eventi, flussi, ricevute, audit e worker esistenti.

## Come si usa

1. Scegli un caso dal catalogo: viene creata una bozza disattivata, non un'automazione già accesa.
2. Il disegno stabilisce quando parte e quali azioni prevede. Autorizzare un tipo di azione non aggiunge passaggi al disegno.
3. La modalità stabilisce se restare spento, provare senza effetti, chiedere conferme oppure eseguire le azioni consentite.
4. Con più approvazioni si scelgono due o tre persone diverse, in ordine. Il secondo sì non sostituisce il primo e non può anticiparlo. Un rifiuto ferma l'azione; l'effetto parte soltanto dopo tutte le conferme valide.

Attività interna e messaggio sono azioni diverse. Le nuove integrazioni WhatsApp usano soltanto Meta/Business API; WhatsApp Locale resta escluso.

## Catalogo integrato

27 casi descritti nella galleria già esistente. Tre ricette configurabili come OFF/draft: fase completata, cantiere oltre scadenza, attività scaduta. Le fonti sono presenti nel repository; il censimento statico non equivale a prova end-to-end di tutte le ricette. Gli altri casi restano non selezionabili con motivo esplicito, non presentati come già implementati.

La ricetta attività completata → nuova attività è stata resa indisponibile dopo revisione indipendente: completando il controllo potrebbe generare una catena di altri controlli. Non è stato aggiunto un filtro sul titolo o un producer inventato per aggirare il problema. I promemoria generati dalle ricette scadute non hanno una propria scadenza, evitando la medesima ricorsione diretta; cron e cadenze restano quelli nativi.

Nuove bozze con responsabile iniziale uguale all'utente configuratore, modificabile. Nessuna Attiva subito per le nuove ricette OS. Writer nativo e guard di azienda/ruolo/view-as conservati; continuazioni tardive non navigano nella bozza del precedente contesto.

## Approvazioni multilivello

Campo opzionale approval_levels nella policy esistente, solo modalità approval: 2–3 oggetti con etichetta e approver_id nominativo, identità distinte; non combinabile con approver_ids non vuoto. Persone ammesse dalla directory attuale degli amministratori, senza nuovi privilegi. Per tornare al singolo approvatore rimane la prima persona selezionata: non si allarga implicitamente a tutti.

Ricevute native con approval_steps JSONB privato; proposta principale pending fino all'ultimo sì. Ogni voto conserva ordine, attore, sessione, hash e data. Hash/revisione, scadenza globale originale, ACL e sessioni di tutti i precedenti approvatori riesaminati prima del livello successivo, claim e verifica finale. Rifiuto terminale, nessun effetto parziale e consumo singolo.

I sette ingressi precedenti sono conservati come funzioni private con EXECUTE revocato ai ruoli API; nessun percorso single alternativo esposto. I flussi legacy rimangono compatibili. Il worker richiede riscontri espliciti del backend per il numero atteso di livelli in prepare e claim: un backend vecchio che ignora il nuovo campo non può autorizzare l'effetto come approvazione singola.

DTO di avanzamento con persona corrente, conteggio e passaggi. Nomi soltanto se ancora autorizzati; identità revocate conservate senza sostituzione automatica. Unicode allineato al conteggio per codepoint del database. Controlli incompletezza e modifica restano locali fino a scelta valida e salvataggio esplicito.

## Backend locale ed evidenze

Candidato additivo sql-candidates/operations-approvals-multilevel.sql fuori migrations, applicato soltanto al PostgreSQL nativo network none. Nessun registro migrazioni canonico modificato. Due identità amministrative aggiuntive, soltanto sintetiche, con accessi GoTrue reali per distinguere i decisori.

Prova della fonte reale: due fasi sintetiche aggiornate a completata sotto identità amministratore e RLS native. Con policy OFF: evento site_phase_completed consumato e zero iscrizioni. Dopo attivazione del solo flusso di collaudo con due livelli: secondo evento consumato, una iscrizione e una proposta pending; fase sorgente nella ricevuta uguale alla seconda fase, zero task prima delle conferme. Nessun replay retroattivo del primo evento.

Sessioni GoTrue/PostgREST: primo approvatore vede e può decidere; secondo vede ma non può anticipare; terzo amministratore non partecipante non vede la proposta. Claim anticipato negato e metadata server schema/numero livelli verificati.

Suite applicativa del coordinatore: 2.106 test /96 file PASS. Tipi UI mirati, controllo Deno dell'ingresso worker e lint dei componenti senza errori (8 warning preesistenti). Revisione indipendente: 36 test /3 file e prove SQL native di ordine, revoche prima/dopo claim, rifiuto, fonte archiviata, metadata, forme invalide, Unicode e ACL; rollback e zero fixture residue. I conteggi mirati si sovrappongono all'aggregato e non vanno sommati.

Build, concorrenza REST e prova browser finale in work/operations-os360/increment19-validation.json.

## Limiti e seguito

Nessun invio Meta reale o trascrizione AI. Le due ricette con controllo periodico non sono certificate da questa prova end-to-end della fase. Il catalogo non completa automaticamente tutti i producer/lifecycle mancanti.

Multilivello attuale nominativo e sequenziale, senza quorum, gruppi, deleghe o soglie economiche. Nessuna notifica automatica al successivo approvatore o escalation SLA: i decisori consultano il pannello aggiornato. Audit approved dei singoli voti contiene waiting_for_next; non equivale sempre a un'azione approvata definitivamente nei conteggi legacy.

Rollback: sospendere prima i flussi multilivello; conservare ricevute e audit. Non ripristinare un worker vecchio che ignorerebbe i livelli mentre rimangono flussi eseguibili. Il piano OS360 complessivo resta parziale.


## Chiusura verificata del collaudo locale

Build finale exit 0: 248/248 rotte prerenderizzate, verifica 249 HTML, nessun errore; due avvisi SEO preesistenti. Freeze di 14.565 file verificato invariato prima del riavvio nativo. Suite finale 2.106 test in 96 file verde; revisione indipendente delle ultime correzioni UX: 81 test/6 file, conteggio sovrapposto.

La prova nel browser con due identità GoTrue distinte ha mostrato prima 1/2 senza effetto e poi 2/2 con una sola attività creata. Dopo la build finale il browser conferma il risultato persistito. La bozza disattivata creata dal catalogo è salvata nel DB nativo; corretti i campi del preset usando i nomi modificabili richiesti dal builder, senza alias prioritari nascosti. Verifica browser finale: 0 errori tecnici; nessuna pubblicazione della bozza.

Corrette anche l'indicazione errata di azione non consentita nel riepilogo multilivello e la spiegazione che l'effetto richiede tutte le conferme. Prova di concorrenza REST con barriera e due richieste realmente sovrapposte: un voto, nessun effetto anticipato. Catalogo e pannello risultati lasciati aperti su Demo Azienda 2 locale. Nessun push, deploy, modifica online o invio a provider.
