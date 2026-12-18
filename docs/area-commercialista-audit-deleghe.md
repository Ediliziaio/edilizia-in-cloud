# Area commercialista: audit delle deleghe e Lotto 1

17/12/2026. Ramo `claude/area-commercialista-1ee429`. Niente applicato in produzione, nessun dato toccato.

Legenda delle fonti:
- **L** = letto nel codice o nel catalogo del database.
- **E** = eseguito: query di sola lettura, oppure prova in transazione annullata.
- **T** = provato da un test automatico.

## 1. Sintesi per il fondatore

1. **Una delega sospesa o solo invitata dà ancora la lettura di tutto** (fatture, banca, prima nota, dipendenti, costi).
   - Causa: `user_can_read_accountant_company` accetta `active`, `invited` e `suspended`, e su questa funzione poggiano circa 40 regole di lettura. (L)
   - Conseguenza: l'azienda «sospende» lo studio, ma lo studio continua a vedere tutto. Basta anche un invito mandato all'indirizzo sbagliato.
   - Oggi c'è una sola delega in produzione, ed è attiva, quindi non è sfruttato. (E)
   - Il difetto è già noto ed è gestito in un lavoro a parte: qui non è corretto.
   - Correzione pronta, nel §6.
2. **«Operativo» non diceva la verità.**
   - La descrizione prometteva commesse e magazzino modificabili, ma le rotte di creazione e modifica rimandano indietro e il magazzino è in sola lettura in modalità studio.
   - Taceva invece ciò che concede davvero: registrazioni in contabilità e IVA, riconciliazione bancaria, scritture su prima nota, scadenze e costi. (L)
   - Corretta la descrizione. (T)
3. **Chi lavora in più studi riceveva la delega più ampia fra tutti i suoi studi.** Il client sceglieva «operational» se un qualunque studio l'aveva. (L)
   - Corretto nel client: vale la delega dello studio attivo, e senza uno studio noto la più ristretta. (T)
   - Sul server le regole di riga fanno ancora l'unione delle deleghe di tutti gli studi.
   - Oggi gli utenti in più di uno studio attivo sono 0. (E)

## 2. Matrice delle deleghe: prima e dopo

| Percorso / azione | Regola dichiarata | Osservato (interfaccia / server) | Fonte | Problema | Priorità | Dopo questo lavoro |
|---|---|---|---|---|---|---|
| Delega sospesa o invitata, lettura dati | Nessun accesso | Server: legge tutto | L | Accesso indebito | P0 | Invariato (gestito a parte). SQL nel §6 |
| Sola lettura, scrittura | Niente modifiche | Interfaccia: nessun comando. Server: può scrivere su `bot_routine`, `operatori_presenza`, `opportunity_loss_reasons`, `passaggi_chiamata` | L | Scrittura non voluta su tabelle minori | P1 | Da correggere (§6) |
| Con approvazione, proposta | Proposte, l'azienda decide | `studio_invia_richiesta`: libera, oppure descrizione commessa | L | Una sola proposta strutturata | P2 | **+ Riparto fattura sulle commesse** (§4) |
| Operativo: contabilità e IVA | Non detto | Server e interfaccia: scrive | L | Descrizione falsa | P1 | Descrizione allineata (T) |
| Operativo: banca | Non detto | Riconcilia, crea e cancella movimenti | L, E | Descrizione falsa | P1 | Descrizione allineata (T) |
| Operativo: commesse, magazzino | «Può modificare» | Rotte di modifica bloccate. Server: `orders` non scrivibile | L | Promessa non mantenuta | P1 | Descrizione: «restano da consultare» (T) |
| `permissions` (finance, documents, write_actions…) | L'azienda sceglie | Sempre il valore predefinito. Il server legge solo `requests`. `write_actions=false` non ferma niente | L, E | Interruttori finti | P1 | Invariato. Da decidere se usarli o toglierli |
| Cambio livello dopo l'invito | — | Solo revoca e nuovo invito. La funzione `update_permissions` esiste ma nessuno la chiama | L | Manca nell'interfaccia | P2 | Invariato |
| Persona in due studi, interfaccia | Una delega per studio | La più permissiva | L | Somma di diritti | P1 | **Delega dello studio attivo** (T) |
| Persona in due studi, server | Una delega per studio | Unione di tutte le deleghe | L | Somma di diritti | P1 | Invariato: serve lo studio nel contesto della richiesta |
| Stato dello studio | Lo decide la piattaforma | L'amministratore dello studio può aggiornare `status`, `contract_status`, `dpa_status` | L | Si riattiva da solo | P1 | SQL proposto (§6) |
| Registro attività | Traccia degli interventi | Lo scrive il browser o le edge function. Le scritture contabili non sono registrate | L | Si può falsificare ed è incompleto | P1 | Proposta e decisione del riparto si registrano dal server. Il resto è invariato |
| «Torna allo studio» | Torna al portale | `returnTo` preso dall'indirizzo così com'è | L | Può portare fuori dall'app | P3 | Accetta solo percorsi interni (T) |
| Approvazione della propria proposta | Vietata | Server: vietata | L | — | — | Invariato, vale anche per il riparto |

## 3. I quattro chiarimenti richiesti

1. **`permissions`.**
   - L'azienda non lo configura: l'invito manda sempre il valore predefinito, cioè tutto vero tranne `write_actions`.
   - Il server ne legge una sola chiave, `requests`, e solo per `accountant_company_requests`.
   - Quindi oggi decide tutto `access_mode`.
2. **«Operativo».** Vedi la matrice: la descrizione ora dice
   > «Registra in contabilità e IVA, riconcilia la banca, modifica clienti e ticket. Commesse e magazzino restano da consultare.»
