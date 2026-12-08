# Implementazione Campo OS360 — primo incremento locale

Baseline condivisa `10d1282863a175e12f4b4d2ac625e8a4d60992b3`, branch `codex/operations-os360-audit-20261203`. Letti integralmente README, MP00–12, coordinamento, CLAUDE e piano integrato prima delle modifiche. Nessuna chiamata a dati cliente, provider AI, invio, push/deploy o DDL. Nomi modello ereditati, token/costi non esposti.

## B12: DTO informativo unico, verifica rossa→verde

Quattro nuovi test fallivano con il normalizzatore iniziale perché sicurezza, incidenti, qualità e lingua venivano cancellati. Ora `shared/campo/voiceProposal.ts` contiene il DTO e il normalizzatore puro; `src/lib/campo/voiceProposal.ts` re-esporta lo stesso contratto, il parser edge lo applica anche al JSON AI prima di creare alert/bozza. Enum e tipi sono controllati, testi/elenchi limitati; identità, ruoli, avanzamenti e approvazioni non sono accettati. Le ore assenti o fuori scala non vengono inventate.

`VoceEvidenze.tsx` mostra sicurezza/incidenti/qualità in un riquadro separato nei due ingressi vocali (RegistraGiornata e RapportinoVoceInput), senza copiarli automaticamente nella descrizione del rapportino/documento cliente e senza dichiarare conformità. Un alert registrato non è una consegna confermata. La pagina canonica continua ad applicare solo i campi che già gestiva.

Non implementati da questo incremento: ore individuali 8+6 riconciliate, nuove proposte necessità future e workflow multi-intento. B12 qui chiude il difetto di perdita dei quattro campi informativi esistenti, non tutto MP04.

## B13: riutilizzo del registratore esistente, isolamento e recupero esplicito

Nuova evidenza rispetto all'audit iniziale: **RegistraGiornata aveva già IndexedDB** (`campo-voce-in-attesa`) con chiave ordine/giorno. Non è stato creato un archivio parallelo. La versione 2 del record usa azienda effettiva + utente + ordine + giorno e verifica il contenuto prima del recupero. Le vecchie registrazioni senza proprietario verificabile rimangono nel database del browser, senza essere cancellate o attribuite automaticamente all'utente che accede.

L'originale viene salvato anche quando si registra online, prima di upload/parse: un errore non lo perde. Il ritorno online e il riavvio non avviano nuove chiamate AI; un audio recuperato richiede **Riprendi trascrizione**. In errore rimane recuperabile, senza loop di tentativi. Un errore di lettura dell'archivio impedisce di sovrascrivere una registrazione sconosciuta e offre un comando di riprova. La registrazione è disabilitata fino al controllo dell'archivio.

`useRapportinoVocale` e il wrapper del registratore usano `effectiveCompany`, non il solo `profile.company_id`. Il cambio azienda effettiva con profilo invariato rimonta il registratore, ferma il microfono, nasconde risultati precedenti e scarta risposte tardive. Un cambio contesto durante upload impedisce la successiva invocazione del parser. I controlli server esistenti restano necessari e invariati.

**Limite importante:** ricevuta server, idempotenza del record `rapportini_vocali` dopo risposta persa, lease tra dispositivi/tab e recupero assistito delle bozze legacy non sono chiusi. Il retry resta esplicito: questo incremento non certifica B13 completo né tutta la voce offline.

## B15: risultato dell'alert, senza alterare la deduplica storica

Il parser prima restituiva `safety_alert_triggered=true` sulla sola rilevazione AI, anche con RPC che rispondeva `{error}`. Ora `safetyAlert.ts` conferma `registered` solo se la RPC nativa restituisce un UUID senza errore; null/errore/throw producono `failed`, senza invio alternativo o retry automatico. `safety_alert_triggered` è coerente con questo esito e il nuovo campo facoltativo `safety_alert_status` viene validato, conservato nel draft e mostrato all'operatore. In caso di fallimento il testo richiede contatto diretto del responsabile.

