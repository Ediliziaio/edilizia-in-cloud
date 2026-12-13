import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { it, expect } from "vitest";
const profile = "10000000-0000-4000-8000-000000000001";
async function setup() {
  const db = new PGlite();
  await db.exec(`create role anon;create role authenticated;
    create table hr_profili(id uuid primary key,company_id uuid,ore_giornaliere numeric,orario_inizio time,orario_fine time,pausa_pranzo_minuti integer);
    create table hr_contratti_configurati(company_id uuid,profilo_id uuid,valido_dal date,revisione int,dati jsonb);
    create table hr_timbrature(id uuid primary key default gen_random_uuid(),profilo_id uuid,data_evento date,tipo text,ora_evento time);
    create table hr_giornate(company_id uuid,profilo_id uuid,data date,ore_previste numeric,ore_lavorate numeric,ore_pausa numeric,ore_straordinario numeric,prima_entrata time,ultima_uscita time,bloccata boolean default false,updated_at timestamptz,unique(profilo_id,data));`);
  await db.exec(readFileSync("supabase/migrations/20290901460000_hr_orario_pausa.sql", "utf8"));
  await db.exec(`insert into hr_profili values('${profile}','${profile}',8,'07:00','16:00',60,'12:00','13:00')`);
  return db;
}
async function day(db: PGlite, events: string[][]) {
  for (const [tipo, ora] of events) await db.query(`insert into hr_timbrature(profilo_id,data_evento,tipo,ora_evento)values($1,'2026-12-10',$2,$3)`, [profile, tipo, ora]);
  await db.query(`select ricalcola_giornata_hr($1,'2026-12-10')`, [profile]);
  return (await db.query<{ ore_lavorate: string; ore_straordinario: string; ore_pausa: string }>("select * from hr_giornate")).rows[0];
}
it.each([
  ["pausa prevista", [["entrata", "07:00"], ["uscita", "16:00"]], "8.00", "1.00"],
  ["pausa timbrata", [["entrata", "07:00"], ["pausa_inizio", "12:00"], ["pausa_fine", "13:00"], ["uscita", "16:00"]], "8.00", "1.00"],
  ["uscita e rientro", [["entrata", "07:00"], ["uscita", "12:00"], ["entrata", "13:00"], ["uscita", "16:00"]], "8.00", "0.00"],
  ["solo mattina", [["entrata", "07:00"], ["uscita", "11:00"]], "4.00", "0.00"],
  ["pausa parzialmente attraversata", [["entrata", "07:00"], ["uscita", "12:30"]], "5.00", "0.50"],
  ["pausa reale diversa", [["entrata", "07:00"], ["pausa_inizio", "12:00"], ["pausa_fine", "12:30"], ["uscita", "16:00"]], "8.50", "0.50"],
] as const)("calcola %s senza doppio addebito", async (_, events, ore, pausa) => {
  const db = await setup();
  try { const result = await day(db, events.map(e => [...e])); expect(result.ore_lavorate).toBe(ore); expect(result.ore_pausa).toBe(pausa); }
  finally { await db.close(); }
}, 30000);
it("uses dated contractual hours for overtime and never recalculates a closed day", async () => {
  const db = await setup();try {
    await db.query(`insert into hr_contratti_configurati values($1,$1,'2026-01-01',1,$2)`, [profile, JSON.stringify({ minutiSettimana: [0,240,240,240,240,240,0], eccezioni: {} })]);
    const result = await day(db, [["entrata","07:00"],["uscita","16:00"]]);
    expect(result.ore_straordinario).toBe("4.00");
    await db.exec("update hr_giornate set bloccata=true;delete from hr_timbrature");
    expect((await day(db, [])).ore_lavorate).toBe("8.00");
  }finally{await db.close();}
},30000);
it("validates and derives net hours server-side", async () => {
  const db=await setup();try {
    await expect(db.exec("update hr_profili set pausa_pranzo_fine='11:00'")).rejects.toThrow("Pausa fuori");
    await expect(db.exec("update hr_profili set pausa_pranzo_fine=null")).rejects.toThrow("Indica inizio");
    await db.exec("update hr_profili set pausa_pranzo_fine='12:30'");
    const {rows}=await db.query<{ore_giornaliere:string;pausa_pranzo_minuti:number}>("select ore_giornaliere,pausa_pranzo_minuti from hr_profili");
    expect(Number(rows[0].ore_giornaliere)).toBe(8.5);expect(rows[0].pausa_pranzo_minuti).toBe(30);
  }finally{await db.close();}
},30000);
