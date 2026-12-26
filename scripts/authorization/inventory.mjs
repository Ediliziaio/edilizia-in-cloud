#!/usr/bin/env node
/** Syntax-only inventory. Unresolved expressions stay unresolved, never guessed. */
import ts from "typescript";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const output = process.argv[2];
if (!output) throw new Error("Usage: inventory.mjs <output.json>");
const paths = execFileSync(
  "rg",
  ["--files", "src", "supabase/functions", "shared"],
  { cwd: root, encoding: "utf8" },
)
  .trim()
  .split("\n")
  .filter(
    (path) =>
      /\.(?:[cm]?[jt]sx?)$/.test(path) &&
      !path.endsWith(".d.ts") &&
      !/(?:^|\/)(?:test|__tests__|dizionari|_bundled|_bundles|node_modules)\//.test(
        path,
      ) &&
      !/(?:\.test|\.spec)\./.test(path),
  );
const entries = [];
const unresolved = [];
const literal = (node) =>
  node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
    ? node.text
    : null;
for (const path of paths) {
  const text = readFileSync(resolve(root, path), "utf8");
  // Parsing generated type-only modules and embedded bundles adds no contracts.
  if (!/\.(?:from|rpc|invoke)\s*\(/.test(text)) continue;
  const file = ts.createSourceFile(
    path,
    text,
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression)
    ) {
      const method = node.expression.name.text;
      if (["from", "rpc", "invoke"].includes(method)) {
        const resource = literal(node.arguments[0]);
        const location = {
          file: path,
          line:
            file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        };
        const receiver = node.expression.expression.getText(file);
        // Supabase's storage.from uses a bucket, not a database relation.
        const kind =
          method === "from"
            ? /\.storage$/.test(receiver)
              ? "storage"
              : "table"
            : method === "rpc"
              ? "rpc"
              : "edge";
        let tail = node;
        const chain = [];
        while (
          tail.parent &&
          ts.isPropertyAccessExpression(tail.parent) &&
          tail.parent.expression === tail &&
          ts.isCallExpression(tail.parent.parent)
        ) {
          chain.push(tail.parent.name.text);
          tail = tail.parent.parent;
        }
        const item = {
          kind,
          resource,
          operations:
            kind === "table"
              ? chain.filter((key) =>
                  ["select", "insert", "update", "upsert", "delete"].includes(
                    key,
                  ),
                )
              : [],
          ...location,
        };
        if (resource) entries.push(item);
        else
          unresolved.push({
            ...item,
            expression: node.arguments[0]?.getText(file) ?? "<missing>",
          });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
}
const unique = (kind) =>
  new Set(entries.filter((row) => row.kind === kind).map((row) => row.resource))
    .size;
const report = {
  schema_version: 1,
  source_files: paths.length,
  counts: {
    tables: unique("table"),
    rpcs: unique("rpc"),
    edges: unique("edge"),
    storage_buckets: unique("storage"),
    unresolved: unresolved.length,
  },
  entries,
  unresolved,
};
mkdirSync(dirname(resolve(output)), { recursive: true });
writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
process.stdout.write(
  JSON.stringify({
    output: relative(root, resolve(output)),
    ...report.counts,
  }) + "\n",
);