3. **Più studi.**
   - Interfaccia: corretta.
   - Server: rimane l'unione delle deleghe. Una correzione vera richiede che ogni richiesta porti lo studio attivo, per esempio con un claim nel JWT o un parametro delle RPC: è un lavoro a parte.
   - Oggi riguarda 0 utenti.
4. **Proposta accettata o modifica eseguita.**
   - `commessa_descrizione` si applica nella stessa operazione dell'approvazione.
   - `proposta` libera viene solo segnata come approvata.
   - Ora lo storico lo dice: «Approvata e applicata» oppure «Approvata, da eseguire».
   - Ricostruzione sulle richieste esistenti: in produzione **non ce ne sono** (0 righe, E).

## 4. Lotto 1: il riparto 6.000/4.000 € (caso di collaudo)

| Passo | Cosa c'è | Stato |
|---|---|---|
| Lo studio sceglie il cliente e la fattura ricevuta, vede il riparto di oggi e scrive le quote | `PropostaRipartoStudio`, RPC `studio_fatture_da_ripartire` | Interfaccia provata con dati inventati. SQL proposto |
| Controlli prima di inviare: somma ≤ imponibile, nessun doppione, importi > 0, la proposta non può essere uguale al riparto di oggi | `controllaRiparto` | T |
| Prima e dopo, commessa per commessa; fattura e debito verso il fornitore invariati | `RipartoProposto`, `confrontaRiparto` | T, provato a schermo su computer e telefono |
| Invio: una sola proposta in attesa per fattura; la fattura collegata a un ordine d'acquisto o con quota a magazzino si rifiuta e il motivo si vede | `studio_proponi_riparto` | SQL proposto, non eseguito |
| Approvazione: ricontrolla la delega e che la fattura sia ancora dell'azienda; vieta l'auto-approvazione; se il riparto è cambiato dopo la proposta si ferma | ramo `fattura_riparto` in `studio_decidi_richiesta` | SQL proposto, non eseguito |
| Applicazione una volta sola, con la funzione dell'azienda (`fattura_collega_commesse`): il riparto si scrive, non si somma. Il doppio clic trova la richiesta già decisa | stesso ramo | SQL proposto, non eseguito |
| Storico: «Approvata e applicata» con data; registro dello studio con chi ha proposto e chi ha deciso | `esitoRichiesta`, `accountant_audit_log` dal server | T, a parte il registro (SQL) |

**Implementato e verificato:**
- la logica dei controlli e del confronto;
- l'interfaccia dello studio, nell'anteprima con dati inventati;
- lo stato delle richieste nello storico;
- la scelta della delega con più studi;
- il «Torna allo studio» che resta dentro l'app;
- la descrizione di «Operativo».

**Implementato, da verificare:**
- le tre funzioni SQL e il ramo della decisione, che non ho eseguito per non toccare la produzione: la prova in transazione annullata è scritta in fondo a `docs/sql-proposte/20291217100000_studio_proposta_riparto.sql`;
- la coda dell'azienda con il riparto (componente provato, pagina aziendale non aperta nell'anteprima).

**Configurazione della delega, lato azienda (17/12, seguito):**
- «Cambia livello» nel menu dello studio (Persone & Accessi → Commercialista): prima non si poteva, si doveva revocare e invitare di nuovo. Usa l'azione `update_permissions` che `update-accountant-company-access` aveva già e nessuna pagina chiamava.
- Prima di salvare si vede solo ciò che cambia rispetto a oggi, con quello che si toglie in rosso; all'invito si vede tutto ciò che lo studio potrà fare col livello scelto (`FACOLTA_STUDIO`, `CosaPuoFareLoStudio`). La tabella dice quello che il codice concede davvero, non quello che `permissions` promette.
- Nella funzione: una delega revocata non si riattiva né si modifica (serve un nuovo invito); si riattiva solo una sospesa; il livello si controlla; lo studio riceve un avviso col livello prima → dopo.
- **Difetto trovato e corretto:** la funzione scriveva il registro in `actor_user_id`, `entity_type`, `entity_id`, colonne che `accountant_audit_log` non ha (ha `user_id`, `resource_type`, `resource_id`). L'insert falliva in un `try` muto: nessuna revoca, sospensione o riattivazione è mai stata registrata. Ora scrive le colonne giuste con stato e livello prima/dopo, e un errore del registro finisce nei log.
- Verificato: test della scheda (16), facoltà per livello (2 prove), anteprima con dati inventati su computer e telefono. Da verificare: la funzione vera, che parte col primo push su main.

