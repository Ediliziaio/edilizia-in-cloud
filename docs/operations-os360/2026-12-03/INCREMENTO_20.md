# Increment 20 — Alert to the next approver

Local only: no push, deploy, provider, send, or real customer data. It reuses the existing bell (`public.notifications`), the native receipts from increment 19 and the flow page. No new table, no new grant, no changes to the already-verified prepare/decide/claim/verify functions.

## How it works

With approvals in 2–3 steps, whoever's turn it is gets a single alert in the bell: **"Tocca a te approvare"**, with the flow name, "passaggio N di M" and the step name. The link opens the flow straight on **Impostazioni**, where the "Conferma questa azione" button is.

- When the request is prepared, the alert goes to the first person. After each "yes", it goes only to the next one.
- Whoever has decided sees their alert marked as read. Nothing is deleted.
- In these cases nobody else is notified: rejection, expiry, invalidated request, or an approver who has lost their permissions.
- In the flow's settings, under the steps, there's the **"Avvisa nella campanella chi deve approvare"** switch, on by default. Turning it off saves `notify_approvers:false`. Turning it back on removes the key, so flows that never touched it stay byte-for-byte identical. Like any policy change, changing it requires confirming requests already in progress again (the hash changes): the switch says so.
- No push and no WhatsApp: the `operations_approval_turn` type is not in the `trg_notifica_push` list.

## Database (candidate outside the migrations)

`sql-candidates/operations-approvals-next-notify.sql`, which requires `operations-approvals-multilevel.sql`. It has been applied only to the local network-none Postgres (as `supabase_admin`, the owner of the tables in the lab).

- **Unique partial index** `operations_approval_turn_unique` on (company, person, proposal) for `type='operations_approval_turn'`: one alert per person and request, so one per step. Insertion uses `ON CONFLICT DO NOTHING`.
- **Trigger** `operations_approval_turn_notify` AFTER INSERT/UPDATE OF `approval_steps,state` on `private.operations_approval_receipts`. It does two things:
  - it closes the reminders of anyone who is no longer up;
  - it notifies the person whose turn it is, but only if: the request is pending and not expired, the steps are valid (`operations_approval_steps_valid`), the person is still authorized (`operations_approver_allowed_single`), the proposal is still pending, and the switch isn't off.
- **Trigger** `operations_approval_turn_close` on `public.ai_action_proposals`: when a proposal leaves `pending` without touching the receipt (for example the generic `expire_old_action_proposals` job), its reminders get closed.
- Both functions are SECURITY DEFINER with `search_path=''` and `lock_timeout='2s'`, with EXECUTE revoked from anon/authenticated/service_role. An error in the alert never blocks the vote: it is caught and turned into a WARNING.

## Interface

- `operationsAutomationPolicy.ts`: optional boolean `notify_approvers`; any other type makes the policy invalid.
- `OperationsPolicyEditor.tsx`: the switch only appears with 2–3 steps. Going back to a single approver removes the key.
- `FlowBuilderPage.tsx`: `?tab=impostazioni` opens Impostazioni, even when the page is already open on another flow. This is done by adjusting state during render, not with an effect.
- `NotificationsBellPopover.tsx`: icon for the new type.

## Evidence (07/12/2026)

- **Native check** `node scripts/operations-os360/test-approvals-next-notify.mjs`, with real GoTrue sessions, 3 steps, everything rolled back, zero residue. It covers 12 cases (`work/operations-os360/increment20-native.json`):
  - only level 1 is notified, with the correct text, link and company;
  - a repeated prepare and a re-fired trigger don't duplicate;
  - a flow with the switch off sends nothing;
  - a vote closes your own alert and notifies only the next person;
  - RLS: each person sees only their own alert;
  - a repeated vote is refused and doesn't duplicate;
  - full approval: 3 alerts, all read;
  - rejection, a revoked approver, an expired receipt and a proposal expired by the generic job: no new alert, and the open ones get closed;
  - functions not exposed and the dedup index present.
- **Negative control:** with the trigger disabled (inside the rolled-back transaction), the test fails on the first check.
- **Application suite:** the increment 19 list plus the new file, **2,112 tests in 97 files PASS** after the review fixes (`work/operations-os360/increment20-application-tests.log`); the files that render the changed components: 47/47 PASS.
- **Browser on 127.0.0.1:8086**, with the persisted demo flow `e20b0000-0000-4000-a000-000000000006` "Demo OS20 · Avviso al prossimo approvatore" (2 steps: Approver 2 → Approver 3):
  - the Administrator (not involved) sees no alerts;
  - Approver 2 sees "passaggio 1 di 2", the click opens Impostazioni, they confirm, and their alert goes to read;
  - Approver 3 sees "passaggio 2 di 2", confirms: 2/2, receipt `applied`, one task created.
  - The only failed call in the network is `manage-totp` 501, a function not emulated by the lab.
