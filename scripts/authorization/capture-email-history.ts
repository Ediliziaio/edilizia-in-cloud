/** Local source reconstruction only; synthetic schema, no provider/database URL. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, writeFileSync } from "node:fs";
import native from "../../src/test/fixtures/authorization-email-dependencies-native.json";
import canonical from "../../src/test/fixtures/authorization-email-canonical-native.json";
const db = new PGlite();
const names = [
  "conferma_carico_ddt",
  "email_scadenza_conferma",
  "sequenza_approva_attiva",
  "sequenza_enroll",
  "sequenza_esecuzione_stato",
  "sequenza_invio_conferma",
];
try {
  await db.exec(
    `CREATE SCHEMA auth;CREATE FUNCTION auth.uid()RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$;
 CREATE TABLE public.email_ddt_carico(id uuid,company_id uuid,stato text);
 CREATE TABLE public.sequenze(id uuid,company_id uuid);
 CREATE TABLE public.sequenze_esecuzioni(id uuid,company_id uuid,stato text);
 CREATE TABLE public.sequenze_invii(id uuid,company_id uuid);`,
  );
  for (const e of native.entries.filter((e) => names.includes(e.name))) {
    await db.exec(e.definition);
  }
  await db.exec(
    readFileSync(
      "src/test/fixtures/authorization-email-historical-patches.sql",
      "utf8",
    ),
  );
  const { rows } = await db.query(
    `SELECT proname name,md5(prosrc)hash,prosrc body,pg_get_functiondef(oid)definition FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname=ANY($1::text[])ORDER BY proname`,
    [names],
  );
  for (const row of rows) {
    const expected = canonical.entries.find((e) => e.name === row.name);
    if (!expected || expected.hash !== row.hash) {
      throw new Error("Canonical historical body drift: " + row.name);
    }
  }
  if (process.argv[2]) {
    writeFileSync(process.argv[2], JSON.stringify(rows, null, 2) + "\n");
  }
  console.log(JSON.stringify(rows.map(({ name, hash }) => ({ name, hash }))));
} finally {
  await db.close();
}
