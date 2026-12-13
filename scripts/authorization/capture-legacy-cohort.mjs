#!/usr/bin/env node
/** Consume only an already anonymized, read-only snapshot. This script never
 * opens a database or derives expected values from the candidate mapper. */
import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import vm from "node:vm";
import ts from "typescript";
const baseline = "de6a0225f273971aa8c258c83fb674df3bad9468";
const [input, output] = process.argv.slice(2);
if (!input || !output)
  throw Error("Provide anonymized input and output fixture paths.");
const cohort = JSON.parse(readFileSync(input, "utf8"));
if (!Array.isArray(cohort.cases) || !cohort.cases.length)
  throw Error("Empty cohort.");
const source = execFileSync(
  "git",
  ["show", baseline + ":src/hooks/usePermissions.ts"],
  { encoding: "utf8" },
);
const tree = ts.createSourceFile(
  "baseline.ts",
  source,
  ts.ScriptTarget.Latest,
  true,
);
const names = ["mapDbRowToPermissions", "senzaScritture"];
const functions = tree.statements.filter(
  (node) => ts.isFunctionDeclaration(node) && names.includes(node.name?.text),
);
if (functions.length !== 2)
  throw Error("The independent baseline boundary changed.");
const pure = functions
  .map((node) => node.getText(tree).replace(/^export\s+/, ""))
  .join("\n");
const js = ts.transpileModule(pure, {
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.None,
  },
}).outputText;
const sandbox = vm.createContext({});
vm.runInContext(js, sandbox, { timeout: 1000 });
const forbidden =
  /^(?:id|user_id|company_id|email|first_name|last_name|phone)$/;
const cases = cohort.cases.map((row, index) => {
  if (
    Object.keys(row.permissions).some((key) => forbidden.test(key)) ||
    !Number.isInteger(row.accounts) ||
    row.accounts < 1
  )
    throw Error("The input is not an anonymized permission shape.");
  return {
    sample: index + 1,
    roles: row.roles,
    is_blocked: row.is_blocked,
    accounts: row.accounts,
    sampleTenantAccounts: row.sampleTenant_accounts,
    includesSampleAccount: row.includes_sampleAccount,
    permissions: row.permissions,
    expected: sandbox.mapDbRowToPermissions(row.permissions),
  };
});
if (cases.reduce((n, row) => n + row.accounts, 0) !== cohort.permissionRows)
  throw Error("Cohort count mismatch.");
writeFileSync(
  output,
  JSON.stringify(
    {
      provenance: {
        day: cohort.day,
        baseline,
        source:
          "Read-only anonymized permission shapes. Expected capabilities evaluated from the independent pinned baseline, not the candidate.",
        scopeValuesAnonymized: true,
        permissionRows: cohort.permissionRows,
        users: cohort.users,
        companies: cohort.companies,
        sampleTenantRows: cohort.sampleTenantRows,
      },
      cases,
    },
    null,
    2,
  ) + "\n",
);
console.log(
  JSON.stringify({
    cases: cases.length,
    rows: cohort.permissionRows,
    sampleTenantRows: cohort.sampleTenantRows,
    baseline,
    capabilities: Object.keys(cases[0].expected).length,
  }),
);
