# Note for main: 9 migrations call internal functions by their production number

**Status (7/12/2026, evening): fixed** on the local branch `fix/migrazioni-nome-funzioni-oid`, commit `fea7ab777`, on top of main `1d9865e1b`, not pushed. In the meantime a ninth one had landed on main: `20290822100100_generale_sal_variante_a_regole`, also silent; it is listed at the end of the note.

Found on 7/12/2026 while aligning OS360 to main `30193b882`. The migrations were applied to a database rebuilt from the repository's migrations (local lab, 6,726 + 60 migrations). Production is not affected today: these versions are already in its registry. The **replay from scratch** breaks: preview branches, `scripts/test-migration-history.py`, a new environment.

## The problem

The protected RPC wrappers have names like `private.commercial_raw_rpc_<N>` / `private.commercial_rls_rpc_<N>`. **`<N>` is the OID of the public function they wrap**, and the OID is assigned when the database is built. Checked in the lab:

| Public function | N in production (written in the migrations) | N in a rebuilt database |
| --- | --- | --- |
| `public.ddt_conferma_consegna(uuid,uuid,jsonb)` | 1162442 | 75270 |
| `public.arrivo_elenco(uuid,uuid)` | 1129569 | 73821 |
| `public.silvio_tool_manutenzione_overview(uuid)` | 164049 | 40207 |

Writing the number into the migration ties it to the production database.

## The 8 migrations involved

Stopping with an error (7). The first one stops the replay with «Conferma della consegna mancante»:

- `20290820200000_conferma_consegna_articolo_magazzino_uguale`
- `20290820210000_conferma_consegna_materiale_commessa_uguale`
- `20290820230000_conferma_consegna_nota_movimento_leggibile`
- `20290820250000_conferma_consegna_magazzino_senza_commessa_cestinata`
- `20290820270000_reso_magazzino_senza_commessa`
- `20290820290000_reso_stessa_riga_non_chiude_la_bolla`
- `20290820300000_arrivo_visibile_oda_senza_righe_collegate` (uses `'…_1129569(uuid,uuid)'::regprocedure`)

**Silent** (1), the most dangerous:

- `20290821130000_assistenza_ticket_aperti_conteggio`. It does `CREATE OR REPLACE FUNCTION private.commercial_rls_rpc_164049` / `…raw_rpc_164049`. On a rebuilt database it **creates two new orphan functions** and leaves the real ones as they were. No error, but the open tickets count stays wrong.

Already correct, to use as a model: the 11/08 migrations (`20290811130000`, `…180000`, `…190000`, `…200000`, `…210000`) compute the number from the public function. The `20290818120000` migration removes the call to `_1179647` introduced by `20290818100000`/`…110000`.

## Suggested fix

Get the name from the public function's OID, as `20290811190000` and `20290821200000` already do:

```sql
foreach f in array array[
  format('private.commercial_raw_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid)::regprocedure,
  format('private.commercial_rls_rpc_%s(uuid,uuid,jsonb)', 'public.ddt_conferma_consegna(uuid,uuid,jsonb)'::regprocedure::oid)::regprocedure] loop
```

For `20290821130000`, which uses `CREATE OR REPLACE` with the name written out: build the body and run it with `execute format(...)` on the name computed the same way. Alternatively, replace the body with `replace(pg_get_functiondef(f), …)` as the other migrations do.

You can **edit these 8 files in place** (same version, same name). Production doesn't re-run them because they're already in `schema_migrations`, and the replay starts working again. Applying them again isn't needed: there's nothing to realign in the registry.

To prevent it from happening again: a test on the new migration files that fails on `commercial_(raw|rls|guard)_rpc_[0-9]+` written as literal text (outside comments). The 11/08 migrations would still pass, because they use the number only as a placeholder to replace with the computed OID.

## Related note: `20290821200000_bolla_strada_unica_giacenza`

It compares `md5(prosrc)` of the `conferma_carico_ddt` wrapper with `0e58d56a8b09bec30601dd75944a0e5c`. On the database rebuilt from the migrations the md5 is `02cb3d37ee8640bedfa8d40e81e0c62e`, so it stops ("diverso dalla versione verificata"). The guard is correct and should not be loosened. But it shows that in production that function **is different from what the migration files produce**: there's a change applied without a file, or a later edit. It's worth finding it and putting it into a migration, otherwise the replay will never reach the end.

## The fix (branch `fix/migrazioni-nome-funzioni-oid`)

- **The 7 that stopped**: the name is computed with `format('…_rpc_%s(…)', 'public.f(…)'::regprocedure::oid)`.
- **`20290821130000` (tickets) and `20290822100100` (contract SAL)**: the `CREATE OR REPLACE` statements go through `EXECUTE` with the computed name. Before that, the migration checks that the bodies exist, so it can never create orphan functions again. In the SAL one the three "bridge" functions also called the number written by hand: on a rebuilt database "Emetti" would have failed at the click.
- **Guard test** `src/test/logic/migrazioniNomiFunzioniInterne.test.ts`. From version 20290820 onwards, a migration can't write `commercial_*_rpc_<number>` unless it computes the OID. On main's original files it flags all 9; on the fixed ones it passes. To add to `test:critical` if you want it in CI.
- **Verification** on the local database rebuilt from the migrations (where the OIDs differ from production):
  - all 9 files, each in a rolled-back transaction: names found and zero orphan functions;
  - SAL: bridges and rule bodies point to the right functions.
- **Production**: nothing changes. The versions are already registered, and the computed name there gives exactly the number that was written.

## Watch out: logical backup and restore

`pg_dump` + `pg_restore` recreate the functions with **new OIDs**, but the internal functions keep the name with the old number. On a database restored this way the name ↔ OID link breaks for every migration, including the 11/08 ones. Seen while trying to verify on a restored copy. Physical restores (Supabase backups/PITR) keep the OIDs, so this doesn't happen today. Still, the naming scheme depends on the OID: if in the future we need to rebuild from a logical dump, we'll need to realign the names first.
