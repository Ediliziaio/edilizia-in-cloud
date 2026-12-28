/** Un rifiuto di Meta su un messaggio di un'automazione conclusa si salva col motivo; il resto resta protetto. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const id = (n: number) => `30000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const azienda = id(2), contatto = id(3), pipeline = id(4), messaggio = id(5), coda = id(6), sms = id(7);
const CORREZIONE = "supabase/migrations/20300131190000_esiti_consegna_sempre_salvati.sql";
const leggi = (f: string) => readFileSync(f, "utf8");
const rifiuto = `update whatsapp_messages set delivery_status='failed',delivery_error='problema di pagamento sull''account Meta' where id='${messaggio}'`;
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  for (const f of [
    "src/test/fixtures/teamCalendarDatabase.sql", "supabase/migrations/20290311160000_team_calendars_atomic_booking.sql",
    "src/test/fixtures/commercial-booking-database.sql", "src/test/fixtures/commercial-messaging-database.sql",
    "supabase/migrations/20290801123500_commercial_messaging_scope.sql",
  ]) await db.exec(leggi(f));
  await db.exec(`alter table whatsapp_messages add column if not exists delivery_status text, add column if not exists delivery_error text;
    alter table sms_logs add column if not exists status text, add column if not exists error_detail text, add column if not exists cost_eur numeric;`);
}, 60000);
afterAll(async () => { await db?.close(); });
beforeEach(async () => {
  await db.exec(`reset role; truncate whatsapp_messages,sms_logs,sms_messages,marketing_contacts,automation_queue;
    insert into marketing_contacts(id,company_id,first_name,phone) values('${contatto}','${azienda}','Prova','+393331234567');
    insert into automation_queue values('${coda}','${azienda}','contact','${contatto}','{"pipeline_id":"${pipeline}","calendar_id":null,"opportunity_id":null}',true);
    set role service_role;
    insert into whatsapp_messages(id,company_id,contact_id,wa_message_id,direction,from_phone,to_phone,commercial_source_queue_id)
      values('${messaggio}','${azienda}','${contatto}','wamid.x','outbound','390211112222','393331234567','${coda}');
    insert into sms_logs(id,company_id,contact_id,direction,from_number,to_number,commercial_source_queue_id)
      values('${sms}','${azienda}','${contatto}','outbound','390211112222','393331234567','${coda}');
    update automation_queue set allowed=false;`);
});

it("prima della correzione il rifiuto andava perso", async () => {
  await expect(db.exec(rifiuto)).rejects.toThrow("Message source revoked");
});

it("dopo si salvano esito e motivo, per WhatsApp e SMS, e si può rilanciare", async () => {
  await db.exec("reset role");
  for (let i = 0; i < 2; i++) await db.transaction(async (tx) => { await tx.exec(leggi(CORREZIONE)); });
  await db.exec("set role service_role");
  await db.exec(rifiuto);
  await db.exec(`update sms_logs set status='failed',error_detail='[]',cost_eur=0 where id='${sms}'`);
  expect((await db.query("select delivery_status,delivery_error from whatsapp_messages")).rows).toEqual([
    { delivery_status: "failed", delivery_error: "problema di pagamento sull'account Meta" },
  ]);
  // Il destinatario non si cambia passando da un aggiornamento di consegna.
  await expect(db.exec(`update whatsapp_messages set delivery_status='failed',to_phone='393339999999' where id='${messaggio}'`)).rejects.toThrow("Message source revoked");
});
