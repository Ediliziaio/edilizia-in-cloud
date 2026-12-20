import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(resolve(file), "utf8");
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [company, foreign, user, admin, profile, foreignProfile, employee, foreignEmployee, order, otherOrder, foreignOrder] =
  Array.from({ length: 11 }, (_, i) => id(i + 1));
const [expense, expense2, expenseCard, contract, otherContract, sal, otherSal] =
  Array.from({ length: 7 }, (_, i) => id(i + 12));

let db: PGlite;
const sql = (statement: string) => db.exec(statement);
const select = async <T>(statement: string, args?: unknown[]) => (await db.query<T>(statement, args)).rows;
const authenticate = (actor = user) => sql(`select set_config('test.actor', '${actor}', true); set local role authenticated;`);
const denied = async (call: () => Promise<unknown>, code = "42501") => {
  await sql("savepoint test_denied");
  await expect(call()).rejects.toMatchObject({ code });
  await sql("rollback to savepoint test_denied; release savepoint test_denied;");
};

beforeAll(async () => {
  db = new PGlite();
  const rights = read("supabase/migrations/20290314000002_protezione_economia_collaboratori_ufficio.sql");
  const permissions = read("supabase/migrations/20290708100000_permesso_modifica_persone.sql");
  const km = read("supabase/migrations/20280929210000_rimborso_km.sql");
  const expenses = read("supabase/migrations/20290529110300_campo_spese_costi_e_note_spese.sql");
  const recovery = read("supabase/migrations/20290116250000_rapportini_costi_recuperati_e_giornale_firmato.sql");
  await sql([
    read("src/test/fixtures/hrEconomiaDatabase.sql"),
    rights.slice(rights.indexOf("create or replace function private.office_company_rights"), rights.indexOf("create or replace function private.office_order_rights")),
    permissions.slice(permissions.indexOf("create or replace function public.puo_vedere_persone")),
    km.slice(km.indexOf("create or replace function public.campo_km_suggeriti")),
    read("supabase/migrations/20280929220000_campo_km_mio_giorno.sql"),
    read("supabase/migrations/20290504100700_revisione_note_spese.sql"),
    expenses,
    recovery.slice(recovery.indexOf("create or replace function public.rapportino_costo_recupera"), recovery.indexOf("\ndo $$")),
    "begin;",
    read("docs/sql-proposte/hr-costi-sicurezza-20261201.sql"),
    read("supabase/migrations/20291224113000_sal_squadra_multi_sal.sql"),
    "commit;",
  ].join("\n"));
  await sql(`
    insert into public.profiles values ('${user}', '${company}', 'Persona', 'Sintetica'), ('${admin}', '${company}', 'Admin', 'Sintetico');
    insert into private.test_access(company_id, user_id, permissions, admin) values
      ('${company}', '${user}', array['can_view_persone', 'can_edit_persone', 'can_view_costs'], false),
      ('${company}', '${admin}', '{}', true);
    insert into public.employees(id, company_id, gross_salary, monthly_hours, costo_orario) values
      ('${employee}', '${company}', 2300, 170, 25), ('${foreignEmployee}', '${foreign}', 4300, 170, 70);
    insert into public.hr_profili(id, company_id, employee_id, user_id, nome, cognome, rimborso_km_abilitato) values
      ('${profile}', '${company}', '${employee}', '${user}', 'Persona', 'Sintetica', true),
      ('${foreignProfile}', '${foreign}', '${foreignEmployee}', null, 'Esterno', 'Sintetico', true);
    insert into public.costi_orari_storico values ('${company}', 'dipendente', '${employee}', '2026-10-01', 25),
      ('${company}', 'mezzo', '${id(90)}', '2026-10-01', 70);
    insert into public.orders values ('${order}', '${company}', null, 10), ('${otherOrder}', '${company}', null, 17),
      ('${foreignOrder}', '${foreign}', null, 25);
    insert into private.test_assegnazioni values ('${user}', '${order}');
    insert into public.hr_timbrature values ('${profile}', '2026-10-05', '${order}');
  `);
}, 30000);
afterAll(async () => { await db?.close(); });
beforeEach(() => sql("begin"));
afterEach(() => sql("rollback"));

const getCost = (person = profile) => select<{ details: { stipendio_lordo: number; costo_orario: number } }>(
  "select public.personale_costo($1) as details", [person],
);
const setCost = (person = profile, rate = 30) => select("select public.personale_salva_costo($1, $2::jsonb)", [
  person, JSON.stringify({ costo_orario: rate }),
]);
const rights = (perms: string[], soloLettura = false) => select(
  "update private.test_access set permissions = $1::text[], solo_lettura = $2 where user_id = $3", [perms, soloLettura, user],
);
const titles = () => select<{ tipo: string }>("select tipo from public.costi_orari_storico order by tipo");

