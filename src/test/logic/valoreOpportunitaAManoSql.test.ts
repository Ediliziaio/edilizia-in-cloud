import { readdirSync, readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

// La migrazione aspetta in migrations-pending finché non viene applicata, poi passa in migrations.
const nome = "_valore_opportunita_scritto_a_mano.sql";
const cartella = ["supabase/migrations-pending", "supabase/migrations"].find((c) => readdirSync(c).some((f) => f.endsWith(nome)))!;
const sql = readFileSync(`${cartella}/${readdirSync(cartella).find((f) => f.endsWith(nome))}`, "utf8");

const az = "00000000-0000-0000-0000-0000000000a1";
const opp = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
let db: PGlite;

const leggi = async (n: number) =>
  Number((await db.query<{ value: string }>(`select value from marketing_opportunities where id='${opp(n)}'`)).rows[0].value);
const preventivo = async (n: number, totale: number, stato = "bozza") => {
  await db.exec(`insert into quotes(opportunity_id, company_id, total, status) values ('${opp(n)}','${az}',${totale},'${stato}')`);
  await db.exec(`select recompute_opportunity_value('${opp(n)}')`);
};
const cambia = async (n: number, set: string) => {
  await db.exec(`update quotes set ${set} where opportunity_id='${opp(n)}'`);
  await db.exec(`select recompute_opportunity_value('${opp(n)}')`);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create table marketing_opportunities(id uuid primary key, company_id uuid, value numeric);
    create table quotes(opportunity_id uuid, company_id uuid, total numeric, status text, deleted_at timestamptz, created_at timestamptz default clock_timestamp(), updated_at timestamptz default clock_timestamp());
    create table rst_progetti(opportunita_id uuid, company_id uuid, totale numeric, totale_imponibile numeric, stato text, deleted_at timestamptz, created_at timestamptz, updated_at timestamptz);
    create table fv_progetti(opportunita_crm_id uuid, company_id uuid, prezzo_vendita_iva_inclusa numeric, prezzo_vendita_manuale numeric, finanziamento_totale_dovuto_eur numeric, stato text, deleted_at timestamptz, created_at timestamptz, updated_at timestamptz);
    create table sr_progetti(opportunita_id uuid, company_id uuid, totale_max numeric, totale_min numeric, stato text, deleted_at timestamptz, created_at timestamptz, updated_at timestamptz);
    insert into marketing_opportunities values ('${opp(1)}','${az}',7800), ('${opp(2)}','${az}',0), ('${opp(3)}','${az}',500);
    insert into quotes(opportunity_id, company_id, total, status) values ('${opp(3)}','${az}',500,'bozza');
  `);
  await db.exec(`begin; ${sql} commit;`);
}, 60000);

describe("valore dell'opportunità", () => {
  it("scritto a mano: un preventivo non accettato non lo sostituisce, quello accettato sì", async () => {
    await preventivo(1, 188);
    expect(await leggi(1)).toBe(7800);
    await cambia(1, "status='accettato'");
    expect(await leggi(1)).toBe(188);
  });
  it("vuoto: segue il preventivo, anche quando cambia", async () => {
    await preventivo(2, 100);
    expect(await leggi(2)).toBe(100);
    await cambia(2, "total=130");
    expect(await leggi(2)).toBe(130);
    await db.exec(`update marketing_opportunities set value=900 where id='${opp(2)}'`);
    await cambia(2, "total=140");
    expect(await leggi(2)).toBe(900);
    // «Usa il valore del preventivo»: torna a seguirlo.
    await db.exec(`update marketing_opportunities set value=140 where id='${opp(2)}'`);
    await cambia(2, "total=150");
    expect(await leggi(2)).toBe(150);
  });
  it("già uguale a un preventivo prima della migrazione: continua a seguirlo", async () => {
    await cambia(3, "total=650");
    expect(await leggi(3)).toBe(650);
  });
});
