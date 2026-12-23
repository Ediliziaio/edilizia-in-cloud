import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { DATI_ESEMPIO_WEBHOOK, esempioAvviso } from "@/lib/webhookEsempi";
import { WEBHOOK_EVENTS } from "@/types/webhooks";

const sql = readFileSync("supabase/migrations/20290311180000_global_webhook_delivery_queue.sql", "utf8");

it("ogni evento ha il suo esempio, e nessun esempio è di troppo", () => {
  expect(Object.keys(DATI_ESEMPIO_WEBHOOK).sort()).toEqual((Object.values(WEBHOOK_EVENTS).flat() as string[]).sort());
  for (const evento of Object.keys(DATI_ESEMPIO_WEBHOOK)) expect(JSON.parse(esempioAvviso(evento)).event).toBe(evento);
});

it("gli esempi non promettono campi che il server non manda", () => {
  const elenco = sql.match(/foreach field in array array\[([^\]]+)\]/)![1];
  const ammessi = new Set([...elenco.matchAll(/'(\w+)'/g)].map((m) => m[1]));
  for (const campo of ["id", "company_id", "status_name", "current_status_id", "previous_stage_id", "previous_status", "previous_date", "previous_time"]) {
    expect(sql).toContain(`'${campo}'`);
    ammessi.add(campo);
  }
  for (const [evento, dati] of Object.entries(DATI_ESEMPIO_WEBHOOK))
    for (const campo of Object.keys(dati)) expect(ammessi.has(campo), `${evento}.${campo}`).toBe(true);
});
