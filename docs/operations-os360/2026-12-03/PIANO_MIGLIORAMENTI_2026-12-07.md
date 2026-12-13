# Improvement plan — implement, simulate, improve (7/12/2026)

Sources: `backlog.csv` (29 points still open, almost all PARTIAL), increments 01–20, today's alignment with main (`INCREMENTO_20.md`) and PR #319.

Rules that apply to every phase:
- Local only on the `codex/os360-incremento20` branch, Demo Azienda 2 with synthetic data.
- No push or deploy of OS360 without an explicit request, and no Meta sends to real recipients.
- Reuse what exists: no parallel planners, bells or queues.
- Each phase is closed by an **independent review** and a **simulation**, never by "it compiles".

## How we simulate (the same in every phase)

| Level | Tool | What it proves |
| --- | --- | --- |
| A. Logic | vitest on the touched files + `increment19-test-files.json` list | Rules and interface |
| B. Native database | `scripts/operations-os360/test-*.mjs` with real GoTrue sessions, every change rolled back | Permissions, RLS, triggers, concurrency |
| C. Time | `expires_at`/dates moved inside the transaction; cron called by hand | Expiry, reminders, periodic checks |
| D. Concurrency | two real PostgREST requests with a barrier (`test-multilevel-concurrent` model) | No duplicates, no early effects |
| E. Browser | 127.0.0.1:8086 with the blue bar: Administrator, Approver 2/3, Site manager, Worker, Other company, phone | What people really see |
| F. Counter-check | turn off the feature inside the transaction: the test must go red | The test is really checking |

## Phase 0 — Stabilize after the alignment (now, half a day)

What isn't sound yet after today:

1. **Full build** on the aligned code (started). Criterion: exit 0, all routes prerendered, no new errors.
2. **Date-dependent tests**: `test-regia-native` looks for a delivery from 05/12 starting from "today". Make the fixture dates relative to today. Criterion: green on any day.
3. **`test-documento-trash-native`** needs a service on 6547 that is down. Restart it from the launcher, or bring the test onto the current native backend.
4. **Main's 2 red files** (`whatsappAssistenteDemo` 25, `amministratoreDiQualeAzienda` 1). They also fail on clean main and keep CI red. Find the cause:
   - if it's a defect, fix it in a separate PR from main;
   - if it's an outdated test, update it and say so.
5. **PR #319**: follow the CI until the merge, then add `migrazioniNomiFunzioniInterne.test.ts` to `test:critical` (second small PR).
6. **Lab ↔ production drift**: `20290821200000_bolla_strada_unica_giacenza` doesn't apply because `conferma_carico_ddt` in production differs from the files. Find the missing change by comparing bodies and migrations, and propose the migration that brings it into the repository.

Simulation: A + B on everything, E quick round on Regia/Programmazione/Automations.

## Phase 1 — Approvals complete (B08, about 1 day)

**Implement**
1. **Requests that expire on their own.** The open reminder is closed by the existing reminder cron (one pass every N minutes), not only on the next write. No new cron if one already exists for proposals.
2. **Late permission.** If the person whose turn it is regains permission while the request is still open, the next pass notifies them, once.
3. **Reminder and escalation (SLA)**, configurable per flow:
   - "remind after X hours" goes to the same person, once;
   - "notify after Y hours" goes to whoever configured the flow, who sees the request is stuck and on whom.
   - Audit of every reminder, without changing the decision rights.
4. **Summary for whoever started it**: when the request ends (approved, rejected, expired), one alert to the author of the flow.

**Simulate**
- B/C: moving `expires_at` and the "now" → reminder closed, a single reminder, a single escalation; revoked approver → nothing.
- D: two cron passes together → no duplicates.
- F: trigger and cron switched off → red.
- E: Approver 2 lets it expire, the author sees the escalation, phone.

**Improve**: measure how many alerts each person receives in a simulated day (aim: at most one per request and person, plus the reminders set).

## Phase 2 — Automations catalog (B26/B06, 1–2 days)

Today: 27 cases described, 3 configurable presets, and only "fase completata" proven from start to finish.