describe("Tariffe nominative", () => {
  it("lettura e modifica autorizzate mantengono dati e firma RPC", async () => {
    await authenticate();
    expect((await getCost())[0].details).toMatchObject({ stipendio_lordo: 2300, costo_orario: 25 });
    await setCost();
    expect((await getCost())[0].details.costo_orario).toBe(30);
    expect(await titles()).toEqual([{ tipo: "dipendente" }, { tipo: "mezzo" }]);
  });

  it.each([
    { permissions: ["can_view_persone", "can_edit_persone"] },
    { permissions: ["can_view_costs"] },
  ])("la lettura e la scrittura richiedono HR e Costi ($permissions)", async ({ permissions }) => {
    await rights(permissions);
    await authenticate();
    await denied(() => getCost());
    await denied(() => setCost());
    expect(await titles()).toEqual(permissions.includes("can_view_costs") ? [{ tipo: "mezzo" }] : []);
  });

  it("sola lettura e mancanza di Modifica HR negano la scrittura", async () => {
    await rights(["can_view_persone", "can_view_costs", "can_edit_persone"], true);
    await authenticate();
    expect((await getCost())[0].details.costo_orario).toBe(25);
    await denied(() => setCost());
    await sql("reset role");
    await rights(["can_view_persone", "can_view_costs"]);
    await authenticate();
    await denied(() => setCost());
  });

  it("Costi e Dipendenti consentono lo storico senza dare accesso alla scheda HR", async () => {
    await rights(["can_view_costs", "can_view_employees"]);
    await authenticate();
    expect(await titles()).toEqual([{ tipo: "dipendente" }, { tipo: "mezzo" }]);
    await denied(() => getCost());
  });

  it("cliente esterno, profilo esterno e dipendente collegato di altra azienda sono respinti", async () => {
    await authenticate();
    await denied(() => getCost(foreignProfile));
    await denied(() => setCost(foreignProfile));
    await sql("select set_config('test.external', 'true', true)");
    await denied(() => getCost());
    await denied(() => setCost());
    await sql("reset role; select set_config('test.external', 'false', true)");
    await select("update public.hr_profili set employee_id = $1 where id = $2", [foreignEmployee, profile]);
    await authenticate();
    await denied(() => getCost());
    await denied(() => setCost());
  });

  it("due salvataggi riusano lo stesso dipendente creato al primo salvataggio", async () => {
    await select("update public.hr_profili set employee_id = null where id = $1", [profile]);
    await authenticate();
    await setCost();
    await setCost(profile, 31);
    await sql("reset role");
    expect(await select("select costo_orario from public.employees where user_id = $1", [user])).toEqual([{ costo_orario: "31" }]);
  });

  it("il nuovo costo completa lo snapshot storico del mese aperto e salta il mese chiuso", async () => {
    await select("insert into public.hr_chiusure_mensili values ($1,'2026-10-01','chiuso')", [company]);
    const snapshot = JSON.stringify([{ employee_id: employee, ore: 8, costo: 0 }]);
    await select(
      "insert into public.campo_rapportini(company_id,order_id,data_lavoro,approvato,costo_manodopera,costo_registrato_at,presenze_registrate) "
      + "values ($1,$2,'2026-10-05',true,0,now(),$3::jsonb),($1,$2,'2026-11-05',true,0,now(),$3::jsonb)", [company, order, snapshot],
    );
    await authenticate();
    await setCost();
    await sql("reset role");
    expect(await select("select costo_manodopera from public.campo_rapportini order by data_lavoro")).toEqual([
      { costo_manodopera: "0" }, { costo_manodopera: "200.00" },
    ]);
    expect(await select("select total_cost from public.order_employees")).toEqual([{ total_cost: "200.00" }]);
  });
});