**Cruscotto «Oggi» (17/12, seguito):**
- In cima a `/commercialista`, una riga per ogni azienda che chiede attenzione: stato (Urgente, Da verificare, Attesa impresa), perché è qui, prossima azione con il link che apre le righe giuste (scadenzario filtrato sul cliente e sul ritardo, documenti dentro l'azienda, chiusura del cliente, proposte in attesa).
- Quattro riquadri: attività scadute, documenti da verificare, periodi cambiati dopo la chiusura, proposte in attesa dell'impresa. Ognuno dice quante aziende e quante operazioni, e un clic filtra l'elenco. Ogni operazione sta in una sola categoria: nessun doppio conteggio (`aziendeOggi`, `contaOggi`, 4 prove).
- Se una lettura non risponde, il suo riquadro mostra «—» e un avviso dice cosa manca, con «Riprova»: mai uno zero falso.
- I movimenti bancari da riconciliare sono arrivati dopo: vedi il paragrafo qui sotto.
- Il riquadro «Da sistemare dai clienti» e i quattro contatori di prima sono confluiti in «Oggi».

**Portafoglio dello studio (17/12, seguito):**
- `/commercialista/clienti` ha ora, per ogni azienda: chi la segue, lo stato del mese appena finito (Da lavorare con i passi fatti, Pronto per il controllo, Chiuso, Cambiato dopo la chiusura), la priorità con il suo motivo e il link (la stessa di «Oggi»), la prossima scadenza entro 90 giorni, e le azioni «Scheda» e «Apri azienda».
- Viste pronte con quante aziende apre ciascuna: «In carico a me», «Attendo il cliente» (proposte senza risposta o invito non accettato), «Pronte per il controllo» (tutti i passi fatti, mese non ancora chiuso). Una vista che dipende da una lettura non arrivata dice «—», non zero (`portafoglioStudio.ts`, 2 prove; una prova della pagina).
- Importi a richiesta («Mostra importi»): vendite e acquisti dell'anno, imponibile delle fatture, con la nota che non sono il risultato.
- Ricerca, filtri, vista e pagina (50 per pagina) stanno nell'indirizzo; tornando dall'azienda o dalla scheda si riprende dallo stesso punto dell'elenco (provato nell'anteprima: si esce a 500 px e si rientra a 500 px).
- Non ci sono, e non si inventano: «Delega in scadenza» (le deleghe non hanno una data di fine) e «Ultima sincronizzazione» (lo studio legge i dati dell'azienda direttamente, non una copia). Se servisse la scadenza della delega, va aggiunta una colonna `expires_at` e decisa con il titolare.
- Lo stato della delega (Tutte/Attive/Inviti/Sospese) è passato da una riga di pulsanti a una tendina, per lasciare la riga alle viste.

**Movimenti bancari in «Oggi» (17/12, seguito):**
- Quinta categoria, «Movimenti da riconciliare»: per ogni azienda quanti movimenti sono ancora da lavorare, quanti hanno già una proposta pronta e la data del più vecchio. Il link apre la Tesoreria dell'azienda sulla scheda Riconciliazione. La stessa riga entra nella priorità del Portafoglio.
- La regola è quella del filtro «Riconciliazione» di Tesoreria (`bank_movimenti_workspace`, stato `work`): movimento contabilizzato dalla banca, in attesa, parziale o con proposta, non chiuso senza documento. Così il numero dello studio è quello che il commercialista ritrova dentro l'azienda.
- Serve una funzione nuova, `studio_movimenti_da_riconciliare`: proposta in `docs/sql-proposte/20291217110000_studio_movimenti_da_riconciliare.sql`, **non applicata**. Solo deleghe attive, solo conteggi e somme (mai le righe), REVOKE da PUBLIC/anon e GRANT ad authenticated; la prova in transazione annullata è in fondo al file.
- Finché la funzione non c'è, la categoria non si mostra: niente «—» fisso e niente allarme. Se la funzione c'è e non risponde, vale la regola di sempre: «—» e «Riprova».
- Sul telefono i cinque riquadri di «Oggi» sono diventati righe compatte (222 px invece di circa 330).
- Verificato: una prova unitaria, una prova della pagina (compresa la funzione assente), anteprima con dati inventati su computer e telefono. Da verificare: la funzione vera, dopo che sarà applicata, confrontando il numero con la Tesoreria di un'azienda.

**Revisione del periodo (17/12, seguito):**
- `/commercialista/chiusure` è diventata la revisione del mese (o del trimestre): per ogni cliente cinque controlli, gli stessi delle spunte di prima. Sono «Documenti del periodo», «Registrazioni», «Banca», «IVA e LIPE» e «Scadenze e F24».
- Ogni controllo ha uno stato: Da iniziare, In lavorazione, In attesa dell'impresa, Da verificare, Verificato, Non applicabile. Ha anche chi lo segue, una nota e i segnali con il link alla pagina dove si sistemano (bozze, scarti SdI, ricevute da contabilizzare, movimenti da riconciliare fino a fine periodo, LIPE, scadenze arretrate).
- «Non applicabile» va sempre motivato; «Verificato» chiede il motivo se resta qualcosa di aperto, e si fa solo a periodo finito.
- Verificano il titolare, gli amministratori o il collaboratore che segue il cliente. Gli altri vedono «Verificato» spento. Scegliendo «Da verificare», il controllo va da solo a chi segue il cliente, oppure al primo amministratore, e la pagina dice a chi.
- Alla verifica il server fotografa i numeri del controllo e registra chi e quando. Se dopo un problema cresce, una fattura entra o esce o una LIPE confermata sparisce, il controllo si mostra riaperto con la causa («fatture emesse 15 → 16») e torna «da verificare». I miglioramenti non riaprono niente. Le scadenze arretrate si mostrano ma non si fotografano: vengono dallo scadenzario, che si compone nel browser.
- Un solo sollecito per impresa: un testo con tutto ciò che lo studio aspetta da lei in quel periodo, prima la nota a parole e poi i numeri. Si copia, oppure si seleziona a mano se il browser non concede gli appunti, e si segna «inviato». La pagina mostra la data dell'ultimo.
- La verifica dello studio resta distinta dalla chiusura contabile. La pagina mostra a parte se l'azienda ha chiuso il mese IVA nel gestionale, e chiudere la revisione non blocca niente. Chiudere con controlli non conclusi o cose aperte chiede il motivo, anche sul server.
- Una spunta di prima vale «verificato», con la scritta che non si sa chi l'ha fatto né su quali numeri.
- Filtro «Controlli»: assegnati a me, da verificare, in attesa dell'impresa, riaperti.
- Il Portafoglio e il riquadro del cruscotto contano ormai i controlli conclusi su cinque. «Pronte per il controllo» prende anche chi ha un controllo da verificare; «Attendo il cliente» prende anche chi ha un controllo in attesa dell'impresa. Il riquadro del cruscotto conta i controlli da verificare e quelli in attesa, con il link già filtrato.
- SQL: `docs/sql-proposte/20291217120000_studio_revisione_mese.sql`, **non applicato**. Contiene:
  - la tabella `studio_revisione_controlli`, chiusa a tutti;
  - `studio_revisione_controlli`, `studio_salva_controllo` (versione ottimistica, ruolo, periodo finito, motivo, fotografia, spunte della chiusura riallineate) e `studio_revisione_sollecitata`;
  - `studio_salva_chiusura`, ridefinita con il controllo sui controlli non conclusi.
  Tutte hanno REVOKE da PUBLIC/anon e GRANT ad authenticated; la prova è in fondo al file. `studio_movimenti_da_riconciliare` accetta ora una data di fine facoltativa.
- Finché le funzioni non ci sono, la pagina mostra le spunte di prima come verificati, con i cambi di stato spenti e una riga che lo dice.
- Verificato:
  - 6 prove unitarie e 5 della pagina: chiusura col motivo, verifica di chi segue il cliente, collaboratore che passa la verifica, riapertura col filtro, sollecito;
  - la prova del Portafoglio aggiornata;
  - anteprima con dati inventati su computer (1440) e telefono (375, nessuno scorrimento laterale).
- Da verificare: le funzioni vere, una volta applicate, con un insert vero in transazione annullata, impersonando un collaboratore che non segue il cliente (deve ricevere 42501 su «verificato»).

**Controlli dell'incarico per cliente (17/12, seguito):**
- Nella scheda del cliente, «Controlli dell'incarico»: i cinque controlli della revisione, ognuno con una casella. Togliendone uno si scrive il motivo una volta sola («Forfettario senza dipendenti: gli F24 li prepara il consulente del lavoro»), e da lì vale «non applicabile» in ogni revisione del cliente, con chi l'ha deciso e quando.
- Lo decidono titolare e amministratori, perché è un accordo con il cliente; gli altri lo leggono con le caselle spente. Il server lo ripete (42501).
- Precedenza: lo stato scelto nel periodo, poi il perimetro, poi la spunta di prima. Se in un mese un controllo fuori incarico va lavorato lo stesso, gli si dà uno stato in quel periodo e la pagina lo dice.
- Conta come concluso nella revisione, nel Portafoglio, nel cruscotto e nella chiusura (anche sul server: `studio_salva_chiusura` non lo conta fra i non conclusi).
- SQL nello stesso file della revisione (`20291217120000`): tabella `studio_cliente_controlli_esclusi`, `studio_perimetro_clienti`, `studio_perimetro_cliente`, con REVOKE da PUBLIC/anon e GRANT ad authenticated. **Non applicato.**
- Verificato: una prova unitaria della precedenza, due prove della pagina (il titolare toglie la banca col motivo e la revisione la mostra non applicabile; un collaboratore legge ma non cambia), anteprima con dati inventati.
- Da verificare: le funzioni vere dopo l'applicazione, con un collaboratore che deve ricevere 42501.

**Report per il titolare (17/12, seguito):**
- `/commercialista/report?cliente=…&periodo=…` (menu Clienti → «Report al titolare», e dalla scheda del cliente). È una pagina da stampare o salvare in PDF, per un cliente e un mese o trimestre.
- In testa ci sono:
  - lo studio, con il logo solo se configurato (`brand_logo_url`);
  - il cliente e il periodo;
  - «Dati letti il …» e la copertura dei dati: controlli conclusi su cinque, controlli riaperti, fatture ricevute da contabilizzare, revisione chiusa o no. Il riepilogo è «Completi» o «Da completare».
- Numeri:
  - Fatturato e acquisti: imponibile con le note di credito sottratte, confrontato con lo stesso periodo dell'anno prima. L'IVA e il totale dei documenti stanno a parte. Si usano le stesse regole di `studio_cliente_andamento` (data del documento; bozze, scarti e annullate esclusi), senza formule nuove.
  - Una variazione su base zero è «non calcolabile».
  - Crediti e debiti scaduti per fascia di ritardo (fino a 30, 31-60, 61-90, oltre 90 giorni), sul residuo aperto alla data di oggi.
  - Ogni numero ha il suo link «Fonte» alla pagina dell'azienda, e c'è un «Dettaglio per mese».
- Non ci sono, e la pagina lo dice: incassi e pagamenti del periodo, liquidità con la previsione a 30/60/90 giorni, margini delle commesse e scostamenti dal budget. Lo studio non li legge da qui; i link portano a Tesoreria e Controllo di gestione. Per aggiungerli servono funzioni dello studio che riusino le definizioni canoniche del gestionale (`bank_*`, `cg_*`), non formule locali. La «prova numerica» del §8 (margine di commessa) va fatta lì.
- Le tre criticità:
  - La pagina le propone dai numeri, dalla più grave: crediti scaduti (pesano di più quelli oltre 90 giorni), documenti attesi dall'impresa, fatturato in calo del 20% o più, acquisti oltre il fatturato, fatture da contabilizzare, movimenti bancari da abbinare.
  - Ognuna ha il motivo in cifre, un'azione, chi se ne occupa (l'impresa, lo studio o un collega) ed entro quando.
  - Lo studio le riscrive, le toglie o ne aggiunge una scritta a mano; al massimo tre.
  - Ciò che non è stato letto non diventa una criticità né uno zero.