**Implement**
1. Prove the 2 periodic presets end to end (`site-overdue`, `task-overdue`): real cron → event → proposal → approvals → task, with no loops. The task created doesn't fire the check again.
2. Of the 24 unavailable cases, enable only those whose **source event really exists**. First check: `stock-below-minimum` (stock movements) and `leave-requested` (HR requests). Each one starts as an OFF draft.
3. Remove `task-completed`'s ambiguity: keep it unavailable until an event comes with the "who completed it and why", so the chain can't loop.

**Simulate**
- B/C: "tomorrow" cron on a site past its end date. Twice → one proposal.
- F: preset OFF → zero proposals.
- E: from the catalog → draft → activation by the administrator → approval → result.

**Improve**: catalog table with state proven / partial / not available and the reason, shown in the catalog itself.

## Phase 3 — Real security (B01/B03, 1 day)

**Implement / prove**
1. Extend the native matrix (`test-native-permissions`) to the new things: turn reminders, catalog, escalation.
2. **Revocation during work** (B03): approver removed between the alert and the click, user moved to another company with the page open, worker blocked during sync. Criterion: no effect and no data left behind; whoever is still entitled keeps working.
3. Read every public view as each test profile, in a rolled-back transaction (the CLAUDE.md block): no unexpected `42501`.

**Simulate**: B with all 11 profiles, E with "Other company" and "Blocked user".

## Phase 4 — Field app: end of day and voice (B13/B14, 1–2 days)

**Implement**
1. **Durable end of day** per company/job/crew/day: state separate from delivery and from clock-in, no false closures.
2. **Offline voice note**: the original stays recoverable; resending the same operation doesn't duplicate the report.

**Simulate**: offline in the browser (Worker, phone), then reconnection; two submissions of the same note; site manager who closes while the worker is still sending.

## Phase 5 — Scheduling and readiness (B21–B24, 1 day)

**Implement**
1. A single readiness result for Regia, Job and Scheduling. Same scope → same outcome, with no "false green" when a source isn't answering.
2. Job needs inside the existing planner (no second planner).
3. Server-side pagination and search on the views that still load everything.

**Simulate**: B on fixed and relative dates, with 200+ synthetic items to measure response times; E on 2, 4 and 10 December.

**Improve**: measured time to the first load (aim under 1 s locally on 200 items).

## Phase 6 — Release preparation (B28/B29, on authorization only)

1. The 16 candidates in `sql-candidates/` become **ordered canonical migrations**. Each one must be idempotent, with no hardcoded production numbers (same rule as PR #319), with rollback written out.
2. Replay of all migrations on a rebuilt database, plus the full suite, build and independent review.
3. Release note: what changes for whom, what is OFF by default, and how to switch it off.
4. Only after your yes: PR to main.

## Order and checkpoints

| When | Phase | Checkpoint |
| --- | --- | --- |
| Now | 0 | Build, all tests that aren't from main green, PR #319 merged |
| Next | 1 | Expiry/reminders/escalation proven with time and concurrency |
| Then | 2, 3 | Catalog with true states; revocations with no effects |
| Then | 4, 5 | Field app offline; single readiness and measured times |
| On request | 6 | Ordered migrations, replay, release PR |

At every checkpoint: increment document (`INCREMENTO_2x.md`), updated backlog, local commit.

## Phase 0 status (7/12/2026, evening)

| Point | Status |
| --- | --- |
| 1. Full build | ✅ exit 0, 0 errors (`work/operations-os360/allineamento-build.log`) |
| 2. Regia dates | ✅ the seed refreshes the demo dates (`4656e87fa`); `test-regia-native` green |
| 3. Document bin | ✅ isolated Postgres on 6547 started only for the test: 19/19 |
| 4a. `amministratoreDiQualeAzienda` | ✅ PR #320 (`fix/order-items-amministratore-di-quale-azienda`). Reading and insert/RETURNING identical for 8 profiles; Auto-fix on, **merge to be done by hand** (the automatic merge was refused by the safety check: it changes production rules) |
| 4b. `whatsappAssistenteDemo` | ⏸ cause: the test's simulated AI doesn't answer the new bill-reading call (`media.ts`, `letto` undefined). Another terminal is working on the WhatsApp bot right now: left to them |
| 5. PR #319 | ⏳ CI queued on GitHub; requires #320 green first (shared `Critical tests`) |
| 6. Bill migration drift | ⏳ to do |
