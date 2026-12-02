import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { hrIntegratoDatabaseFixture, HR_INTEGRATED_MIGRATION } from "../fixtures/hrIntegratoDatabase";

const id = (n: number) => `50000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [company, otherCompany, admin, hrReader, orderA, orderB, foreignOrder, team] = Array.from({ length: 8 }, (_, i) => id(i + 1));
const crew = Array.from({ length: 10 }, (_, i) => ({ employee: id(10 + i), profile: id(20 + i), report: id(30 + i) }));
const day = "2001-09-30";
const month = "2001-09-01";
const laterDay = "2001-10-01";
let db: PGlite;
const sql = (statement: string) => db.exec(statement);
const query = async <T>(statement: string, values: unknown[] = []) => (await db.query<T>(statement, values)).rows;
const result = async <T>(statement: string, values: unknown[]) => (await query<{ result: T }>(statement, values))[0].result;
const actor = async (user = admin) => {
  await sql("reset role");
  await query("select set_config('test.actor',$1,true)", [user]);
  await sql("set local role authenticated");
};
const reject = async (operation: () => Promise<unknown>, message: string | RegExp) => {
  await sql("savepoint controllo_negato");
  await expect(operation()).rejects.toThrow(message);
  await sql("rollback to savepoint controllo_negato; release savepoint controllo_negato;");
};

beforeAll(async () => {
  db = new PGlite();
  const combined = readFileSync(HR_INTEGRATED_MIGRATION, "utf8");
  await sql(`begin;\n${hrIntegratoDatabaseFixture()}\ncommit;`);
  await sql(`begin;\n${combined}\ncommit;`);
  await sql(`
    insert into public.companies values ('${company}'),('${otherCompany}');
    insert into public.profiles values ('${admin}','${company}','Admin','Prova'),('${hrReader}','${company}','HR','Senza Costi');
    insert into private.test_access(company_id,user_id,permissions,admin) values
      ('${company}','${admin}','{}',true),
      ('${company}','${hrReader}',array['can_view_persone','can_view_orders','can_view_employees','can_view_giornale_lavori'],false);
    insert into public.orders(id,company_id,assigned_to,order_code) values
      ('${orderA}','${company}','${admin}','A'),('${orderB}','${company}','${admin}','B'),('${foreignOrder}','${otherCompany}',null,'Esterna');
    insert into public.external_teams values ('${team}','${company}','Squadra originale','interna',true);
  `);
  for (const [index, person] of crew.entries()) {
    await query("insert into public.employees(id,company_id,first_name,last_name,is_active,costo_orario) values($1,$2,$3,'Prova',true,50)",
      [person.employee, company, `Operaio ${index + 1}`]);
    await query("insert into public.hr_profili(id,company_id,employee_id,nome,cognome,attivo,data_assunzione,data_cessazione,giorni_lavorativi,ore_giornaliere) "
      + "values($1,$2,$3,$4,'Prova',true,$5,$5,array['Dom'],8)", [person.profile, company, person.employee, `Operaio ${index + 1}`, day]);
    await query("insert into public.squadre_componenti values($1,$2,$3)", [company, person.profile, team]);
    await query("insert into public.costi_orari_storico values($1,'dipendente',$2,'2001-09-01',25)", [company, person.employee]);
    await query("insert into public.hr_giornate(company_id,profilo_id,data,stato,anomalia,ore_lavorate,ore_straordinario,ore_previste,source) "
      + "values($1,$2,$3,'presente',false,8,0,8,'manuale')", [company, person.profile, day]);
  }
  // Riesecuzione esatta, con storico/permessi e anagrafiche già presenti.
  await sql(`begin;\n${combined}\ncommit;`);
}, 60_000);

afterAll(async () => { await db?.close(); });
beforeEach(() => sql("begin"));
afterEach(() => sql("rollback"));

const saveHours = (person = crew[0], orderId = orderA, additional = 2) => result<{ stato: string }>(
  "select public.hr_registro_salva_ore($1,$2,$3,$4,8,$5,'Posa','',$6,'notturno') result",
  [person.report, orderId, person.employee, day, additional, team],
);
const overview = (orderId = orderA) => result<{ workedHours: number; laborCost: number | null }>(
  "select public.hr_confronto_ore_commessa($1,$2,$2) result", [orderId, day],
);
const rowVersion = async (report: string) => (await query<{ version: string }>(
  "select updated_at::text version from public.campo_rapportini where id=$1", [report],
))[0].version;
const correct = (report: string, version: string, correction = id(90)) => result(
  "select public.hr_registro_rettifica_ore($1,$2,$3,$4,$5,6,0,'Verifica','','Nuova assegnazione',$6) result",
  [report, version, orderB, crew[0].employee, day, correction],
);
const changeMonth = (revision: number, status: "chiuso" | "aperto") => result(
  "select public.hr_transizione_mese($1,$2,$3,$4,'Verifica del registro integrato') result", [company, month, revision, status],
);

it("rigioca la migrazione intera e collega squadra, costo storico e rendiconto con permessi reali", async () => {
  await actor();
  const roster = await result<{ teams: { employeeIds: string[] }[] }>("select public.hr_registro_squadre() result", []);
  expect(roster.teams[0].employeeIds).toHaveLength(10);
  for (const [index, person] of crew.entries()) {
    expect(await saveHours(person, index === 0 ? orderA : orderB, index === 0 ? 2 : 0)).toMatchObject({ stato: "approvato" });
  }
  expect(await saveHours()).toMatchObject({ stato: "approvato" });
  await sql("reset role");
  expect(await query("select count(*)::int n from public.campo_rapportini")).toEqual([{ n: 10 }]);
  await query("update public.external_teams set name='Squadra rinominata' where id=$1", [team]);
  await query("delete from public.squadre_componenti where hr_profilo_id=$1", [crew[0].profile]);
  await query("insert into public.appalto_rendiconto_righe(company_id,order_id,data,unita_misura,stato,categoria,employee_id,prezzo_unitario,prezzo_a_mano,quantita,importo) "
    + "values($1,$2,$3,'ora','confermata','manodopera',$4,45,true,8,360)", [company, orderA, day, crew[0].employee]);
  await actor();
  expect(await overview()).toMatchObject({ workedHours: 10, laborCost: 250, billableHours: 8, revenue: 360, laborMargin: 110 });
  const register = await result<{ records: unknown[] }>("select public.hr_registro_leggi_ore($1,$2,$2) result", [orderA, day]);
  expect(register.records).toEqual([expect.objectContaining({ squadra: { id: team, name: "Squadra originale" }, ore_straordinario: 2 })]);

  await actor(hrReader);
  expect(await overview()).toMatchObject({ workedHours: 10, laborCost: null, billableHours: null, revenue: null, laborMargin: null });
  await reject(() => overview(foreignOrder), "non consentita");
  await reject(() => query("select public.personale_costo($1)", [crew[0].profile]), "Non puoi vedere il costo");
  const masked = await result<{ records: unknown[] }>("select public.hr_registro_leggi_ore($1,$2,$2) result", [orderA, day]);
  expect(masked.records).toEqual([expect.objectContaining({ presenze_registrate: [{ employee_id: crew[0].employee, ore: 10 }] })]);
});

it("chiusura e rettifica lavorano insieme e un errore dopo lo storno annulla il tentativo", async () => {
  const { report, employee } = crew[0];
  await actor();
  await saveHours();
  expect(await changeMonth(0, "chiuso")).toMatchObject({ stato: "chiuso", revisione: 1 });
  await sql("reset role");
  const version = await rowVersion(report);
  await actor();
  await reject(() => correct(report, version), /chiuso|riapertura/);
  await reject(() => query("select snapshot from public.hr_chiusure_storico"), "permission denied");
  expect(await changeMonth(1, "aperto")).toMatchObject({ stato: "aperto", revisione: 2 });
  await sql(`reset role;
    create function private.test_fail_after_storno() returns trigger language plpgsql as $$
    begin
      if new.order_id <> old.order_id and current_setting('test.fail_rettifica',true)='on' then
        raise exception 'Errore sintetico dopo lo storno';
      end if;
      return new;
    end $$;
    create trigger zz_test_fail_after_storno after update of order_id on public.campo_rapportini
      for each row execute function private.test_fail_after_storno();
  `);
  await actor();
  await sql("set local test.fail_rettifica='on'");
  await reject(() => correct(report, version), "Errore sintetico dopo lo storno");
  expect(await overview()).toMatchObject({ workedHours: 10, laborCost: 250 });
  await sql("set local test.fail_rettifica='off'");
  const updated = await correct(report, version);
  expect(await correct(report, version)).toEqual(updated);
  expect(await overview(orderB)).toMatchObject({ workedHours: 6, laborCost: 150 });
  await sql("reset role");
  expect(await query("select order_id,hours_worked::float8 hours,total_cost::float8 cost from public.order_employees where employee_id=$1 order by order_id", [employee])).toEqual([
    { order_id: orderA, hours: 0, cost: 0 }, { order_id: orderB, hours: 6, cost: 150 },
  ]);
  expect(await query("select stato, revisione from public.hr_chiusure_storico order by revisione")).toEqual([
    { stato: "chiuso", revisione: 1 }, { stato: "aperto", revisione: 2 },
  ]);
});

it("la nuova tariffa recupera lo snapshot di un periodo aperto e conserva il costo del chiuso anche in replica", async () => {
  const { profile, employee } = crew[0];
  const closedReport = id(91), openReport = id(92);
  const presence = JSON.stringify([{ employee_id: employee, ore: 8, costo: 0 }]);
  await query("insert into public.campo_rapportini(id,company_id,order_id,data_lavoro,role_type,stato,approvato,costo_manodopera,costo_registrato_at,presenze,presenze_registrate) "
    + "values($1,$3,$4,$5,'employee','approvato',true,0,now(),$7::jsonb,$7::jsonb),($2,$3,$4,$6,'employee','approvato',true,0,now(),$7::jsonb,$7::jsonb)",
    [closedReport, openReport, company, orderA, day, laterDay, presence]);
  await actor();
  await changeMonth(0, "chiuso");
  await query("select public.personale_salva_costo($1,'{\"costo_orario\":30}'::jsonb)", [profile]);
  await sql("reset role; set local session_replication_role=replica");
  await reject(() => query("update public.campo_rapportini set presenze_registrate='[]' where id=$1", [closedReport]), "riapertura");
  await sql("set local session_replication_role=origin");
  expect(await query("select costo_manodopera from public.campo_rapportini order by data_lavoro")).toEqual([
    { costo_manodopera: "0" }, { costo_manodopera: "200.00" },
  ]);
  expect(await query("select total_cost from public.order_employees where employee_id=$1", [employee])).toEqual([{ total_cost: "200.00" }]);
});

it("recupera ogni quota mancante nella propria fase e conserva gli importi già valorizzati", async () => {
  const { profile, employee } = crew[0], otherEmployee = crew[1].employee;
  const [phase1, phase2, phasePriced] = [id(80), id(81), id(82)];
  const snapshot = JSON.stringify([
    { employee_id: employee, phase_id: phase1, ore: 3, costo: 0, costo_mancante: true },
    { employee_id: employee, phase_id: phase2, ore: 5, costo: 0, costo_mancante: true },
    { employee_id: employee, phase_id: phasePriced, ore: 2, costo: 50 },
    { employee_id: otherEmployee, ore: 2, costo: 50 },
  ]);
  await query("insert into public.campo_rapportini(id,company_id,order_id,data_lavoro,role_type,stato,approvato,costo_manodopera,costo_registrato_at,presenze,presenze_registrate) "
    + "values($1,$2,$3,$4,'employee','approvato',true,100,now(),$5::jsonb,$5::jsonb)", [id(93), company, orderA, day, snapshot]);
  await query("insert into public.order_employees(order_id,employee_id,phase_id,hours_worked,total_cost) values "
    + "($1,$2,$3,3,0),($1,$2,$4,5,0),($1,$2,$5,2,50)", [orderA, employee, phase1, phase2, phasePriced]);

  await actor();
  await query("select public.personale_salva_costo($1,'{\"costo_orario\":30}'::jsonb)", [profile]);
  await sql("reset role");
  expect(await query("select phase_id,hours_worked::float8 ore,total_cost::float8 costo from public.order_employees order by phase_id")).toEqual([
    { phase_id: phase1, ore: 3, costo: 75 }, { phase_id: phase2, ore: 5, costo: 125 }, { phase_id: phasePriced, ore: 2, costo: 50 },
  ]);
  expect(await query("select costo_manodopera::float8 costo,presenze_registrate from public.campo_rapportini")).toEqual([
    { costo: 300, presenze_registrate: [
      { employee_id: employee, phase_id: phase1, ore: 3, costo: 75 },
      { employee_id: employee, phase_id: phase2, ore: 5, costo: 125 },
      { employee_id: employee, phase_id: phasePriced, ore: 2, costo: 50 },
      { employee_id: otherEmployee, ore: 2, costo: 50 },
    ] },
  ]);
});

it("registra prima la nuova decorrenza e lascia senza tariffa le ore precedenti", async () => {
  const { profile, employee } = crew[0];
  const [dates] = await query<{ starts: string; before: string }>(
    "select (now() at time zone 'Europe/Rome')::date::text starts, ((now() at time zone 'Europe/Rome')::date-1)::text before",
  );
  await query("update public.employees set costo_orario=null where id=$1", [employee]);
  await query("delete from public.costi_orari_storico where risorsa_id=$1", [employee]);
  await query("insert into public.costi_orari_storico(company_id,tipo,risorsa_id,valido_dal,costo_orario) "
    + "values($1,'dipendente',$2,'-infinity',null)", [company, employee]);
  const snapshot = JSON.stringify([{ employee_id: employee, ore: 8, costo: 0, costo_mancante: true }]);
  await query("insert into public.campo_rapportini(id,company_id,order_id,data_lavoro,role_type,stato,approvato,costo_manodopera,costo_registrato_at,presenze,presenze_registrate) "
    + "values($1,$3,$4,$5,'employee','approvato',true,0,now(),$7::jsonb,$7::jsonb),($2,$3,$4,$6,'employee','approvato',true,0,now(),$7::jsonb,$7::jsonb)",
    [id(94), id(95), company, orderA, dates.before, dates.starts, snapshot]);
  await actor();
  await query("select public.personale_salva_costo($1,$2::jsonb)", [profile, JSON.stringify({ costo_orario: 25, decorrenza: dates.starts })]);
  await sql("reset role");
  expect(await query("select costo_manodopera::float8 costo from public.campo_rapportini order by data_lavoro")).toEqual([
    { costo: 0 }, { costo: 200 },
  ]);
});

it("il collegamento via rendiconto confermato protegge sia l'editor sia la rettifica delle ore", async () => {
  const { report } = crew[0], header = id(96);
  await actor();
  await saveHours();
  await sql("reset role");
  const version = await rowVersion(report);
  await query("insert into public.rendiconti_giornalieri(id,company_id,order_id,data,stato) values($1,$2,$3,$4,'confermato')",
    [header, company, orderA, day]);
  await query("insert into public.rendiconto_giornaliero_rapportini values($1,$2)", [header, report]);
  await reject(() => query("update public.campo_rapportini set descrizione_lavori='Aggiornata' where id=$1", [report]), "rendiconto confermato");
  await actor();
  await reject(() => correct(report, version), "rendiconto confermato");
  expect(await overview()).toMatchObject({ workedHours: 10, laborCost: 250 });
  await sql("reset role");
  await query("update public.rendiconti_giornalieri set stato='bozza' where id=$1", [header]);
  await actor();
  await correct(report, version);
  expect(await overview(orderB)).toMatchObject({ workedHours: 6, laborCost: 150 });
});
