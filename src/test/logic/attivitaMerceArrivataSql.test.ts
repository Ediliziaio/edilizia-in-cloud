// Migrazione 20300117090400 su un Postgres vero (PGlite): la regola «Primo materiale arrivato» crea l'attività quando la
// merce arriva con una bolla o su un ordine d'acquisto, non solo quando qualcuno cambia lo stato a mano.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const MIGRAZIONE = readFileSync("supabase/migrations/20300117090400_attivita_alla_prima_merce_arrivata.sql", "utf8");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZIENDA, ALTRA, TITOLARE, COMMESSA, CESTINO, ESTRANEA, MATERIALE, LAVORAZIONE, BUTTATO, DEGLI_ALTRI, ORDINE, CHIUSA] = Array.from({ length: 12 }, (_, i) => id(i + 1));
let db: PGlite;
const attivita = async () => (await db.query<{ order_id: string; title: string; assigned_to: string }>("select order_id, title, assigned_to from tasks order by title")).rows;
const ordinata = (articolo: string | null, riga = ORDINE) => db.exec(`insert into purchase_order_items values ('${riga}', ${articolo ? `'${articolo}'` : "null"}, 0)`);
const arriva = (quantita: number) => db.exec(`update purchase_order_items set quantity_received = ${quantita}`);
const bolla = (articolo: string | null, tipo = "ingresso") => db.exec(`insert into ddt_consegne values (gen_random_uuid(), ${articolo ? `'${articolo}'` : "null"}, '${tipo}')`);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated;
    create table profiles(id uuid, company_id uuid, deleted_at timestamptz, is_blocked boolean);
    create table user_roles(user_id uuid, role text);
    create table orders(id uuid primary key, company_id uuid, deleted_at timestamptz, deposit_paid boolean, current_status_id uuid);
    create table order_items(id uuid primary key, order_id uuid, status text, natura_riga text);
    create table order_statuses(id uuid, company_id uuid, name text);
    create table purchase_order_items(id uuid, order_item_id uuid, quantity_received numeric);
    create table ddt_consegne(id uuid, order_item_id uuid, tipo text);
    create table order_task_rules(company_id uuid, event text, owner_id uuid, primary key(company_id, event));
    create table order_task_runs(company_id uuid, event text, origin uuid, occurrence text, primary key(company_id, event, origin, occurrence));
    create table tasks(id uuid default gen_random_uuid(), company_id uuid, order_id uuid, title text not null, notes text, created_by uuid, assigned_to uuid, priority text, status text, category text, due_date date);
    begin; ${MIGRAZIONE} commit; begin; ${MIGRAZIONE} commit;
    create trigger order_task_payment_close after insert or update of deposit_paid,current_status_id on orders for each row execute function order_task_event();
    create trigger order_task_material after insert or update of status,order_id on order_items for each row execute function order_task_event();`);
}, 60_000);
afterAll(() => db?.close());
beforeEach(async () => {
  await db.exec(`
    truncate profiles, user_roles, orders, order_items, order_statuses, purchase_order_items, ddt_consegne, order_task_rules, order_task_runs, tasks;
    insert into profiles values ('${TITOLARE}','${AZIENDA}',null,false); insert into user_roles values ('${TITOLARE}','company_admin');
    insert into order_statuses values ('${CHIUSA}','${AZIENDA}','Conclusa');
    insert into orders values ('${COMMESSA}','${AZIENDA}',null,false,null), ('${CESTINO}','${AZIENDA}',now(),false,null), ('${ESTRANEA}','${ALTRA}',null,false,null);
    insert into order_items values ('${MATERIALE}','${COMMESSA}','da_ordinare','materiale'), ('${LAVORAZIONE}','${COMMESSA}','da_ordinare','lavorazione'),
      ('${BUTTATO}','${CESTINO}','da_ordinare','materiale'), ('${DEGLI_ALTRI}','${ESTRANEA}','da_ordinare','materiale');
    insert into order_task_rules select '${AZIENDA}', e, '${TITOLARE}' from unnest(array['material','deposit','closed']) e;`);
});

const POSA = { order_id: COMMESSA, title: "Materiale disponibile · Verificare quantità e pianificare la posa", assigned_to: TITOLARE };

describe("«Primo materiale arrivato»", () => {
  it("scatta con la conferma di una bolla", async () => {
    await bolla(MATERIALE);
    expect(await attivita()).toEqual([POSA]);
  });
  it("scatta con l'arrivo sull'ordine d'acquisto, non quando si ordina", async () => {
    await ordinata(MATERIALE);
    expect(await attivita()).toEqual([]);
    await arriva(4);
    expect(await attivita()).toEqual([POSA]);
  });
  it("una sola attività per commessa, anche con ordine, bolla e stato scritto insieme", async () => {
    await ordinata(MATERIALE);
    await arriva(4); await bolla(MATERIALE); await arriva(10);
    await db.exec(`update order_items set status = 'in_magazzino' where id = '${MATERIALE}'`);
    expect(await attivita()).toEqual([POSA]);
  });
  it.each([
    ["un reso al fornitore", () => bolla(MATERIALE, "reso")],
    ["una riga della bolla senza articolo", () => bolla(null)],
    ["una lavorazione", () => bolla(LAVORAZIONE)],
    ["una commessa nel cestino", () => bolla(BUTTATO)],
    ["un'azienda che non ha acceso la regola", () => bolla(DEGLI_ALTRI)],
    ["un arrivo corretto al ribasso", async () => { await db.exec(`insert into purchase_order_items values ('${ORDINE}','${MATERIALE}',10)`); await arriva(4); }],
  ])("non scatta per %s", async (_, succede) => {
    await succede();
    expect(await attivita()).toEqual([]);
  });
  it("a regola spenta non crea niente", async () => {
    await db.exec("delete from order_task_rules where event = 'material'");
    await bolla(MATERIALE);
    expect(await attivita()).toEqual([]);
  });
  it("se l'attività non si può creare, l'arrivo resta registrato", async () => {
    await db.exec("alter table tasks add constraint rotta check (title is null)");
    try {
      await bolla(MATERIALE);
      expect((await db.query("select 1 from ddt_consegne")).rows).toHaveLength(1);
      expect(await attivita()).toEqual([]);
    } finally { await db.exec("alter table tasks drop constraint rotta"); }
  });
});

it("le altre regole restano com'erano: stato scritto a mano, acconto, commessa conclusa", async () => {
  await db.exec(`update order_items set status = 'in_magazzino' where id = '${MATERIALE}'; update orders set deposit_paid = true, current_status_id = '${CHIUSA}' where id = '${COMMESSA}';`);
  expect((await attivita()).map((a) => a.title.split(" · ")[0])).toEqual(["Acconto ricevuto", "Fine lavori", "Materiale disponibile"]);
});
