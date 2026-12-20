import manual from "../fixtures/authorization-ledger-manual-native.json";
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import native from "../fixtures/authorization-ledger-commands-native.json";
import sources from "../fixtures/authorization-ledger-sources-native.json";
import credits from "../fixtures/authorization-ledger-source-credit-native.json";
import { authorizationLedgerCanonicalNativeFixture, authorizationLedgerCanonicalSourcesFixture, canonicalLedgerSplitDefinition, canonicalLedgerGroupDefinition, canonicalLedgerDocumentsDefinition, canonicalLedgerEmployeesDefinition } from "../fixtures/authorizationLedgerCanonicalNative";
import { AUTH_COMPANY_A as A, AUTH_STAFF as U } from "../fixtures/authorizationDatabase";
let db: PGlite;
let sourcesDb: PGlite;
const body = (definition: string) => definition.split("AS $function$")[1].split("$function$")[0];
const executable = (text: string) => text.split("\n").map(line => line.replace(/--.*$/, "").trim()).filter(Boolean).join("\n");
beforeAll(async () => { db = new PGlite(); await db.exec(authorizationLedgerCanonicalNativeFixture()); sourcesDb = new PGlite(); await sourcesDb.exec(authorizationLedgerCanonicalSourcesFixture()); }, 30_000);
afterAll(async () => { await db?.close(); await sourcesDb?.close(); });
it("accepts the exact canonical split source without discarding its comments or broadening a generic hash guard", () => {
  const live = native.functions.find(f => f.signature === "private.prima_nota_divisa_scrivi(uuid,jsonb,jsonb)")!;
  const canonical = body(canonicalLedgerSplitDefinition());
  expect(createHash("md5").update(canonical).digest("hex")).toBe("89f34f4543219057630f50146a237f61");
  expect(executable(canonical)).toBe(executable(body(live.definition)));
});
it("bootstraps1710/1720 from all exact historical source definitions with unchanged executable SQL", async () => {
  for (const [definition, current, expected] of [
    [canonicalLedgerGroupDefinition(), native.functions.find(f => f.signature === "private.commercial_raw_rpc_1405593(uuid,text)")!.definition, "8984c597ed46d0186d5367054e567601"],
    [canonicalLedgerDocumentsDefinition(), sources.find(f => f.signature === "private.commercial_raw_rpc_1405182(uuid,text)")!.definition, "7f5b5fb19a88f931cb50d3d85e273f7e"],
    [canonicalLedgerEmployeesDefinition(), sources.find(f => f.signature === "private.commercial_raw_rpc_1405430(uuid,integer,integer)")!.definition, "5ddbfdbcec31d454eba47671bfd447b8"],
  ]) {
    expect(createHash("md5").update(body(definition)).digest("hex")).toBe(expected);
    expect(executable(body(definition))).toBe(executable(body(current)));
  }
  expect((await sourcesDb.query<{ mode: boolean }>("SELECT prosecdef mode FROM pg_proc WHERE oid='public.authorization_ledger_open_documents(uuid,text)'::regprocedure")).rows).toEqual([{ mode: false }]);
});
it("keeps both credit dependencies byte-identical to their canonical history and closed to callers", async () => {
  const history = readFileSync("supabase/migrations/20290803091200_fattura_quote_proiezioni_tesoreria.sql", "utf8");
  for (const native of credits) {
    const name = native.signature.startsWith("private.") ? "private.fattura_nc_native_verifica" : "public.documento_stornato_totale";
    const start = history.indexOf(`function ${name}(`);
    const first = history.indexOf("$$", start);
    const canonical = history.slice(first + 2, history.indexOf("$$", first + 2));
    expect(createHash("md5").update(canonical).digest("hex")).toBe(native.md5);
    expect(body(native.definition)).toBe(canonical);
    const original = await sourcesDb.query<{ hash: string; closed: boolean }>(
      "SELECT md5(prosrc) hash,NOT has_function_privilege('authenticated',oid,'EXECUTE') closed FROM pg_proc WHERE oid=$1::regprocedure", [native.signature]);
    expect(original.rows).toEqual([{ hash: native.md5, closed: true }]);
  }
});
it("runs the actual commented history body through the scoped native command", async () => {
  await db.exec("BEGIN");
  try {
    await db.query("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
    await db.query("UPDATE public.staff_permissions SET can_view_prima_nota=false,action_permissions=$1::jsonb WHERE user_id=$2 AND company_id=$3", [JSON.stringify({ version: 1, actions: { "can_view_prima_nota.1": { decision: "allow", scope: "company" }, "can_view_prima_nota.2": { decision: "allow", scope: "company" } } }), U, A]);
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);
    await db.exec("SET LOCAL ROLE authenticated");
    const receipt = await db.query<{ r: { gruppo_id: string } }>("SELECT public.authorization_ledger_split($1,$2,$3,$4) r", [A,
      JSON.stringify({ direction: "entrata", data: "2026-01-03", importo: 25, descrizione: "Canonical native split", account_label: "cassa" }),
      JSON.stringify([{ tipo: "libera", importo: 25, categoria: "altro" }]), "ff490000-0000-4000-8000-000000000001"]);
    expect(receipt.rows[0].r.gruppo_id).toBeTruthy();
    expect((await db.query<{ n: number }>("SELECT count(*)::int n FROM public.prima_nota_entries WHERE gruppo_id=$1", [receipt.rows[0].r.gruppo_id])).rows[0].n).toBe(1);
  } finally { await db.exec("ROLLBACK;RESET ROLE"); }
});

