import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { hrIntegratoDatabaseFixture, HR_INTEGRATED_MIGRATION } from "../fixtures/hrIntegratoDatabase";

const uuid = (n: number) => `10000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const azienda = uuid(600), altra = uuid(601), persona = uuid(602), personaAltra = uuid(603);
const lettore = uuid(604), senzaPermesso = uuid(605);
const dal = "2026-09-01", al = "2026-09-30";
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(hrIntegratoDatabaseFixture());
  await db.exec(`
    alter table public.hr_timbrature add column fonte text, add column lat double precision, add column ip_address text;
    insert into public.profiles(id,company_id) values ('${lettore}','${azienda}'),('${senzaPermesso}','${azienda}');
    insert into private.test_access(company_id,user_id,permissions) values
      ('${azienda}','${lettore}',array['can_view_persone']),('${altra}','${lettore}',array['can_view_persone']),
      ('${azienda}','${senzaPermesso}',array['can_view_costs']);
    insert into public.hr_profili(id,company_id) values ('${persona}','${azienda}'),('${personaAltra}','${altra}');
    insert into public.hr_timbrature(id,company_id,profilo_id,data_evento,ora_evento,tipo,fonte,lat,ip_address)
      select ('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid,'${azienda}','${persona}',
        case when i=502 then date '2026-09-01' else date '2026-09-14' end,
        case when i=501 then time '07:00' else time '08:00' end,'entrata','app',41.0,'192.0.2.1'
      from generate_series(502,1,-1) i;
    insert into public.hr_timbrature(id,company_id,profilo_id,data_evento,ora_evento,tipo,fonte) values
      ('${uuid(510)}','${altra}','${personaAltra}','2026-09-14','08:00','uscita','web'),
      ('${uuid(511)}','${azienda}','${personaAltra}','2026-09-14','08:00','uscita','web'),
      ('${uuid(512)}','${azienda}','${persona}','2026-10-01','08:00','uscita','web');
    alter table public.hr_timbrature enable row level security;
    grant select on public.hr_timbrature to authenticated;
  `);
  await db.exec(readFileSync(HR_INTEGRATED_MIGRATION, "utf8"));
}, 30_000);
afterAll(async () => { await db?.close(); });

beforeEach(async () => {
  await db.exec(`reset role; set test.actor='${lettore}'; set test.company='${azienda}'; set test.blocked='false'; set test.external='false'; set role authenticated;`);
});
function pagina(company: string | null = azienda, start: string | null = dal, end: string | null = al, offset: number | null = 0, limit: number | null = 500) {
  return db.query<{ id: string; profilo_id: string }>("select * from public.hr_timbrature_mensili($1,$2,$3,$4,$5)", [company, start, end, offset, limit]);
}

it("pagina 502 righe su data, ora e ID, restituisce solo sei campi ed esclude profili o timbrature di altre aziende", async () => {
  expect((await db.query("select id from public.hr_timbrature")).rows).toEqual([]);
  const prima = await db.query<{ id: string }>("select * from public.hr_timbrature_mensili($1,$2,$3)", [azienda, dal, al]);
  const seconda = await pagina(azienda, dal, al, 500);
  expect(prima.rows).toHaveLength(500);
  expect(Object.keys(prima.rows[0])).toEqual(["id", "profilo_id", "data_evento", "ora_evento", "tipo", "fonte"]);
  expect(prima.rows[0]).toMatchObject({ profilo_id: persona, ora_evento: "08:00:00", tipo: "entrata", fonte: "app" });
  expect([...prima.rows, ...seconda.rows].map(r => r.id)).toEqual([uuid(502), uuid(501), ...Array.from({ length: 500 }, (_, i) => uuid(i + 1))]);
  expect((await pagina(azienda, dal, al, 502)).rows).toEqual([]);
  expect((await pagina(azienda, dal, dal)).rows.map(r => r.id)).toEqual([uuid(502)]);
  await db.exec(`set test.company='${altra}'`);
  expect((await pagina(altra)).rows.map(r => r.id)).toEqual([uuid(510)]);
});

it("controlla azienda effettiva oltre al permesso HR e nega utenti esterni, bloccati, anonimi o privi di sessione", async () => {
  await expect(pagina(altra)).rejects.toMatchObject({ code: "42501" });
  await expect(pagina(null)).rejects.toMatchObject({ code: "42501" });
  await db.exec(`set test.actor='${senzaPermesso}'`);
  await expect(pagina()).rejects.toMatchObject({ code: "42501" });
  await db.exec(`set test.actor='${lettore}'; set test.external='true'`);
  await expect(pagina()).rejects.toMatchObject({ code: "42501" });
  await db.exec("set test.external='false'; set test.blocked='true'");
  await expect(pagina()).rejects.toMatchObject({ code: "42501" });
  await db.exec("set test.blocked='false'; set test.actor='' ");
  await expect(pagina()).rejects.toMatchObject({ code: "42501" });
  await db.exec(`reset role; set test.actor='${lettore}'; set role anon`);
  await expect(pagina()).rejects.toMatchObject({ code: "42501" });
});

it("rifiuta intervalli a cavallo dei mesi, date infinite e parametri di pagina non validi", async () => {
  const nonValidi: [string | null, string | null, number | null, number | null][] = [
    [null, al, 0, 1], [dal, null, 0, 1], [al, dal, 0, 1], [al, "2026-10-01", 0, 1],
    ["2025-09-01", al, 0, 1], ["infinity", "infinity", 0, 1], [dal, al, -1, 1], [dal, al, null, 1],
    [dal, al, 0, null], [dal, al, 0, 0], [dal, al, 0, 501],
  ];
  for (const [d, a, offset, limit] of nonValidi) await expect(pagina(azienda, d, a, offset, limit)).rejects.toMatchObject({ code: "22023" });
  await expect(pagina(azienda, "2024-02-01", "2024-02-29", 0, 1)).resolves.toMatchObject({ rows: [] });
});