describe("Spese dal cantiere", () => {
  const insertExpense = (which = expense, where = order, byCard = false) => select(
    "insert into public.campo_spese(id, company_id, order_id, importo, giorno, tipo, pagata_con) values ($1,$2,$3,12,'2026-10-05','pedaggio',$4)",
    [which, company, where, byCard ? "carta_aziendale" : "soldi_miei"],
  );
  const approve = (which = expense) => select("update public.campo_spese set stato = 'approvata' where id = $1 returning id", [which]);

  it("protegge commessa, assegnazione e collegamenti contabili già all'invio", async () => {
    await authenticate();
    await denied(() => insertExpense(expense, foreignOrder));
    await denied(() => insertExpense(expense, otherOrder));
    await denied(() => select(
      "insert into public.campo_spese(company_id, importo, company_cost_id) values ($1, 12, $2)", [company, id(91)],
    ));
    await denied(() => select(
      "insert into public.campo_spese(company_id, importo, expense_report_id) values ($1, 12, $2)", [company, id(92)],
    ));
    await insertExpense();
    expect(await approve()).toEqual([]);
  });

  it("il tragitto resta un attributo della stessa spesa con allegato privato", async () => {
    const add = (partenza: string, minuti: number, km: number, foto: string) => select(
      "insert into public.campo_spese(id,company_id,order_id,order_id_partenza,minuti_spostamento,km_spostamento,foto_path,importo,tipo) "
      + "values ($1,$2,$3,$4,$5,$6,$7,12,'indennita_trasferta') returning minuti_spostamento,km_spostamento",
      [expense, company, order, partenza, minuti, km, foto],
    );
    const foto = `${company}/${user}/${expense}.jpg`;
    await authenticate();
    await denied(() => add(foreignOrder, 30, 8.5, foto));
    await denied(() => add(order, 30, 8.5, `${foto}//altra`));
    await denied(() => add(order, 1441, 8.5, foto), "23514");
    await denied(() => add(order, 30, -1, foto), "23514");
    expect(await add(order, 30, 8.5, foto)).toEqual([{ minuti_spostamento: 30, km_spostamento: "8.5" }]);
    await authenticate(admin);
    await approve();
    await sql("reset role");
    expect(await select("select amount from public.company_costs")).toEqual([{ amount: "12.00" }]);
    expect(await select("select amount from public.expense_report_items")).toEqual([{ amount: "12.00" }]);
    expect(await select("select count(*)::int as n from public.order_employees")).toEqual([{ n: 0 }]);
  });

  it("sola lettura non modifica le spese e la decisione conserva l'attore server", async () => {
    await authenticate();
    await insertExpense();
    await sql("reset role");
    await select("update private.test_access set solo_lettura = true where user_id = $1", [admin]);
    await authenticate(admin);
    expect(await approve()).toEqual([]);
    await sql("reset role");
    await select("update private.test_access set solo_lettura = false where user_id = $1", [admin]);
    await authenticate(admin);
    await approve();
    const decision = await select("select deciso_da, deciso_il from public.campo_spese");
    expect(decision).toEqual([{ deciso_da: admin, deciso_il: expect.any(Date) }]);
    await select("update public.campo_spese set deciso_da = $2, deciso_il = '2000-01-01' where id = $1", [expense, user]);
    expect(await select("select deciso_da, deciso_il from public.campo_spese")).toEqual(decision);
  });

  it("il passaggio in Tesoreria rimborsa una volta e la carta non genera una nota spese", async () => {
    await authenticate();
    for (const which of [expense, expense2, expenseCard]) await insertExpense(which, order, which === expenseCard);
    await authenticate(admin);
    for (const which of [expense, expense2, expenseCard, expense]) await approve(which);
    await denied(() => select("update public.campo_spese set stato = 'inviata' where id = $1", [expense]), "22023");
    await denied(() => select("update public.campo_spese set stato = 'rimborsata' where id = $1", [expense]), "22023");
    await sql("reset role");
    expect(await select("select count(*)::int as n, sum(amount) as totale from public.company_costs")).toEqual([{ n: 3, totale: "36.00" }]);
    expect(await select("select count(*)::int as n from public.expense_report_items")).toEqual([{ n: 2 }]);
    const [report] = await select<{ id: string; total_amount: string }>("select id, total_amount from public.expense_reports");
    expect(report.total_amount).toBe("24.00");
    const payment = id(90);
    await select("insert into public.bank_transactions values ($1,$2,'booked','EUR',-24,'2026-11-05')", [payment, company]);
    await authenticate(admin);
    await select("update public.expense_reports set status = 'submitted' where id = $1", [report.id]);
    await select("update public.expense_reports set status = 'approved' where id = $1", [report.id]);
    await select("update public.expense_reports set status = 'reimbursed', reimbursement_transaction_id = $2 where id = $1", [report.id, payment]);
    expect(await select("select stato from public.campo_spese order by id")).toEqual([
      { stato: "rimborsata" }, { stato: "rimborsata" }, { stato: "approvata" },
    ]);
    await sql("reset role");
    expect(await select("select count(*)::int as n from public.company_costs")).toEqual([{ n: 3 }]);
  });

  it("mantiene il suggerimento chilometrico personale e chiude l’helper diretto", async () => {
    await authenticate();
    expect(await select("select * from public.campo_km_mio_giorno('2026-10-05')")).toEqual([
      { km: "20.0", importo: "8.00", tariffa: "0.4", cantieri: 1 },
    ]);
    await denied(() => select("select * from public.campo_km_suggeriti($1, '2026-10-05')", [foreignProfile]));
  });
});