- Il commento dello studio, «Salva bozza» (con controllo della revisione, 40001 se un collega ha salvato nel frattempo) e «Segna come consegnato». Una modifica dopo la consegna riporta il report in bozza.
- I numeri non si salvano: si rileggono ogni volta, così il report non diventa una copia vecchia.
- Il lettore vede il report senza comandi.
- Finché le funzioni nuove non ci sono, il report si prepara e si stampa senza salvarlo, e gli scaduti mostrano solo il totale («senza fasce di ritardo»).
- SQL: `docs/sql-proposte/20291217130000_studio_report_titolare.sql`, **non applicato**. Contiene:
  - la tabella `studio_report`, chiusa a tutti;
  - `studio_report_cliente`, `studio_report_salva` (al massimo tre criticità, titolo e motivo obbligatori, responsabile valido nello studio) e `studio_report_consegnato`;
  - `studio_cliente_scaduti_fasce`.
  Tutte hanno REVOKE da PUBLIC/anon e GRANT ad authenticated; la prova è in testa al file.
- Verificato:
  - 7 prove della logica (trimestre e anno prima, non calcolabile, fasce, copertura, ordine delle criticità, niente criticità da dati non letti);
  - 3 prove della pagina (proposte e salvataggio con gli argomenti esatti, consegna alla revisione e motivo obbligatorio, lettore e funzioni assenti);
  - anteprima con dati inventati su computer (salvataggio e consegna) e telefono (375 px, nessuno scorrimento laterale).
