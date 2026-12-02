import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { createDailyHoursDatabase, HC, HE, HJ, HO, HU } from "../fixtures/dailyHoursDatabase";
import { dailyHoursRegister, type DailyHoursRecord } from "@/lib/orders/dailyHours";
import { orePersoneRapportino } from "@/lib/campo/orePersone";

const day = "2026-10-10";
const version = "2026-01-01T10:00:00.000Z";
const id = (n: number) => `40000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const team = id(300);
let db: Awaited<ReturnType<typeof createDailyHoursDatabase>>;

beforeAll(async () => {
  db = await createDailyHoursDatabase();
  await db.exec(`
    create schema private;
    create function utente_sola_lettura(uuid) returns boolean language sql stable as $$
      select current_setting('test.read_only',true) = 'true'
    $$;
    create table hr_chiusure_mensili(company_id uuid,mese date,stato text);
    create table hr_profili(id uuid primary key, company_id uuid, employee_id uuid, attivo boolean);
    create table external_teams(id uuid primary key,company_id uuid,name text,kind text,is_active boolean);
    create table squadre_componenti(company_id uuid,hr_profilo_id uuid,squadra_id uuid);
    create table rendiconti_giornalieri(id uuid primary key,company_id uuid,order_id uuid,rapportino_id uuid,stato text);
    create table rendiconto_giornaliero_rapportini(rapportino_id uuid,rendiconto_giornaliero_id uuid);
    create table appalto_rendiconto_righe(company_id uuid,order_id uuid,rapportino_id uuid,da_rapportino_id uuid,
      voce_libera_id uuid,rendiconto_giornaliero_id uuid,stato text);
    create table giornale_lavori(company_id uuid,order_id uuid,stato text,source_rapportini_ids uuid[]);
    create table subappaltatori(id uuid,company_id uuid);
    create table mezzi(id uuid,company_id uuid);
    create table avanzamento_dal_rapportino(rapportino_id uuid);
    create function e_amministratore_di(uuid) returns boolean language sql stable as $$ select false $$;
    create table rapportino_voci_libere(id uuid,rapportino_id uuid);
    create table rapportino_modifiche(company_id uuid,order_id uuid,rapportino_id uuid,fatta_da uuid,fatta_da_nome text,motivo text,prima jsonb,dopo jsonb);
    alter table campo_rapportini add column annullato_at timestamptz, add column annullato_da uuid,
      add column firma_cliente_url text, add column firma_operaio_url text,
      add column pdf_url text, add column foto_urls text[], add column campi_extra jsonb default '[]',
      add column materiali_usati jsonb default '[]', add column mezzi_usati jsonb default '[]';
    create table tariffe_test(employee_id uuid, dal date, costo numeric);
    create function private.costo_orario_dipendente_al(e uuid,d date) returns numeric language sql stable as $$
      select coalesce((select costo from public.tariffe_test where employee_id=e and d>=dal order by dal desc limit 1),
        (select costo_orario from public.employees where id=e))
    $$;
    insert into external_teams values ('${team}','${HC}','Squadra gennaio','interna',true);
  `);
  const nativeCost = readFileSync("supabase/migrations/20281004150000_rapportino_conflitto_ore_anticipato.sql","utf8");
  await db.exec(nativeCost.replace("public.costo_orario_dipendente(v_emp.id)","private.costo_orario_dipendente_al(v_emp.id,new.data_lavoro)"));
  const nativeHistory = readFileSync("supabase/migrations/20290115170000_rapportino_correggi_e_storico.sql","utf8");
  await db.exec(nativeHistory.slice(nativeHistory.indexOf("create or replace function public.rapportino_storico_trg"),
    nativeHistory.indexOf("create or replace function public.rapportino_correggi")));
  const nativeCancellation = readFileSync("supabase/migrations/20290112102000_annullare_rapportini.sql","utf8");
  await db.exec(nativeCancellation.slice(
    nativeCancellation.indexOf("create or replace function public.campo_rapportino_annulla"),
    nativeCancellation.indexOf("create or replace function public.ordine_conteggi_viste"),
  ).replace("authenticated, service_role","authenticated"));
  const nativeCorrection = readFileSync("supabase/migrations/20290704300000_rapportino_correggi_tabella_subappaltatori.sql","utf8");
  await db.exec(nativeCorrection.slice(
    nativeCorrection.indexOf("create or replace function public.rapportino_correggi"),
    nativeCorrection.indexOf("-- Collaudo:"),
  ));
  await db.exec(readFileSync("docs/sql-proposte/hr-registro-20261201.sql","utf8"));
  for (let n = 1; n <= 14; n++) {
    await db.query("insert into employees values ($1,$2,null,$3,'Prova',true,50)", [id(n), HC, `Persona ${n}`]);
    await db.query("insert into hr_profili values ($1,$2,$3,true)", [id(100+n), HC, id(n)]);
    if (n <= 10) await db.query("insert into squadre_componenti values ($1,$2,$3)", [HC,id(100+n),team]);
    await db.query("insert into tariffe_test values ($1,'2026-01-01',25),($1,'2026-11-01',50)", [id(n)]);
  }
}, 60_000);

afterAll(async () => { await db?.close(); });

async function save(request: string, person: string, date = day, ordinary = 8, extra = 0, order = HO, squad: string | null = null, hourType: string | null = null) {
  return (await db.query<{ r: { stato: string; da_valorizzare: boolean } }>(
    "select hr_registro_salva_ore($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) r",
    [request,order,person,date,ordinary,extra,"Posa","",squad,hourType],
  )).rows[0].r;
}
async function correction(report: string, timestamp: string, req: string, person: string, date = day, order = HJ, ordinary = 6, extra = 0, hourType: string | null = null) {
  return (await db.query(
    "select hr_registro_rettifica_ore($1,$2,$3,$4,$5,$6,$7,'Trasporto','','Controllo ufficio',$8,$9) r",
    [report,timestamp,order,person,date,ordinary,extra,req,hourType],
  )).rows[0];
}
async function read(date = day) {
  const { rows } = await db.query<{ r: { records: DailyHoursRecord[] } }>(
    "select hr_registro_leggi_ore(null,$1,$1) r", [date],
  );
  return rows[0].r.records;
}
async function totals(person: string) {
  return (await db.query<{ order_id: string; hours_worked: string; total_cost: string }>(
    "select order_id,hours_worked,total_cost from order_employees where employee_id=$1 order by order_id", [person],
  )).rows;
}

it("registra dieci persone e usa la tariffa valida alla data, con retry idempotente e storico squadra", async () => {
  const roster = (await db.query<{ r: { teams: Array<{ employeeIds: string[] }> } }>("select hr_registro_squadre() r")).rows[0].r;
  expect(roster.teams[0].employeeIds).toHaveLength(10);
  for (let n = 1; n <= 10; n++) expect((await save(id(200+n),id(n),day,8,n === 1 ? 2 : 0,HO,team,n === 1 ? "notturno" : null)).stato).toBe("approvato");
  await db.query("update external_teams set name='Squadra rinominata' where id=$1", [team]);
  await db.query("delete from squadre_componenti where hr_profilo_id=$1", [id(101)]);
  await save(id(201),id(1),day,8,2,HO,team,"notturno");
  expect(await totals(id(1))).toEqual([{ order_id: HO, hours_worked: "10", total_cost: "250.00" }]);
  const { lines } = dailyHoursRegister(await read());
  expect(lines).toHaveLength(10);
  expect(lines.find(r => r.employeeId === id(1))).toMatchObject({
    hours: 10, ordinaryHours: 8, overtimeHours: 2, activity: "Posa", hourType: "notturno", cost: 250, team: { id: team, name: "Squadra gennaio" },
  });
});

it("sposta solo la riga rettificata e registra la motivazione e la commessa vecchia", async () => {
  const source = "2026-10-11";
  const prior = await totals(id(1));
  await save(id(301),id(1),source,8,2);
  await save(id(302),id(2),source);
  const oldOther = await totals(id(2));
  const current = (await read(source)).find(r => r.id === id(301))!;
  const destination = "2026-10-12";
  const first = await correction(current.id,current.updated_at,id(410),id(11),destination);
  expect(await correction(current.id,current.updated_at,id(410),id(11),destination)).toEqual(first);
  expect((await totals(id(1))).map(r => [r.order_id, Number(r.hours_worked), Number(r.total_cost)]))
    .toEqual([[HO, Number(prior[0]?.hours_worked ?? 0), Number(prior[0]?.total_cost ?? 0)]]);
  expect(await totals(id(11))).toEqual([{ order_id: HJ, hours_worked: "6", total_cost: "150.00" }]);
  expect(await totals(id(2))).toEqual(oldOther);
  expect((await db.query("select * from rapportino_modifiche where rapportino_id=$1 order by prima ? 'order_id'", [current.id])).rows)
    .toContainEqual(expect.objectContaining({ motivo: "Controllo ufficio", prima: { order_id: HO }, dopo: { order_id: HJ } }));
  await expect(correction(current.id,current.updated_at,id(411),id(11),destination)).rejects.toMatchObject({ code:"PT409" });
});

it("rettifica e traccia la tipologia senza aggiungere ore o premi", async () => {
  const date = "2026-10-19";
  const report = id(415), person = id(9);
  await save(report,person,date,8,2,HO,null,"festivo");
  const before = await totals(person);
  const old = (await read(date))[0];
  await correction(report,old.updated_at,id(416),person,date,HO,8,2,"formazione");
  expect(await totals(person)).toEqual(before);
  expect(dailyHoursRegister(await read(date)).lines[0]).toMatchObject({
    ordinaryHours: 8, overtimeHours: 2, hours: 10, hourType: "formazione", cost: 250,
  });
  const history = (await db.query("select prima,dopo from rapportino_modifiche where rapportino_id=$1", [report])).rows;
  expect(history).toContainEqual({
    prima: { order_id: HO, tipologia_ore: "festivo" },
    dopo: { order_id: HO, tipologia_ore: "formazione" },
  });
});

it("rifiuta duplicati e orari eccessivi senza stornare l'esistente", async () => {
  const source = "2026-10-13";
  await save(id(402),id(2),source);
  await save(id(403),id(3),source);
  const before = await totals(id(2));
  const current = (await read(source)).find(r => r.id === id(402))!;
  await expect(correction(current.id,current.updated_at,id(420),id(3),source,HO)).rejects.toThrow("già ore");
  expect(await totals(id(2))).toEqual(before);
  await expect(save(id(422),id(2),source,8,17,HJ)).rejects.toMatchObject({ code: "22023" });
  await expect(save(id(423),id(2),source,6,0,HJ,null,"inesistente")).rejects.toThrow("Tipologia di ore non valida");
});

it("blocca versione, permessi, sola lettura, altra azienda, firme e mesi chiusi", async () => {
  const source = "2026-10-15";
  await save(id(405),id(3),source);
  const current = (await read(source)).find(r => r.id === id(405))!;
  await db.query("insert into hr_chiusure_mensili values ($1,'2026-09-01','chiuso')", [HC]);
  await expect(save(id(430),id(13),"2026-09-10")).rejects.toThrow("chiuso");
  await expect(correction(current.id,current.updated_at,id(431),id(3),"2026-09-10")).rejects.toThrow("chiuso");
  await db.query("insert into giornale_lavori values ($1,$2,'firmata',array[$3]::uuid[])", [HC,HO,current.id]);
  await expect(correction(current.id,current.updated_at,id(432),id(3),day)).rejects.toThrow("firmato");
  await expect(db.query("select hr_registro_annulla_ore($1,$2)", [current.id,current.updated_at])).rejects.toThrow("firmato");
  await db.exec("select set_config('test.deny_permission','can_edit_orders',false)");
  await expect(save(id(433),id(13))).rejects.toMatchObject({ code: "42501" });
  await db.exec("select set_config('test.deny_permission','',false);select set_config('test.read_only','true',false)");
  await expect(save(id(433),id(13))).rejects.toMatchObject({ code: "42501" });
  await db.exec("select set_config('test.read_only','false',false)");
  await db.query("select set_config('test.company',$1,false)",[id(500)]);
  await expect(correction(current.id,current.updated_at,id(434),id(3))).rejects.toMatchObject({ code: "42501" });
  await db.query("select set_config('test.company',$1,false)",[HC]);
  const removable = id(435);
  await save(removable,id(13),"2026-10-16");
  const control = (await read("2026-10-16"))[0];
  await db.query("select hr_registro_annulla_ore($1,$2)",[removable,control.updated_at]);
  expect(await read("2026-10-16")).toEqual([]);
  expect(Number((await totals(id(13)))[0]?.total_cost)).toBe(0);
});

it("conserva 24 ore aggregate e il documento, poi assegna esattamente le quote senza duplicarle", async () => {
  const source = `campo-rapportini/${HC}/${HO}/originale-${id(700)}.pdf`;
  const report = id(701);
  const date = "2026-10-14";
  const presence = Array.from({ length: 3 }, () => ({ nome: "Ore da attribuire", ore: 8, aggregato_id: "gruppo-a" }));
  await db.query(`insert into campo_rapportini(id,company_id,order_id,user_id,role_type,data_lavoro,ore_lavorate,stato,updated_at,presenze,campi_extra)
    values ($1,$2,$3,$4,'employee',$5,0,'inviato',$6,$7,$8)`,
    [report,HC,HO,HU,date,version,JSON.stringify(presence),JSON.stringify([{ chiave: "__hr_documenti_rapportino_v1", riferimenti: [source] }])]);
  await expect(db.query("update campo_rapportini set presenze='[]' where id=$1", [report])).rejects.toThrow("Attribuisci ore");
  await expect(db.query("update campo_rapportini set campi_extra='[]' where id=$1", [report])).rejects.toThrow("documento originale");
  await db.query("update campo_rapportini set stato='approvato',approvato=true where id=$1", [report]);
  const before = (await read(date))[0];
  expect(orePersoneRapportino(before)).toBe(24);
  expect(dailyHoursRegister([before], [{ id: HE, userId: HU, name: "Redattore" }])).toEqual({
    lines: [], unassigned: [expect.objectContaining({ reportId: report, count: 3, hours: 24, documents: [source] })],
  });
  await expect(db.query("select hr_registro_attribuisci_ore($1,$2,'gruppo-a',array[$3]::uuid[],'Verbale')",[report,version,id(12)]))
    .rejects.toThrow("tutte le presenze");
  await db.query("select hr_registro_attribuisci_ore($1,$2,'gruppo-a',array[$3,$4,$5]::uuid[],'Verbale')",[report,version,id(12),id(13),id(14)]);
  const after = (await read(date))[0];
  expect(orePersoneRapportino(after)).toBe(24);
  expect(after.documenti_origine).toEqual([source]);
  expect(dailyHoursRegister([after])).toMatchObject({ unassigned: [], lines: [
    { employeeId: id(12), hours: 8, cost: 200 }, { employeeId: id(13), hours: 8, cost: 200 }, { employeeId: id(14), hours: 8, cost: 200 },
  ] });
});


it.each([
  ["da_rapportino_id", 1],
  ["testata", 2],
  ["bridge", 3],
] as const)("protegge il legame confermato da %s nelle RPC HR e native", async (kind, index) => {
  const report = id(800 + index), header = id(810 + index);
  const day = `2026-10-2${index}`;
  const person = id(10 + index);
  await save(report,person,day);
  const entered = (await read(day))[0];
  const before = await totals(person);
  await db.query("insert into rendiconti_giornalieri values ($1,$2,$3,$4,'confermato')",
    [header,HC,HO,kind === "testata" ? report : null]);
  if (kind === "bridge") {
    await db.query("insert into rendiconto_giornaliero_rapportini values ($1,$2)", [report,header]);
  } else if (kind === "da_rapportino_id") {
    await db.query(`insert into appalto_rendiconto_righe(company_id,order_id,da_rapportino_id,rendiconto_giornaliero_id,stato)
      values ($1,$2,$3,$4,'in_sal')`, [HC,HO,report,header]);
  }

  await expect(correction(report,entered.updated_at,id(820 + index),person,day,HO)).rejects.toMatchObject({ code: "23514" });
  await expect(db.query("select hr_registro_annulla_ore($1,$2)", [report,entered.updated_at])).rejects.toMatchObject({ code: "23514" });
  await expect(db.query("select campo_rapportino_annulla($1,$2,'Prova')", [report,entered.updated_at])).rejects.toMatchObject({ code: "23514" });
  await expect(db.query(`select rapportino_correggi($1,$2,'{"note":"Correzione nativa"}','Prova')`,
    [report,entered.updated_at])).rejects.toMatchObject({ code: "23514" });
  await expect(db.query("delete from campo_rapportini where id=$1", [report])).rejects.toMatchObject({ code: "23514" });
  expect(await totals(person)).toEqual(before);
  expect((await read(day))[0]).toMatchObject({ stato: "approvato", note: null });
});

it("consente la correzione nativa con rendiconto in bozza ed esclude legami annullati o di ambiti diversi", async () => {
  const report = id(840), day = "2026-10-25";
  await save(report,id(14),day);
  const entered = (await read(day))[0];
  await db.query(`insert into rendiconti_giornalieri values
    ($1,$5,$6,$7,'bozza'),($2,$5,$6,$7,'annullato'),($3,$8,$6,$7,'confermato'),($4,$5,$9,$7,'confermato')`,
  [id(841),id(842),id(843),id(844),HC,HO,report,id(899),HJ]);
  await db.query("insert into rendiconto_giornaliero_rapportini values ($1,$2)", [report,id(841)]);
  await db.query(`insert into appalto_rendiconto_righe(company_id,order_id,da_rapportino_id,rendiconto_giornaliero_id,stato) values
    ($1,$2,$3,$4,'bozza'),($1,$2,$3,$5,'confermata'),($6,$2,$3,$7,'confermata'),($1,$8,$3,$9,'confermata')`,
  [HC,HO,report,id(841),id(842),id(899),id(843),HJ,id(844)]);
  await db.query(`select rapportino_correggi($1,$2,'{"note":"Correzione nativa valida"}','Prova')`,
    [report,entered.updated_at]);
  expect((await read(day))[0]).toMatchObject({ stato: "approvato", note: "Correzione nativa valida" });
});