- **Lint** on the changed files: no new errors. The 2 errors in `FlowBuilderPage.tsx` are also present in the file at commit 141274c3.

## Independent review

Outcome: no blockers. It confirmed that in production the owner is `postgres` with `rolbypassrls`, so RLS and the guards behave as in the lab. Fixed from the review:
- reminder left unread when the proposal expires through the generic job;
- link that didn't switch tab with the page already open;
- `notify_approvers` left behind after removing the steps;
- explicit note on re-confirmation;
- `lock_timeout` to avoid any blocking of the vote.

## Pre-existing failures (outside the increment 19 suite, identical without this change)

These tests fail the same way with and without the switch: verified by temporarily removing it.
- `ufficioLingua.test.ts` (4) and `campoLingua.test.ts` (1): debt of untranslated OS360 phrases.
- `automationTriggerRecovery.test.tsx`: TypeError on import.

## Limits and next steps

- A request that **only expires with time**, without any write, keeps the reminder unread. It closes at the worker's next `prepare`, or when a job expires the proposal. If the worker stops calling prepare (flow switched off or deleted), it stays unread.
- If the first approver lacks permissions at prepare time and gets them back later, they don't receive a late alert.
- Still open: escalation/SLA, quorum/groups/delegations, alerts by email or push, and a summary for whoever started the request.
- **Release (not done):**
  - in production, create the index with `CREATE UNIQUE INDEX CONCURRENTLY` outside the transaction, so notification writes aren't blocked during the build;
  - ordered canonical migration after `operations-approvals-multilevel`, with explicit authorization.
- **Checkout:** the git metadata pointed to a folder that no longer exists. A safety copy and the git repository rebuilt from GitHub are in `Documents/Codex/backup-os360-20261207/`. The 55 modified files match the 07/12 inventory, and the checkout's `.git` has not been changed.

## Allineamento a main (07/12/2026, sera)

- Git ricollegato: la checkout è il worktree del ramo `codex/os360-incremento20` sul repository ricostruito
  `Documents/Codex/backup-os360-20261207/git-ricostruito.git` (vecchio file `.git` salvato accanto).
  Commit: `092766fad` lavoro OS360 01-20 → `b0ec5a6ee` merge di main `30193b882` (182 commit) →
  `0a2725f6b` correzioni dopo il merge → `cc5670945` traduzioni. Niente push.
- Conflitti: 2. `scripts/test-migration-history.py` (import di entrambi); `whatsapp-ai-processor/index.ts`
  (parametri corretti e scelta documento di main + protezione OS360 sull'azione bloccata ambigua +
  `runWhatsAppTool` con actionId/origine). `deno check` verde su whatsapp-ai-processor, whatsapp-send,
  process-automation, parse-rapportino-ai. Le 61 migrazioni nuove di main non toccano nessuno dei 45
  oggetti dei candidati SQL OS360.
- Correzioni: ancora del test `automazioniContinuaSeFallisce` (comportamento invariato, 5/5);
  `OperationsApprovalsPanel` non lega più `supabase.rpc` all'import (rompeva `automationTriggerRecovery`);
  94 frasi OS360 tradotte in 8 lingue, cricchetto ufficio R24 8→0 e R8 4→0.
- DB del laboratorio: copia `lab-prima-allineamento.dump` (35 MB, 43.156 oggetti) e poi 60 migrazioni
  su 61 applicate. **Difetto di main** (dettagli in `docs/nota-migrazioni-nome-funzioni-produzione.md`): 8 migrazioni chiamano funzioni interne col numero di produzione
  (`commercial_raw/rls_rpc_1162442`, `_1129569`, `_164049`), che su un database ricostruito dalle
  migrazioni ha un altro numero (qui 75270, 73821, 40207): falliscono su ogni replay. Nel laboratorio
  applicate sostituendo il numero solo nella copia inviata. `20290821200000_bolla_strada_unica_giacenza`
  NON applicata: confronta l'md5 della funzione con quella di produzione e qui è diversa (giusto non forzarla).
- Prove dopo l'allineamento: 4.344 test su 225 file, falliscono solo 26 in 2 file che falliscono
  identici su main pulito (`amministratoreDiQualeAzienda`, `whatsappAssistenteDemo`); lingue 63/63;
  prove native OS360 (avviso, multilivello, campo, materiali, prontezza, incarichi) verdi; `test-regia-native`
  rosso solo per data (consegna demo del 05/12 fuori dalla finestra che parte da oggi);
  `test-documento-trash-native` non eseguibile (servizio 6547 spento). Browser: richiesta nuova
  Approvatore 2 → Approvatore 3 con la campanella nuova di main, 2/2, `applied`, attività creata.