- Da verificare: le funzioni vere dopo l'applicazione.
- Stampa su A4 (18/12): provata attivando le regole `@media print` nell'anteprima, alla larghezza utile del foglio (190 mm). L'intestazione del report (studio, azienda, periodo, data di lettura) spariva: la regola globale di `src/index.css` nasconde ogni `<header>`. Ora ha `print:!flex`, e la guardia `src/test/logic/studioStampa.test.ts` pretende che ogni `header`, `aside` e `nav` dello studio dica cosa fare in stampa. Il report sta su un foglio, senza scorrimento laterale. Nella revisione e negli altri elenchi la fila dei gruppi stampa solo il gruppo scelto, come titolo.
- Non fatto: la condivisione dentro l'app con l'impresa. Servono una pagina nel gestionale del cliente che mostri il report consegnato e il controllo dei diritti di chi lo apre (titolare o chi ha i permessi su contabilità). Oggi lo studio lo stampa o lo salva in PDF e lo manda lui.

### Team: carico, sostituzioni, passaggio del lavoro (17/12, seguito)

Pagina Team, sezione «Lavoro e sostituzioni» (`src/components/accountant/area/CaricoTeam.tsx`).

- **Carico per persona:** clienti seguiti, attività aperte (quelle in ritardo in rosso) e controlli della revisione non conclusi del mese scorso. Se il carico non si legge compare «—», mai zero.
- **Sostituzione temporanea:** chi, dal, al, motivo.
  - Nei giorni scelti chi sostituisce trova i clienti dell'assente fra «i miei» in tutte le pagine dello studio: Oggi, Quadro, Clienti, Scadenze, Revisione, Esportazioni. Lo fa `seguitoDa`, che ora accetta un elenco.
  - Può verificare i controlli di quei clienti (`puoVerificare`).
  - Quando serve un verificatore, viene proposto il sostituto (`verificatoreIdoneo`).
  - Non si sposta niente: alla fine torna tutto com'era.
  - Lato server `private.studio_segue_cliente` vale per il responsabile e per il suo sostituto di oggi. Il file della revisione (`20291217120000`) ora la usa nella verifica.
  - Le sostituzioni non possono sovrapporsi né fare catena (chi è assente non sostituisce; chi sostituisce non è assente), e durano al massimo 366 giorni. Si annullano dall'elenco.
- **Passa il lavoro:** a chi (va scelto: anche «Nessuno» è una scelta esplicita), con caselle per clienti, attività aperte e controlli non conclusi. Il messaggio dice quanti elementi sono passati.
- **Disattiva:**
  - passa tutto a chi si sceglie, chiude le sostituzioni della persona e mette la sua appartenenza allo studio in `suspended`;
  - nessuno disattiva sé stesso né il titolare, e un amministratore non disattiva un altro amministratore;
  - per riattivare la persona serve un nuovo invito.
- I comandi sono solo per titolare e amministratori; collaboratori e lettori vedono il carico senza comandi. Il server ricontrolla tutto (`studio_solo_responsabili`, `studio_verifica_collega`).
- Finché le funzioni nuove non ci sono, la sezione lo dice e non mostra né comandi né numeri.
- SQL: `docs/sql-proposte/20291217140000_studio_team_sostituzioni.sql`, **non applicato**. Contiene:
  - la tabella `studio_sostituzioni`, chiusa a tutti;
  - `studio_colleghi` ridefinita: in più `sostituisce`, `sostituito_da`, `assente_al`, quindi DROP e CREATE perché cambia il tipo restituito;
  - `studio_sostituzioni`, `studio_crea_sostituzione`, `studio_annulla_sostituzione`;
  - `studio_carico_colleghi`, `studio_passa_lavoro`, `studio_disattiva_collega`.
  Tutte hanno REVOKE da PUBLIC/anon e GRANT ad authenticated; la prova è in testa al file.
- Verificato:
  - 4 prove della logica («i miei» con il sostituito, verifica del sostituto, filtro dei controlli, chi può disattivare chi);
  - 4 prove della sezione (carico e sostituzione, passaggio con gli argomenti esatti e pulsante spento finché non si sceglie, disattivazione verso «nessuno», creazione della sostituzione, collaboratore senza comandi, funzioni assenti);
  - le 122 prove dello studio esistenti, tutte verdi;
  - anteprima con dati inventati su computer (passaggio da Marco a Luca: 2 clienti, 1 attività, 1 controllo) e telefono (375 px, nessuno scorrimento laterale).
- Collega sospeso (18/12):
  - provato sull'SQL vero in un database isolato (`src/test/security/studioTeamSostituzioni.test.ts`, 10 prove). Dopo «Disattiva», ogni funzione dello studio gli risponde «Accesso negato», lui sparisce dal team, il suo lavoro aperto passa all'altro e le sue sostituzioni si chiudono;
  - in produzione, letto senza modificare niente: `user_can_read_accountant_company` e `is_accountant_firm_member` accettano solo membri `active`, e nessuna regola o funzione legge `accountant_firm_members` senza guardare lo stato;
  - nel browser, `useAccountantFirm` e `AuthContext` cercano solo membri attivi: chi è sospeso non trova più lo studio.
  Il difetto noto di `user_can_read_accountant_company` riguarda le deleghe dell'azienda (invitate o sospese), non i membri dello studio.
