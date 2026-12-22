// @vitest-environment node
import { afterAll, beforeAll, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { chiudeUnaVisita } from "@/lib/manutenzione/visitaDaSegnare";

const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const FILE = "20291231190000_manutenzioni_riparazioni.sql";
const sql = () => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${FILE}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${FILE} non trovata`);
};
let db: PGlite;
const prepara = async (giorno: string) =>
  (await db.query<{ n: number }>(`select private.manutenzione_prepara_visite('${giorno}') n`)).rows[0].n;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create schema private;
    create type ticket_status as enum ('aperto','programmato','risolto','chiuso','annullato','da_fatturare','preventivo_rifiutato');
    create table contratti_manutenzione(id uuid primary key, company_id uuid, stato text, rinnovo_automatico boolean default true, data_scadenza date);
    create table piani_manutenzione(id uuid primary key, company_id uuid, contratto_id uuid, impianto_id uuid, titolo text, attivo boolean default true, prossima_scadenza date, ultima_esecuzione date, tecnico_preferito uuid);
    create table impianti_cliente(id uuid, company_id uuid, customer_id uuid, attivo boolean);
    create table staff_permissions(company_id uuid, user_id uuid);
    create table tickets(id uuid primary key default gen_random_uuid(), company_id uuid, customer_id uuid, subject text, tipo text, status ticket_status, priority text, assigned_to uuid, impianto_id uuid, piano_visita_id uuid, serve_entro date, data_intervento_prevista timestamptz, created_at timestamptz default now());
    alter table tickets add column merce_richiesta boolean, add column motivo_gratuito text;
    create function scheda_commessa() returns jsonb language sql as $f$ select jsonb_agg(jsonb_build_object('id', t.id, 'merce_richiesta', t.merce_richiesta) order by t.id) from public.tickets t $f$;
    create table automation_trigger_events(entity_id text, entity_type text, trigger_event text);
    create table internal_automation_queue(entity_id uuid, entity_type text);
    create table internal_automation_enrollments(entity_id uuid, entity_type text);
    create function avvisa() returns trigger language plpgsql as $f$ begin insert into automation_trigger_events values(new.id::text,'ticket','ticket_created'); insert into internal_automation_queue values(new.id,'ticket'); insert into internal_automation_enrollments values(new.id,'ticket'); return new; end $f$;
    create trigger avvisa after insert on tickets for each row execute function avvisa();
    create unique index visita_aperta_per_piano on tickets(company_id,piano_visita_id) where piano_visita_id is not null and status not in ('risolto','chiuso','annullato','preventivo_rifiutato','da_fatturare');
    create function silvio_prova() returns bigint language sql as $f$ select count(*) from contratti_manutenzione c where lower(c.stato) NOT IN ('cessato', 'annullato', 'disdetto', 'chiuso') $f$;`);
  await db.exec(sql());
  await db.exec(sql()); // idempotente
  await db.exec(`insert into impianti_cliente values('${u(1)}','${u(9)}','${u(8)}',true);
    insert into contratti_manutenzione(id,company_id,stato) values('${u(5)}','${u(9)}','attivo'),('${u(6)}','${u(9)}','terminato');
    insert into staff_permissions values('${u(9)}','${u(7)}');
    insert into piani_manutenzione(id,company_id,contratto_id,impianto_id,titolo,prossima_scadenza,tecnico_preferito) values
      ('${u(11)}','${u(9)}','${u(5)}','${u(1)}','Accesa','2027-01-10','${u(7)}'),
      ('${u(12)}','${u(9)}',null,'${u(1)}','Spenta','2027-01-10',null),
      ('${u(13)}','${u(9)}','${u(6)}','${u(1)}','Contratto cessato','2027-01-10',null),
      ('${u(14)}','${u(9)}',null,'${u(1)}','Arretrata','2026-11-01',null);
    update piani_manutenzione set prepara_intervento = true where titolo <> 'Spenta';`);
}, 30000);
afterAll(() => db.close());

it("il rinnovo nasce spento", async () => {
  expect((await db.query("select bool_or(rinnovo_automatico) r from contratti_manutenzione")).rows).toEqual([{ r: false }]);
});

