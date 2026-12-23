import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { italianHolidays } from "@/lib/personale/calendarioLavorativo";

const sql = readFileSync("supabase/migrations/20300106090000_festivita_per_tutti.sql", "utf8");
const [vuota, dieci, senzaPersone, nuova] = [1, 2, 3, 4].map((n) => `10000000-0000-4000-8000-00000000000${n}`);
const anno = Number(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Rome", year: "numeric" }).format(new Date()));

async function prepara() {
  const db = new PGlite();
  await db.exec(`create schema private; create role anon; create role authenticated;
    create table companies(id uuid primary key);
    create table hr_profili(id uuid primary key default gen_random_uuid(), company_id uuid references companies(id) on delete cascade);
    create table hr_festivita(id uuid primary key default gen_random_uuid(), company_id uuid not null references companies(id) on delete cascade, data date not null, descrizione text not null, ricorrente boolean default false);
    create table hr_personale_regole(company_id uuid primary key references companies(id) on delete cascade, festivita_fino integer);
    insert into companies values('${vuota}'),('${dieci}'),('${senzaPersone}'),('${nuova}');
    insert into hr_profili(company_id) values('${vuota}'),('${dieci}');`);
  // Il vecchio elenco: dieci feste fisse, senza Pasquetta né San Francesco.
  for (const h of italianHolidays(2025).filter((x) => x.ricorrente)) await db.query("insert into hr_festivita(company_id,data,descrizione,ricorrente) values($1,$2,$3,true)", [dieci, h.data, h.descrizione]);
  await db.exec(`begin;${sql};commit`);
  const feste = async (company: string, a: number) => (await db.query<{ d: string }>(`select distinct case when ricorrente then $2::text||to_char(data,'-MM-DD') else data::text end d from hr_festivita
    where company_id=$1 and (ricorrente or extract(year from data)=$2::int) order by 1`, [company, a])).rows.map((r) => r.d);
  const quante = async (company: string) => (await db.query<{ n: number }>("select count(*)::int n from hr_festivita where company_id=$1", [company])).rows[0].n;
  return { db, feste, quante };
}
const attese = (a: number) => [...new Set(italianHolidays(a).map((h) => h.data))].sort();

it("ogni azienda con personale ha le stesse feste dell'app, quest'anno e il prossimo, senza doppioni", async () => {
  const { db, feste, quante } = await prepara();
  try {
    for (const c of [vuota, dieci]) for (const a of [anno, anno + 1]) expect(await feste(c, a)).toEqual(attese(a));
    expect(await quante(senzaPersone)).toBe(0);
    const prima = await quante(vuota);
    expect(await quante(dieci)).toBe(prima);
    await db.exec(`begin;${sql};commit`); // si può rilanciare
    await db.exec("update hr_personale_regole set festivita_fino=null; select hr_festivita_anno();");
    expect(await quante(vuota)).toBe(prima);
    for (let a = 2027; a <= 2046; a++) expect((await db.query<{ d: string }>("select data::text d from private.hr_feste_nazionali($1) order by 1", [a])).rows.map((r) => r.d), String(a)).toEqual(italianHolidays(a).map((h) => h.data).sort());
  } finally { await db.close(); }
}, 60000);

it("un'azienda nuova riceve il calendario con la prima persona, una volta sola", async () => {
  const { db, feste, quante } = await prepara();
  try {
    await db.query("insert into hr_profili(company_id) values($1),($1)", [nuova]);
    expect(await feste(nuova, anno)).toEqual(attese(anno));
    const n = await quante(nuova);
    await db.query("insert into hr_profili(company_id) values($1)", [nuova]);
    expect(await quante(nuova)).toBe(n);
  } finally { await db.close(); }
}, 60000);

it("una festa tolta dall'azienda resta tolta; se la rimette torna a contare", async () => {
  const { db, feste } = await prepara();
  try {
    const tolte = async () => (await db.query<{ t: string[] }>("select festivita_tolte t from hr_personale_regole where company_id=$1", [vuota])).rows[0].t;
    const rifai = () => db.exec("update hr_personale_regole set festivita_fino=null; select hr_festivita_anno();");
    const pasquetta = italianHolidays(anno).find((h) => h.descrizione.startsWith("Lunedì"))!.data;
    await db.query("delete from hr_festivita where company_id=$1 and (data=$2 or to_char(data,'MM-DD')='10-04')", [vuota, pasquetta]);
    expect((await tolte()).sort()).toEqual(["10-04", "lunedi_angelo"]);
    await rifai();
    expect(await feste(vuota, anno)).not.toContain(`${anno}-10-04`);
    expect(await feste(vuota, anno)).not.toContain(pasquetta);
    expect(await feste(dieci, anno)).toEqual(attese(anno)); // le altre aziende non c'entrano

    await db.query("insert into hr_festivita(company_id,data,descrizione,ricorrente) values($1,$2,'San Francesco d’Assisi',true)", [vuota, `${anno}-10-04`]);
    expect(await tolte()).toEqual(["lunedi_angelo"]);
  } finally { await db.close(); }
}, 60000);

it("una chiusura sopra Natale non sostituisce Natale, e toglierla non lo toglie", async () => {
  const { db, feste } = await prepara();
  try {
    await db.query("insert into hr_festivita(company_id,data,descrizione,ricorrente) select $1,d::date,'Chiusura natalizia',false from generate_series($2::date,$3::date,interval '1 day') d", [nuova, `${anno}-12-24`, `${anno}-12-31`]);
    await db.query("insert into hr_profili(company_id) values($1)", [nuova]);
    expect((await db.query("select 1 from hr_festivita where company_id=$1 and ricorrente and descrizione='Natale'", [nuova])).rows).toHaveLength(1);
    await db.query("delete from hr_festivita where company_id=$1 and descrizione='Chiusura natalizia'", [nuova]);
    expect((await db.query<{ t: string[] }>("select festivita_tolte t from hr_personale_regole where company_id=$1", [nuova])).rows[0].t).toEqual([]);
    expect(await feste(nuova, anno)).toEqual(attese(anno));
  } finally { await db.close(); }
}, 60000);

it("cancellare un'azienda funziona ancora e nessuno dal browser può lanciare il giro", async () => {
  const { db } = await prepara();
  try {
    await db.query("delete from companies where id=$1", [vuota]);
    expect((await db.query("select 1 from hr_personale_regole where company_id=$1", [vuota])).rows).toEqual([]);
    for (const r of ["anon", "authenticated"]) expect((await db.query<{ v: boolean }>("select has_function_privilege($1,'public.hr_festivita_anno()','execute') v", [r])).rows[0].v).toBe(false);
  } finally { await db.close(); }
}, 60000);
