# WhatsApp Locale sul Mac

Questo host esegue i core di produzione `companyOpenWaHandler`, webhook, coda,
riconciliazione e retention con PostgreSQL PGlite persistente. Le otto migrazioni
reali vengono applicate una sola volta, con hash e transazione. Non è la demo
simulata sulla porta 5191.

## Servizi

- App ufficiale: http://127.0.0.1:5192/azienda/whatsapp-locale?tab=numeri
- API locale: `127.0.0.1:8799`; health `/health`.
- Gateway OpenWA reale, Baileys: `127.0.0.1:2785`.
- Aziende abilitate esclusivamente nel DB locale: Solaria Edilizia
  `3f52a5ed-0b4f-4f8f-8b92-a13f3361e474` e Demo Azienda 2
  `d2000000-0000-4000-a000-000000000002`, una sessione ciascuna.

L'accesso usa il JWT dell'account già aperto, verificato da Supabase. Identità,
permessi, stato azienda e contatti CRM si leggono attraverso le RLS dell'utente.
Il trasporto backend rifiuta le scritture hosted; l'unico POST remoto ammesso è
la RPC di sola lettura `has_permission_for_company`. Per verificare le opposizioni
prima di inviare è richiesta visibilità CRM completa, senza restrizioni sulle
sole schede assegnate. Non viene usata una chiave service-role.

Tutti i nuovi dati WhatsApp, le opposizioni STOP e gli allegati restano nel DB e
filesystem locali. Il resto dell'app mantiene la sua configurazione originale:
questo ambiente non è una copia integrale del gestionale o del CRM hosted.
Gli invii manuali effettuati dall'utente, dopo la scansione del QR, sono reali.

## Riavvio dei servizi già preparati

Da questa checkout, in tre terminali:

```sh
npm run dev:company-openwa-local:api
npm run dev:company-openwa-local:gateway
npm run dev:company-openwa-local:app
```

Il gateway è il checkout ufficiale `rmyndharis/openwa` v0.34.0, commit
`24816d8b74657d95741015aab1489cceb8c906ce`, compilato in
`work/local-openwa-gateway`. Il suo lock è conservato; nessun Docker o Chromium
è necessario. La dashboard upstream non è servita: si usa l'app EiC.
Il launcher Vite legge soltanto le due variabili pubbliche già preparate in
`work/completion-build/.env.public`. Non cambiare il progetto hosted.

Stato privato in `work/company-openwa-local-data` e nelle directory `data`
del gateway: non cancellare e non condividere. Contengono le chiavi dei
collegamenti dei telefoni e il DB di prova. Directory 0700, segreti 0600;
file ignorati da Git. Nessun token utente viene persistito dal backend locale.
Fermare i servizi con Ctrl+C chiude i processi senza eliminare gli abbinamenti.

## Prova

Nell'azienda scelta aprire Comunicazione → WhatsApp Locale → Numero e
collegamento → Collega WhatsApp. Scansionare il QR dal telefono con WhatsApp →
Dispositivi collegati. Ripetere nell'altra azienda con un altro numero.
Lo stato «Connesso» deve comparire prima di provare un messaggio al proprio
telefono di test. Non è stato inviato alcun messaggio automaticamente durante
la preparazione. Non sono stati modificati i canali WhatsApp di produzione.

## Confini della prova

Coda locale ogni 10s, riconciliazione ogni 30s e manutenzione ogni 60s.
JWT e stato azienda vengono ricontrollati; servono pagine aziendali aperte e
contesti verificati negli ultimi 60s. Senza contesto recente i callback
rispondono retry e i job rimangono in attesa. Se due aziende hanno job pronti,
tenere aperte le rispettive sessioni: il claim globale si ferma se manca uno
degli autori. Nessun token o ruolo viene inventato per un worker.

La pagina `/azienda/automazioni`, in questa modalità locale, permette di creare
bozze, attivare/disattivare sequenze WhatsApp Locale e avviarle manualmente su
un contatto oppure sul trigger di messaggio Locale ricevuto. Sono supportate
sequenze lineari trigger → invio testo/foto/PDF → attesa risposta: le altre
azioni non vengono simulate o trasformate. Un passo di invio procede solo dopo
il job confermato inviato. L’attesa è vincolata allo stesso provider, azienda,
numero e contatto; le risposte immediate vengono conservate. STOP blocca nuovi
invii e chiude le attese. Riprocessare lo stesso evento non reinvia il messaggio.
I flussi cloud esistenti sono mostrati separatamente in sola lettura; i loro
trigger non vengono trasferiti sul Mac. Meta continua a usare le sue azioni e
le sue credenziali, senza conversioni automatiche o fallback.

Le risposte sono visibili in Chat → Conversazioni, filtro WhatsApp Locale,
oppure nella pagina WhatsApp Locale → Conversazioni. Il collegamento diretto è
`/azienda/chat?tab=conversazioni&provider=openwa`. La chat Team resta distinta.

Il test non prova le collisioni con numeri già registrati nella piattaforma hosted,
VPN/VPS o l'operatività continua con il Mac spento. Il vincolo HTTPS di
produzione resta intatto: HTTP è usato esclusivamente dalle dipendenze
iniettate del processo locale, vincolato a loopback. SSRF gateway resta attivo
con eccezione limitata a localhost/127.0.0.1 per il callback locale.