it("un intervento solo per visita: niente spente, cessate o arretrate, e niente doppioni", async () => {
  expect(await prepara("2026-12-01")).toBe(0); // troppo presto
  expect(await prepara("2027-01-02")).toBe(1);
  expect(await prepara("2027-01-02")).toBe(0);
  expect(await prepara("2027-01-03")).toBe(0);
  // Preparata dal sistema: nessuna automazione dell'azienda parte, quindi nessun messaggio al cliente.
  expect((await db.query("select (select count(*) from automation_trigger_events)+(select count(*) from internal_automation_queue)+(select count(*) from internal_automation_enrollments) n")).rows).toEqual([{ n: 0 }]);
  expect((await db.query("select subject,status,assigned_to,serve_entro::text from tickets")).rows).toEqual([
    { subject: "Manutenzione programmata: Accesa", status: "aperto", assigned_to: u(7), serve_entro: "2027-01-10" }]);
});

it("chiuso o annullato non rinasce; con la scadenza nuova sì", async () => {
  for (const stato of ["annullato", "chiuso"]) {
    await db.exec(`update tickets set status='${stato}'`);
    expect(await prepara("2027-01-04")).toBe(0);
  }
  await db.exec(`update piani_manutenzione set ultima_esecuzione='2027-01-05', prossima_scadenza='2027-07-05' where titolo='Accesa'`);
  expect(await prepara("2027-06-30")).toBe(1);
});

it("una visita già pianificata a mano non si raddoppia", async () => {
  await db.exec(`delete from tickets; insert into tickets(company_id,piano_visita_id,status,created_at) values('${u(9)}','${u(11)}','chiuso','2027-06-20')`);
  expect(await prepara("2027-06-30")).toBe(0);
});

it("la visita registrata con l'intervento ancora aperto non blocca quelle dopo", async () => {
  await db.exec(`delete from tickets; update piani_manutenzione set ultima_esecuzione='2027-07-05', prossima_scadenza='2028-01-05' where titolo='Accesa'`);
  expect(await prepara("2028-01-01")).toBe(1);
  await db.exec(`update piani_manutenzione set ultima_esecuzione='2028-01-04', prossima_scadenza='2028-07-04' where titolo='Accesa'`);
  expect((await db.query("select status, piano_visita_id from tickets")).rows).toEqual([{ status: "aperto", piano_visita_id: null }]);
  expect(await prepara("2028-06-25")).toBe(1);
});

it("un vecchio intervento chiuso senza segnarlo non blocca, uno già in agenda in quei giorni sì", async () => {
  await db.exec(`delete from tickets; insert into tickets(company_id,impianto_id,piano_visita_id,status,created_at) values('${u(9)}','${u(1)}','${u(11)}','chiuso','2028-01-20')`);
  expect(await prepara("2028-06-25")).toBe(1);
  await db.exec(`delete from tickets; insert into tickets(company_id,impianto_id,status,data_intervento_prevista) values('${u(9)}','${u(1)}','aperto','2028-07-02 10:00+02')`);
  expect(await prepara("2028-06-25")).toBe(0);
});

it("un contratto che finisce prima della visita, senza rinnovo, non ne prepara altre", async () => {
  await db.exec(`delete from tickets; update contratti_manutenzione set data_scadenza='2028-06-30', rinnovo_automatico=false where id='${u(5)}'`);
  expect(await prepara("2028-06-25")).toBe(0);
  await db.exec(`update contratti_manutenzione set rinnovo_automatico=true where id='${u(5)}'`);
  expect(await prepara("2028-06-25")).toBe(1);
});

it("Silvio non conta i contratti cessati e la funzione non è chiamabile da fuori", async () => {
  expect((await db.query<{ n: number }>("select silvio_prova() n")).rows).toEqual([{ n: 1 }]);
  const r = await db.query("select has_function_privilege('authenticated','private.manutenzione_prepara_visite(date)','execute') a, has_function_privilege('anon','private.manutenzione_prepara_visite(date)','execute') b");
  expect(r.rows).toEqual([{ a: false, b: false }]);
  const edge = readFileSync("supabase/functions/alert-manutenzione/index.ts", "utf8");
  expect(edge).not.toContain("SERVICE_ROLE");
  expect(edge).toContain("410");
});

it("la scheda della commessa porta il motivo", async () => {
  await db.exec(`delete from tickets; insert into tickets(company_id,motivo_gratuito) values('${u(9)}','cortesia')`);
  const r = await db.query<{ s: { motivo_gratuito: string }[] }>("select scheda_commessa() s");
  expect(r.rows[0].s[0].motivo_gratuito).toBe("cortesia");
});

it("si propone la visita solo passando da aperto a fatto", () => {
  expect(chiudeUnaVisita("programmato", "risolto")).toBe(true);
  expect(chiudeUnaVisita("risolto", "chiuso")).toBe(false);
  expect(chiudeUnaVisita("programmato", "annullato")).toBe(false);
  expect(chiudeUnaVisita("programmato", undefined)).toBe(false);
});
