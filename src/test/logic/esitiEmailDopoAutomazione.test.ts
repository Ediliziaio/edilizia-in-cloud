import { readFileSync, readdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

// Consegne e aperture arrivano quando l'automazione che ha spedito l'email è già finita:
// dal 21/12/2026 una sola riga così annullava l'intero lotto di esiti.
const files = [
  'src/test/fixtures/commercial-integration-database.sql',
  'src/test/fixtures/commercial-email-scope.sql',
  'src/test/fixtures/commercial-resource-automation-fields.sql',
  'supabase/migrations/20271111000028_automation_assign_round_robin_state.sql',
  'supabase/migrations/20290311160000_team_calendars_atomic_booking.sql',
  'supabase/migrations/20290801123100_commercial_resource_access.sql',
  'supabase/migrations/20290801123200_commercial_booking_configuration.sql',
  'supabase/migrations/20290801123300_commercial_workflow_isolation.sql',
  'supabase/migrations/20290801123400_commercial_reporting_integrity.sql',
  'supabase/migrations/20290801123500_commercial_messaging_scope.sql',
  'supabase/migrations/20290801123600_commercial_automation_data_scope.sql',
  'src/test/fixtures/commercial-workflow-transitions.sql',
  'supabase/migrations/20290801123900_commercial_workflow_transitions.sql',
  'supabase/migrations/20290801124100_commercial_flow_execution_actor.sql',
  'supabase/migrations/20290801124200_commercial_email_scope.sql',
  'supabase/migrations/20290802130200_commercial_automation_regression_fixes.sql',
];
// La correzione cambia cartella quando viene pubblicata: si cerca per nome.
const correzione = ["supabase/migrations-pending", "supabase/migrations"]
  .flatMap((cartella) => readdirSync(cartella).map((nome) => `${cartella}/${nome}`))
  .find((file) => file.endsWith("esiti_email_dopo_automazione.sql"))!;

const AZIENDA = "20000000-0000-4000-a000-000000000001";
const CODA = "20000000-0000-4000-a000-000000000012";
const ASSENTE = "20000000-0000-4000-a000-000000000099";
let db: PGlite;
const scrivi = (sql: string) => db.exec(`SET ROLE service_role; ${sql}`).finally(() => db.exec("RESET ROLE"));

beforeAll(async () => {
  db = new PGlite();
  for (const file of files) await db.exec(readFileSync(file, "utf8"));
  await db.exec(`ALTER TABLE email_delivery_log ADD COLUMN IF NOT EXISTS subject text, ADD COLUMN IF NOT EXISTS status text,
    ADD COLUMN IF NOT EXISTS delivered_at timestamptz, ADD COLUMN IF NOT EXISTS opened_at timestamptz;
    GRANT ALL ON email_delivery_log TO service_role;`);
  await db.exec(readFileSync(correzione, "utf8"));
}, 60_000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`SET session_replication_role = replica; TRUNCATE email_delivery_log;
    INSERT INTO email_delivery_log(company_id, subject, status, commercial_source_queue_id) VALUES ('${AZIENDA}', 'coda chiusa', 'sent', '${CODA}');
    INSERT INTO email_delivery_log(company_id, subject, status, commercial_calendar_id) VALUES ('${AZIENDA}', 'calendario cancellato', 'sent', '${ASSENTE}');
    SET session_replication_role = origin;`);
});

it("registra gli esiti anche a coda chiusa o con il calendario cancellato", async () => {
  await scrivi("UPDATE email_delivery_log SET delivered_at = now(), opened_at = now(), status = 'delivered'");
  const { rows } = await db.query<{ n: number }>("SELECT count(*)::int n FROM email_delivery_log WHERE delivered_at IS NOT NULL AND opened_at IS NOT NULL");
  expect(rows[0].n).toBe(2);
});

it("continua a vietare tutto ciò che non è un esito", async () => {
  await expect(scrivi("UPDATE email_delivery_log SET subject = 'altro' WHERE subject = 'coda chiusa'")).rejects.toThrow(/execution revoked/);
  await expect(scrivi("UPDATE email_delivery_log SET delivered_at = now(), subject = 'altro' WHERE subject = 'calendario cancellato'")).rejects.toThrow(/calendar unavailable/);
  await expect(scrivi(`INSERT INTO email_delivery_log(company_id, subject, commercial_source_queue_id) VALUES ('${AZIENDA}', 'nuova', '${CODA}')`)).rejects.toThrow(/execution revoked/);
});