describe("Copertura SAL nel consuntivo", () => {
  const remainder = async () => (await select<{ amount: string }>("select private.sal_sub_da_fatturare($1) as amount", [order]))[0].amount;
  const receive = async (
    cost: string, amount: number, companyOrder = order, costContract = contract, forSal: string | null = sal,
    allocation: { order_id: string; pct: number }[] | null = null, isAdvance = false,
  ) => {
    await select("insert into public.company_costs(id,company_id,order_id,amount,allocations) values ($1,$2,$3,$4,$5::jsonb)",
      [cost, company, companyOrder, amount, JSON.stringify(allocation)]);
    await select("insert into public.fatture_ricevute(company_id,contratto_subappalto_id,sal_subappaltatore_id,company_cost_id,stato,subappalto_acconto) values ($1,$2,$3,$4,'accettata',$5)",
      [company, costContract, forSal, cost, isAdvance]);
  };

  beforeEach(async () => {
    await select("insert into public.contratti_subappalto values ($1,$2,$3),($4,$2,$3)", [contract, company, order, otherContract]);
    await select("insert into public.sal_subappaltatori(id, company_id, contratto_id, stato, importo_lordo) values ($1,$2,$3,'verificato',1000)", [sal, company, contract]);
  });

  it("maturato A di €1.000 resta intero davanti a €600 imputati a B", async () => {
    await receive(id(90), 600, order, otherContract, null);
    await select("insert into public.order_external_teams values ($1,$2,600,0)", [id(91), order]);
    expect(await remainder()).toBe("1000.00");
  });

  it("conta solo la quota ripartita, una volta anche con due riferimenti, e ignora costi annullati", async () => {
    const cost = id(90);
    await receive(cost, 600, otherOrder, contract, sal, [{ order_id: order, pct: 25 }, { order_id: otherOrder, pct: 75 }]);
    await select("insert into public.fatture_ricevute(company_id,contratto_subappalto_id,sal_subappaltatore_id,company_cost_id) values ($1,$2,$3,$4)",
      [company, contract, sal, cost]);
    expect(await remainder()).toBe("850.00");
    await select("update public.company_costs set annullato_il = now() where id = $1", [cost]);
    expect(await remainder()).toBe("1000.00");
  });

  it("un’eccedenza attribuita a un SAL non copre il SAL successivo", async () => {
    await select("insert into public.sal_subappaltatori values ($1,$2,$3,'verificato',600,0)", [otherSal, company, contract]);
    await receive(id(90), 1200);
    expect(await remainder()).toBe("600.00");
  });

  it("copre solo il costo della squadra esplicitamente pagata dalla fattura, una volta", async () => {
    const team = id(91);
    await receive(id(90), 600);
    await select("insert into public.order_external_teams values ($1,$2,488,22)", [team, order]);
    await select("update public.company_costs set order_external_team_id = $1 where id = $2", [team, id(90)]);
    expect(await remainder()).toBe("600.00");
  });

  it("ripartisce un solo plafond netto fra due SAL della squadra", async () => {
    await select("insert into public.sal_subappaltatori(id, company_id, contratto_id, stato, importo_lordo) values ($1,$2,$3,'pagato',500)", [otherSal, company, contract]);
    await receive(id(90), 1000);
    await receive(id(92), 500, order, contract, otherSal);
    await select("insert into public.order_external_teams values ($1,$2,915,22)", [id(91), order]);
    await select("update public.company_costs set order_external_team_id=$1 where id in ($2,$3)", [id(91), id(90), id(92)]);
    expect(await remainder()).toBe("750.00");
    await select("update public.order_external_teams set total_cost=1830 where id=$1", [id(91)]);
    expect(await remainder()).toBe("0.00");
    await select("update public.order_external_teams set total_cost=0 where id=$1", [id(91)]);
    expect(await remainder()).toBe("1500.00");
  });

  it("lascia scoperto il costo che ha riferimenti discordanti verso due contratti", async () => {
    await receive(id(90), 600);
    await select("insert into public.fatture_ricevute(company_id,contratto_subappalto_id,company_cost_id) values ($1,$2,$3)",
      [company, otherContract, id(90)]);
    expect(await remainder()).toBe("1000.00");
  });

  it("l’acconto copre la sola quota già recuperata e attribuita al contratto", async () => {
    await select("update public.sal_subappaltatori set acconto_recuperato = 100 where id = $1", [sal]);
    await receive(id(90), 800);
    await receive(id(91), 250, order, contract, null, null, true);
    expect(await remainder()).toBe("100.00");
  });
});
