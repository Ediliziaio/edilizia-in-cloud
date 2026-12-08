# Increment 21 — Approval follow-up: expiry, reminders, escalation, outcome

Phase 1 of `PIANO_MIGLIORAMENTI_2026-12-07.md`. Local only: no push, deploy or sending. Everything goes through the existing bell; no decision rights change hands.

## What changes for people

- **Reminder** to whoever is up, after a chosen time: 15 minutes, 1 hour, 4 hours or 12 hours. It's optional per flow.
- **"Approvazione ferma"** to whoever created the flow, if the step is still waiting after the chosen time: 30 minutes, 2, 8 or 20 hours. It's optional, comes after the reminder and goes out once per step. It closes by itself when the step is decided or moves on.
- **Outcome** to whoever created the flow, once per request: "approvata", "rifiutata", "scaduta senza decisione" or "non più valida".
- A request that **expires on its own** closes its alerts within 5 minutes, without waiting for a write.
- The choices only show times shorter than the request's expiry. Turning off the bell alerts or removing the steps clears the times too, so the policy always stays valid.
- The settings screen (39 phrases, including older OS360 ones) is now translated into all 8 languages.

## Database (candidate outside migrations)

`sql-candidates/operations-approvals-followup.sql`, requires `operations-approvals-next-notify.sql`. Applied only to the local DB.

- **`private.operations_approval_followup(p_now)`**: the check, run every 5 minutes by a pg_cron SQL job (`operations-approval-followup`, no secrets). "Now" is a parameter, so time can be simulated.
  - Two checks never run together (advisory lock).
  - Each request is re-read and locked with `FOR UPDATE SKIP LOCKED`: a request being voted on is handled at the next pass.
  - Expired requests are handled once, and only if they have something to close. Live ones are a separate group: up to 100 expired and up to 200 live per pass.
- **Start of the turn**: taken from the receipt (creation of the request, then the time of the previous vote), never from the notification, which its recipient could edit.
- **`private.operations_approval_turn_sync`**: the increment 20 rules shared between the trigger and the check. A request counts as open only if the proposal is too.
- **`private.operations_approval_outcome_notify`**: one outcome per request, only to an author who is a member of the company (`commercial_member`, multi-company included). Invalidated after expiry → "scaduta".
- **`private.operations_approval_turn_close`**: a proposal that closes through any path also closes reminders and escalations.
- **Unique index** `operations_approval_followup_unique` on (company, person, request, link): one reminder and one escalation per step.
- Every function is SECURITY DEFINER with `search_path=''` and `lock_timeout` 2 s, and no API role can execute it.

## Evidence (7/12/2026)

- **Native simulation** `node scripts/operations-os360/test-approvals-followup.mjs`: real GoTrue sessions, simulated time, everything rolled back. It passes 16 cases (`work/operations-os360/increment21-native.json`):
  - nothing at 30 minutes;
  - a single reminder at 61, even with two passes;
  - a single escalation to the author at 121, with the right text and link;
  - alerts off → nothing at all;
  - a vote closes the reminders and restarts the timer at step 2, one escalation per step, and step 1's closes;
  - approval → a single outcome, and everything closed;
  - rejection → "rifiutata";
  - expiry → reminders and escalations closed, one "scaduta", handled once;
  - invalidated by the worker after expiry → "scaduta";
  - generic expiry of the proposal → everything closed;
  - permission changed → request void, nobody called, author informed;
  - an approver moving their own alert date doesn't stop the reminder;
  - functions closed.
- **Counter-check**: with a check that does nothing, the simulation turns red at the first reminder.
- **Real concurrency**: 4 connections at the same instant on a committed request. 1 does the work and 3 step aside: exactly one turn, one reminder and one escalation. The test request was then archived to the bin.
- **Increment 20 and 19 simulations** still green.
- **Suite**: 4,324 tests on 226 files. The only 26 failures are the two known main files (`amministratoreDiQualeAzienda`, fixed in PR #320, and `whatsappAssistenteDemo`). Interface and language tests 115/115; lint with no errors.
- **Browser** (127.0.0.1:8086):
  1. The Administrator sets "15 minuti / 30 minuti" on the demo flow and saves (version 2).
  2. New request, check run with the time 45 minutes ahead.
  3. Approver 2 sees the turn plus the reminder, grouped by main's new bell; the Administrator sees "Approvazione ferma" (red icon) and the old OS19 request "scaduta".
  4. Approver 2 rejects: the Administrator receives "Richiesta rifiutata", and "Approvazione ferma" closes.

## Independent review

It found three major defects, all fixed and covered by the simulation:
- turn start editable by the recipient;
- stuck expired requests pushing out the live ones;
- the row read before a concurrent vote.

The minor ones fixed too:
- escalations and reminders left open after expiry or a closure through another path;
- the wrong reason ("non più valida" instead of "scaduta");
- the author's membership via `profiles.company_id` only;
- `15.0` read differently in TS and SQL.

## Limits

- The outcome is told to the flow's author (`created_by`). If they leave the company, nobody receives it.
- The bell texts are in Italian: the bell's translation layer doesn't know them yet.
- Escalation goes only to the author, not to a group or a substitute: those are phase 1+ and need a delegation model.
- In production the cron and the index are created at release time (phase 6); the index on `notifications` with `CONCURRENTLY`.
