#!/usr/bin/env node
/** Dedicated synthetic PostgreSQL cluster; never accepts a remote connection. */
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const fixture = process.argv[2];
if (!fixture) throw new Error("Provide the synthetic fixture file.");
const ordersTest = process.env.EIC_AUTH_ORDERS_PG === "1";
const orderRelatedTest = process.env.EIC_AUTH_ORDER_RELATED_PG === "1";
const orderMoneyTest = process.env.EIC_AUTH_ORDER_MONEY_PG === "1";
const anyOrderTest = ordersTest || orderRelatedTest || orderMoneyTest;
const quantityTest = process.env.EIC_AUTH_QUANTITY_PG === "1";
const hrSitesTest = process.env.EIC_AUTH_HR_SITES_PG === "1";
const qrSettingsTest = process.env.EIC_AUTH_QR_SETTINGS_PG === "1";
if (
  [
    ordersTest,
    orderRelatedTest,
    orderMoneyTest,
    quantityTest,
    hrSitesTest,
    qrSettingsTest,
    process.env.EIC_AUTH_HTTP_TEST === "1",
  ].filter(Boolean).length > 1
)
  throw Error("Choose one isolated native quantity or HTTP contract.");
const directory = mkdtempSync(
  join(process.env.EIC_QA_CLUSTER_ROOT || tmpdir(), "eic-action-permissions-"),
);
const binaries = process.env.EIC_QA_PG_BIN || "/opt/homebrew/bin";
const run = (bin, args) => {
  const result = spawnSync(bin, args, {
    encoding: "utf8",
    timeout: 90_000,
    env: process.env,
  });
  if (result.status !== 0)
    throw new Error(
      `${bin} failed: ${result.error?.message || result.stderr || result.stdout}`,
    );
  return result;
};
let started = false;
try {
  run(join(binaries, "initdb"), [
    "-D",
    join(directory, "data"),
    "-U",
    "postgres",
    "--no-locale",
    "-E",
    "UTF8",
    "--auth-local=trust",
    "--auth-host=trust",
  ]);
  run(join(binaries, "pg_ctl"), [
    "-D",
    join(directory, "data"),
    "-l",
    join(directory, "server.log"),
    "-o",
    `-h 127.0.0.1 -p 6546 -k ${directory}`,
    "-w",
    "start",
  ]);
  started = true;
  const result = spawnSync(
    process.execPath,
    [
      ...(quantityTest || hrSitesTest || qrSettingsTest || anyOrderTest
        ? [
            join(root, "node_modules/vitest/vitest.mjs"),
            "run",
            ordersTest
              ? "src/test/logic/actionPermissionsOrders.test.ts"
              : orderRelatedTest
                ? "src/test/logic/actionPermissionsOrderRelated.test.ts"
                : orderMoneyTest
                  ? "src/test/logic/actionPermissionsOrderMoney.test.ts"
                  : hrSitesTest
                    ? "src/test/logic/actionPermissionsHrSites.test.ts"
                    : qrSettingsTest
                      ? "src/test/logic/actionPermissionsQrSettings.test.ts"
                      : "src/test/logic/actionPermissionsNativeQuantity.test.ts",
            "--maxWorkers=1",
            // CI mounts the checkout read-only inside the isolated database
            // container: keep config transformation and results in memory.
            "--config",
            join(
              root,
              anyOrderTest
                ? "scripts/authorization/orders.vitest.config.mjs"
                : hrSitesTest
                  ? "scripts/authorization/hr-sites.vitest.config.mjs"
                  : qrSettingsTest
                    ? "scripts/authorization/qr-settings.vitest.config.mjs"
                    : "scripts/authorization/quantity.vitest.config.mjs",
            ),
            "--configLoader=native",
            "--cache=false",
          ]
        : [
            join(
              root,
              process.env.EIC_AUTH_HTTP_TEST === "1"
                ? "scripts/authorization/postgrest.mjs"
                : "scripts/authorization/native.mjs",
            ),
            resolve(fixture),
          ]),
    ],
    {
      cwd: root,
      encoding: "utf8",
      timeout:
        process.env.EIC_AUTH_ORDERS_BROWSER === "1" ||
        process.env.EIC_AUTH_HR_SITES_BROWSER === "1" ||
        process.env.EIC_AUTH_QR_SETTINGS_BROWSER === "1"
          ? 120_000
          : 60_000,
      env: {
        ...process.env,
        EIC_AUTH_LOCAL_TEST: "1",
        ...(anyOrderTest ? { EIC_AUTH_ORDERS_PG_PORT: "6546" } : {}),
      },
    },
  );
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.status !== 0)
    throw new Error(
      result.error?.message || "Native authorization checks failed.",
    );
} catch (error) {
  try {
    process.stderr.write(readFileSync(join(directory, "server.log"), "utf8"));
  } catch {}
  throw error;
} finally {
  if (started)
    run(join(binaries, "pg_ctl"), [
      "-D",
      join(directory, "data"),
      "-m",
      "immediate",
      "-w",
      "stop",
    ]);
}