- Stampa del team: comandi e modulo d'invito non escono sul foglio; resta l'elenco con carico e sostituzioni.
- Da verificare dopo l'applicazione: le funzioni vere.

### Note interne e messaggi con l'impresa (18/12)

Prima la scheda cliente aveva una sola «Nota dello studio». Non diceva chi la legge, e niente permetteva di scrivere all'impresa. Adesso le due cose sono separate:
- **Nota interna** (scheda cliente): resta `studio_clienti.nota` e dichiara «Solo per lo studio: l'impresa non la vede». Lo stesso vale per le note delle attività e per i motivi della revisione. Nessuna funzione del lato impresa le legge, e una prova lo controlla.
- **Messaggi con l'impresa** (scheda cliente, sezione `#messaggi`):
  - conversazione con autore, ora e «letto / non ancora letto»;
  - aprire la scheda segna letti i messaggi dell'impresa;
  - scrive solo chi nello studio può operare; il lettore consulta e basta.
- **«Oggi»**: categoria nuova «Messaggi dell'impresa», con l'inizio dell'ultimo messaggio e il collegamento «Leggi e rispondi», che porta alla sezione dopo che la scheda ha finito di caricarsi.
- **Lato impresa** (Impostazioni → Persone → Commercialista, solo per l'amministratore, in otto lingue), per ogni studio con delega attiva:
  - il nome dello studio e il livello;
  - le persone dello studio, con «Ti segue» (il responsabile, o il sostituto di oggi) e «Può operare» oppure «Consulta e basta»;
  - la conversazione, con i messaggi da leggere.
  Il database ricontrolla con `e_amministratore_di`: un dipendente, un utente bloccato o un commercialista ricevono un rifiuto.
- Finché le funzioni non ci sono: la sezione dello studio lo dice; dal lato impresa non compare niente; «Oggi» non mostra la categoria.
- SQL: `docs/sql-proposte/20291218100000_studio_messaggi_impresa.sql`, **non applicato**. Contiene:
  - la tabella `studio_messaggi`, chiusa a tutti;
  - quattro funzioni dello studio: `studio_messaggi_cliente`, `studio_scrivi_messaggio`, `studio_messaggi_letti`, `studio_messaggi_da_leggere`;
  - quattro dell'impresa: `azienda_studi`, `azienda_messaggi_studio`, `azienda_scrivi_allo_studio`, `azienda_messaggi_letti`.
  Tutte hanno REVOKE da PUBLIC/anon e GRANT ad authenticated, e accettano solo deleghe e studi attivi.
- Verificato:
  - 8 prove sull'SQL vero in un database isolato (`src/test/security/studioMessaggiImpresa.test.ts`): conversazione e letture; il lettore; messaggi vuoti o troppo lunghi; chi può leggere dal lato impresa; delega non attiva; tabella illeggibile; anon; «chi opera», che non riporta mai la nota interna;
  - 5 prove dell'interfaccia (`src/test/ui/studioMessaggiImpresa.test.tsx`);
  - le 187 prove dello studio, tutte verdi, compresa quella della lingua;
  - anteprima su computer e telefono (375 px, nessuno scorrimento laterale).
- Da verificare dopo l'applicazione: le funzioni vere, e il pannello dell'impresa nel gestionale (l'anteprima non ha le impostazioni dell'azienda).

### Come entrano i clienti: i tre percorsi e il cambio di studio (18/12)

Prima:
- l'invito dall'impresa funzionava, ma lo studio non sceglieva il referente quando accettava;
- lo studio non poteva chiedere di collegare un'impresa già cliente;
- `create-accountant-company` aveva cinque difetti:
  - un nuovo tentativo creava una seconda azienda;
  - una partita IVA già usata produceva un doppione;
  - se il collegamento allo studio falliva, l'azienda restava senza nessuno;
  - un invito non partito spariva senza traccia;
  - la delega operativa piena non la confermava mai il titolare.

1. **L'impresa invita lo studio.** Il flusso resta quello di prima. Appena lo studio accetta dalla posta, compare «Chi segue i clienti appena accettati»: titolare e amministratori assegnano il referente, gli altri non vedono la scelta. Il referente lo vede anche l'impresa (sezione dei messaggi).
2. **Lo studio chiede il collegamento** (elenco clienti → «Clienti in arrivo», per partita IVA):
   - la risposta è la stessa che l'impresa esista o no;
   - un rifiuto resta «in attesa» fino alla scadenza (30 giorni), poi diventa «scaduta», come una richiesta che nessuno ha visto;
   - una sola richiesta aperta per partita IVA, al massimo 20 al giorno per studio;
   - la richiesta la vede ogni azienda con quella partita IVA: in produzione una partita IVA è già usata da due aziende. Il collegamento va a chi accetta;
   - l'amministratore dell'impresa sceglie il livello e accetta, oppure rifiuta.
3. **Lo studio crea l'azienda** (`supabase/functions/create-accountant-company/creaAzienda.ts`):
   - la finestra tiene la stessa chiave a ogni tentativo, quindi ripremere «Crea» ritrova l'azienda e rifà solo l'invito che non era partito;
   - una partita IVA già in uso non crea niente. Se l'impresa è già cliente dello studio, la risposta lo dice; altrimenti nasce una richiesta di collegamento. Resta noto allo studio solo che quella partita IVA non si può usare per un'azienda nuova;
   - se il collegamento allo studio fallisce, l'azienda si ritira;
   - l'invito ha un esito: consegnato, titolare già registrato, senza email, non partito (col motivo), email di un'altra azienda. Un utente di un'altra azienda non viene mai strappato;
   - «Clienti in arrivo» mostra le quattro fasi separate (azienda creata, invito, titolare attivo, delega confermata), con «Rifai l'invito»;
   - al primo accesso il titolare trova «Studi che aspettano una tua decisione»: conferma la delega scegliendo il livello, oppure la revoca dall'elenco.
   - Senza la proposta SQL la funzione crea come prima: la chiave si ritrova nell'audit dello studio.
   - Resta da decidere: il settore dell'azienda nasce fisso a «serramenti», come prima.
4. **Cambio di studio.**
   - I dati dello studio (clienti, attività, revisione, note, messaggi) sono legati allo studio: quello entrante non li vede, e le note non passano.
   - Con la delega revocata, le attività del vecchio studio restano ferme e invisibili. Il nuovo studio entra con una delega nuova, per invito o richiesta.
   - Un difetto trovato in produzione: `studio_decidi_richiesta` non guarda lo stato della delega, quindi l'impresa poteva approvare la proposta di uno studio revocato. Con la proposta, un trigger fa scadere le proposte in attesa quando la delega smette di essere attiva (al 18/12 i casi aperti erano zero).

- SQL: `docs/sql-proposte/20291218110000_studio_percorsi_ingresso.sql`, **non applicato**. Contiene:
  - le tabelle `studio_richieste_collegamento` e `studio_prese_in_carico`, chiuse a tutti;
  - otto funzioni, tutte con REVOKE da PUBLIC/anon e GRANT ad authenticated:
    - per lo studio: `studio_chiedi_collegamento`, `studio_richieste_collegamento`, `studio_annulla_collegamento`, `studio_prese_in_carico`;
    - per l'impresa: `azienda_richieste_studio`, `azienda_rispondi_studio`, `azienda_deleghe_da_confermare`, `azienda_conferma_delega`;
  - il trigger sulla delega.
- Verificato:
  - 8 prove sull'SQL vero (`src/test/security/studioPercorsiIngresso.test.ts`);
  - 8 prove della creazione sul database finto (`src/test/security/creaAziendaStudio.test.ts`). La prova a vuoto, togliendo chiave e ritiro, fallisce dove deve;
  - 5 prove dell'interfaccia (`src/test/ui/studioPercorsiIngresso.test.tsx`);
  - le 220 prove dello studio e le prove delle impostazioni;
  - anteprima su computer e telefono.
- Rossi preesistenti, non toccati: `dizionariComeJson` (esAR, esPE) e `impostazioniAffidabili`, che conta 47 voci di menu invece di 45.
- Da verificare dopo l'applicazione:
  - le funzioni vere;
  - l'invio reale dell'invito;
  - il pannello dell'impresa nel gestionale.

### Il sollecito parte dentro l'app (18/12)

Prima il sollecito della revisione usciva dall'app solo per copia e incolla, quindi la risposta dell'impresa finiva fuori, nell'email o al telefono.
- Ora «Manda all'impresa» lo scrive come messaggio. L'impresa lo trova in Impostazioni → Commercialista, la risposta torna nella scheda del cliente e nel cruscotto Oggi («Messaggi dell'impresa»), e il sollecito risulta segnato.
- Lo stesso testo già mandato e non ancora letto non si rimanda: il pulsante si spegne e la pagina dice quando è partito (master prompt: «evitare duplicati»).
- «Copia» e «Segna come inviato» restano per chi lo manda per email o al telefono.
- Senza la proposta `20291218100000` il pulsante non compare.
- Verificato:
  - una prova della pagina (`src/test/ui/areaStudioPagine.test.tsx`), che diventa rossa togliendo il blocco del doppione;
  - anteprima.

**Solo proposto:**
- la configurazione delle deleghe per area (le sette caselle di `permissions`: oggi il database non le applica, quindi offrirle sarebbe promettere un controllo che non c'è);
- l'applicazione di `studio_movimenti_da_riconciliare` e di `studio_revisione_mese`, e la scadenza delle deleghe;
- nella revisione: lo storico di ogni cambio di stato, i costi senza commessa e i riparti incompleti (controllo di gestione);
- nel report per il titolare: incassi, liquidità e margini (servono letture dello studio sulle definizioni canoniche) e la consegna dentro l'app all'impresa;
- il programma partner;
- il pilota.

### Revisione indipendente del 18/12: cosa era vero e cosa è cambiato

Ogni voce del revisore è stata prima verificata nel codice o nel database (sola lettura).

**Vere e corrette**
- `create-accountant-company`: il registro scriveva colonne inesistenti (`actor_user_id`, `entity_*`) e non registrava
  niente; un utente esistente veniva agganciato all'azienda senza consenso e col nome sovrascritto; lo studio non era
  verificato (sospeso, utente bloccato, studio «a caso» fra due); il 409 rivelava se la partita IVA era sulla piattaforma
  e la richiesta saltava il tetto di 20 al giorno. Ora: colonne vere, nessun aggancio senza consenso, studio scelto e
  verificato, risposta neutra con richiesta di collegamento (che passa dal tetto: 54000 → 429), settore scelto.
- Lettura dello studio con deleghe invitate o sospese, e senza guardare lo stato dello studio
  (`user_can_read_accountant_company`, `user_can_write_accountant_company`, `can_accountant_access_company`,
  `private.studio_aziende_delegate`): proposta `20291218140000`.
- `accountant_firms`: lo studio poteva cambiarsi lo stato (la REVOKE era solo un commento, e citava `address`, che non
  esiste). Una REVOKE per colonna romperebbe la pagina admin, che scrive `status` dal browser: trigger.
- `studio_salva_controllo`: «non applicabile» e la riapertura di un controllo verificato erano di chiunque.
- Richieste degli studi: l'impresa ora vede ragione sociale, P.IVA ed email; «Accetta» chiede conferma dicendo cosa vedrà
  lo studio; dopo un rifiuto lo stesso studio non ripropone fino alla scadenza.
- Registro: esportazioni, accettazione/rifiuto e conferma della delega.
- Backup: il lavoro dello studio (tranne i messaggi con l'impresa) fuori dal backup dell'azienda.
- Scadenzario: le scadenze scritte e aperte sparivano dopo 45 giorni; le feste nazionali non spostavano le date; la chiave
  sulla data confondeva due adempimenti dello stesso giorno (e si sarebbe rotta spostando le date). Ora chiave sul periodo,
  con le chiavi vecchie ancora riconosciute.
- Letture oltre 1000 righe troncate in silenzio: ora a pagine. `erroreStudio` spiega il 54000.
- Colleghi disattivati: si riattivano dal Team (proposta `20291218150000`). «Letto» sui messaggi solo da chi segue il
  cliente o da titolari e amministratori; campanella dell'altra parte a ogni messaggio.
- Adempimenti dell'anno per cliente (ritenute, CU, dichiarazione IVA, 770, INAIL, INPS fissi, imposte, diritto camerale,
  bilancio) dallo Scadenzario, senza doppioni.

**Non vere, o vere solo in parte**
- La «gemella» `private.commercial_rls_rpc_1269385` esiste in produzione ma nessuno la chiama: codice morto, non un rischio.
- Correzione di una mia affermazione precedente: `studio_decidi_richiesta` la delega la controlla, ma solo per i tipi
  `proposta` e `commessa_descrizione` (la proposta `20291217100000` aggiunge `fattura_riparto`).

**Restano da fare**
- Il collegamento di un utente che ha già un account (serve un flusso di consenso: oggi non si collega e lo si dice).
- Richiesta di documenti all'impresa con voci da spuntare; nello stesso zip prima nota, giornale, mastrini, LIPE e F24;
  data di fine della delega (non c'è la colonna: serve schema e controllo nelle funzioni di lettura).
- Le notifiche all'impresa vanno ai suoi amministratori principali, non a chi è amministratore tramite
  `multi_company_access`.

## 5. File di questo lotto

- `src/lib/commercialista/ripartoProposta.ts`: logica pura del riparto ed esito delle richieste.
- `src/components/accountant/PropostaRipartoStudio.tsx`, `RipartoProposto.tsx`: proposta e confronto.
- `src/hooks/accountant/useAccountantChangeRequests.ts`: `useFattureDaRipartire`, `useProponiRiparto`.
- `src/pages/accountant/AccountantRequests.tsx`: scelta «Riparto di una fattura» o «Altra modifica», ed esito vero nello storico.
- `src/components/accountant/RichiestaStudioDettagli.tsx`, `src/components/settings/AccountantChangeRequestsQueue.tsx`: il riparto nella coda dell'azienda (due frasi nuove nelle otto lingue).
- `src/hooks/accountant/useAccountantPortalData.ts`, `src/lib/commercialista/livelliAccesso.ts`: delega dello studio attivo, descrizione di «Operativo».
- `src/lib/commercialistaImpersonation.ts`, `src/components/layouts/CompanyLayout.tsx`: `rientroAlloStudio`.
- `docs/sql-proposte/20291217100000_studio_proposta_riparto.sql`.
- Riusati senza modifiche: `fattura_collega_commesse` (corpo `private.commercial_raw_rpc_1093546`), `studio_decidi_richiesta`, `can_manage_company_people`, `accountant_change_requests`.

## 6. SQL da applicare (in ordine, ognuno con la sua prova)

Tutto in `docs/sql-proposte/`, nessuno applicato. Ognuno con `apply_migration` e il riallineamento della versione
(CLAUDE.md), fuori orario per quelli che toccano funzioni usate dalle regole.

1. `20291216180000_area_studio_commercialista.sql`
2. `20291216190000_studio_contabilita_e_iva.sql`
3. `20291216200000_studio_prima_nota_e_importate.sql`
4. `20291216205000_studio_scadenze_costi_e_file.sql`
5. `20291217100000_studio_proposta_riparto.sql` (la restrizione commentata di `accountant_firms` NON va attivata: la sostituisce il trigger della 12)
6. `20291217110000_studio_movimenti_da_riconciliare.sql`
7. `20291217120000_studio_revisione_mese.sql`
8. `20291217130000_studio_report_titolare.sql`
9. `20291217140000_studio_team_sostituzioni.sql`
10. `20291218100000_studio_messaggi_impresa.sql`
11. `20291218110000_studio_percorsi_ingresso.sql`
12. `20291218140000_studio_sicurezza_regole.sql`: lettura e scrittura con delega e studio attivi, trigger su `accountant_firms`, controlli conclusi, registro delle esportazioni, backup. Prova: `studioSicurezzaRegole.test.ts`.
13. `20291218150000_studio_team_e_messaggi.sql`: riattivazione, «letto», campanella. Prova: `studioTeamMessaggi.test.ts`.

Dopo la 12, la funzione `create-accountant-company` (che chiama `studio_chiedi_collegamento` della 11) va pubblicata con un
push su `main`: prima di quel push la 11 deve essere applicata, altrimenti la P.IVA già presente risponde 409 senza richiesta.

Restano aperti, dall'audit iniziale:
- Le quattro tabelle scrivibili con «Solo lettura»: nelle loro regole `ALL`, separare la scrittura dalla lettura e richiedere per la scrittura un accesso aziendale vero o `user_can_write_accountant_company`. Da scrivere e provare con un insert vero, impersonando lo studio.
- Registro attività dal server: un trigger AFTER sulle tabelle scrivibili dallo studio, e togliere l'INSERT ad `authenticated`.
