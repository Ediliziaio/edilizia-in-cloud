# Local commercial access tests

From the repository root, install the pinned, isolated native PostgreSQL tools:

```sh
node scripts/commercial-native/setup.mjs
node scripts/commercial-native/start.mjs
```

Keep the second command running in its terminal. The test-only PostgreSQL 17
listens on 127.0.0.1:6545 with a fixture-only password. It never uses Supabase
credentials or reads production rows. Its data and packages remain under the
ignored work/commercial-access directory. Stop it with Ctrl+C.

In another terminal (POSIX shell expands the test paths):

```sh
COMMERCIAL_NATIVE_PG=1 npx vitest run src/test/logic/commercial*.test.ts src/test/ui/commercial*.test.tsx --maxWorkers=1
node scripts/commercial-native/booking-race.mjs
npm run test:automations
npm run test:company-openwa
```

Without COMMERCIAL_NATIVE_PG, the SQL unit suites use PGlite and skip true
multi-session races. Booking concurrency also has a native runner in the task
verification evidence. FullStack applies all new commercial migrations together
with synthetic existing schema contracts, measures 50 samples per operation and
records DB-only timing under work/commercial-access/performance-native.json.
Its benchmark is not a network/provider latency measurement; test fsync is off.

These fixtures model the relevant existing contracts, rather than replaying the
whole historical production migration chain. They do not prove external Google,
SMTP, SMS or WhatsApp delivery, external calendar sharing or a real tenant UI flow.
Never point the fixture tests at production or replace the loopback connection
with a cloud DSN.