// Reproduce both installation orders on the same isolated catalog, including
// the real main patches. A modified source must fail before any change sticks.
function sourcePatch(file: string, marker: string) {
  const sql = readFileSync("supabase/migrations/" + file + ".sql", "utf8");
  const pos = sql.indexOf(marker);
  const start = sql.lastIndexOf("DO $patch$", pos);
  const end = sql.indexOf("END $patch$;", pos);
  if (pos < 0 || start < 0 || end < 0) throw new Error("Missing patch in " + file);
  return sql.slice(start, end + "END $patch$;".length);
}

const mixedSql = readFileSync("supabase/migrations/20291215134500_togli_pagamento_rate_miste.sql", "utf8");
const salariesSql = readFileSync("supabase/migrations/20291214175000_stipendi_prima_nota_scadenza.sql", "utf8");
const upgradeCases = [
  {
    signature: "public.prima_nota_elimina_registrazione",
    original: manual.functions.find(f => f.signature.startsWith("prima_nota_elimina_registrazione("))!.definition,
    main: mixedSql.slice(mixedSql.indexOf("do $patch$"), mixedSql.indexOf("end $patch$;") + "end $patch$;".length),
    changes: ["20290912141000_action_permissions_ledger_manual_commands",
      "20290912171000_action_permissions_ledger_reversal_commands",
      "20290912175500_action_permissions_ledger_delete_lock"],
    expected: "private.pagamento_costo_annulla_dedicato",
    edited: "private.pagamento_costo_annulla_modificato",
  },
  {
    signature: "private.prima_nota_divisa_scrivi",
    original: canonicalLedgerSplitDefinition(),
    main: salariesSql.slice(salariesSql.indexOf("DO $patch$"), salariesSql.indexOf("END $patch$;") + "END $patch$;".length),
    changes: ["20290912170000_action_permissions_ledger_split_commands"],
    expected: "s.amount=h.netto",
    edited: "s.amount=h.netto + 1",
  },
];

for (const scenario of upgradeCases) {
  const patches = scenario.changes.map(file =>
    sourcePatch(file, "DECLARE target regprocedure:='" + scenario.signature + "(")).join("\n");
  const read = async () => (await db.query<{ prosrc: string }>(
    "SELECT prosrc FROM pg_proc WHERE proname=$1 AND pronamespace=$2::regnamespace",
    scenario.signature.split(".").reverse())).rows[0].prosrc;
  it("preserva la stessa funzione nei due ordini di aggiornamento di " + scenario.signature, async () => {
    await db.exec("BEGIN");
    try {
      await db.exec(scenario.original);
      await db.exec(patches);
      await db.exec(scenario.main);
      const clean = await read();
      expect(clean).toContain(scenario.expected);
      await db.exec(scenario.original);
      await db.exec(scenario.main);
      await db.exec(patches);
      expect(await read()).toBe(clean);
    } finally { await db.exec("ROLLBACK"); }
  });
  it("rifiuta una variazione inattesa in " + scenario.signature, async () => {
    await db.exec("BEGIN");
    try {
      await db.exec(scenario.original);
      await db.exec(scenario.main.replaceAll(scenario.expected, scenario.edited));
      expect(await read()).toContain(scenario.edited);
      await expect(db.exec(patches)).rejects.toMatchObject({ code: "55000" });
    } finally { await db.exec("ROLLBACK"); }
  });
}