La chiave storica persona/giorno/tipo resta invariata: cambiarla direttamente in audio/commessa potrebbe duplicare avvisi già esistenti. Rimane quindi il rischio noto di aggregare due incidenti distinti nello stesso giorno; serve un contratto di incidente/origine e compatibilità storica prima di modificare la deduplica. Nessun secondo alert o nuova tabella creati.

## File posseduti/modificati

- `shared/campo/voiceProposal.ts` (nuovo)
- `src/lib/campo/voiceProposal.ts`
- `src/lib/campo/voceInAttesa.ts` (nuovo)
- `src/hooks/campo/useRapportinoVocale.ts`
- `src/components/campo/RegistraGiornata.tsx`
- `src/components/campo/RapportinoVoceInput.tsx`
- `src/components/campo/VoceEvidenze.tsx` (nuovo)
- `supabase/functions/parse-rapportino-ai/index.ts`
- `supabase/functions/parse-rapportino-ai/safetyAlert.ts` (nuovo)
- `src/test/logic/campoVoiceProposal.test.ts`
- `src/test/logic/campoVoceInAttesa.test.ts` (nuovo)
- `src/test/logic/campoSafetyAlertResult.test.ts` (nuovo)
- `src/test/ui/campoVoceRecupero.test.tsx` (nuovo)
- `src/test/ui/campoVoceSessione.test.tsx` (nuovo)
- `src/test/ui/campoVoceEvidenze.test.tsx` (nuovo)
- `src/test/ui/campoVocaleWorkDay.test.tsx` (fixture Auth aggiornata con effectiveCompany, assert originali invariati)

Nessuna modifica a FineGiornataCaposquadra/fineGiornata, SQL, auth context, Attività o WhatsApp. B14 rimane aperto.

## Verifiche effettive

```sh
npx vitest run src/test/ui/campoVocaleWorkDay.test.tsx src/test/ui/campoVoceRecupero.test.tsx src/test/ui/campoVoceSessione.test.tsx src/test/ui/campoVoceEvidenze.test.tsx src/test/logic/campoVoceInAttesa.test.ts src/test/logic/campoVoiceProposal.test.ts src/test/logic/campoSafetyAlertResult.test.ts src/test/logic/campoSimulazioniOperative.test.ts src/test/ui/campoRapportinoRegole.test.tsx src/test/logic/parseRapportinoCredito.test.ts src/test/logic/dettaTesto.test.ts --maxWorkers=2
```

**11 file, 690 test PASS**, exit 0. I test sono sintetici/helper/source-contract e UI jsdom con storage/provider sostituiti; comprendono registrazione simulata online con originale presente prima del parse fallito, riapertura, nessun invio al ritorno rete, tenant effettivo con profilo invariato, risultato tardivo e errore archivio. Non prove native IndexedDB su telefono o consegna RPC/provider online.

ESLint sui 14 file frontend/shared/test coinvolti: PASS, exit 0. Il normale eslint ignora edge functions: non è indicato come loro validazione.

```sh
deno check --no-lock shared/campo/voiceProposal.ts supabase/functions/parse-rapportino-ai/safetyAlert.ts supabase/functions/parse-rapportino-ai/index.ts
```

**PASS**, exit 0, nessun aggiornamento lock. Questo è controllo TypeScript delle edge e del contratto condiviso; non build globale frontend.

Revisione indipendente in corso dal revisore del root: osservazione sullo scope effectiveCompany corretta e fixture preesistente riallineata senza indebolire gli assert. Nessuna build completa o SQL nativo aggiuntivo da questo sotto-agente.

## Handoff e rollback

Consegna al root per revisione e integrazione. B14 non avviato; B13 e B15 hanno limiti descritti sopra. Nessun DDL da integrare. Rollback dei file applicativi conserva le bozze v2 nell'archivio esistente, ma il lettore legacy non le recupera: non tornare al vecchio lettore senza valutare compatibilità. Nessun dato/avviso storico è cancellato o reinviato automaticamente.
