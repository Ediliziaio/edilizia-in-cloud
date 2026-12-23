/**
 * Proposta 20300119110000_agenzia_identita_e_deleghe su un database in memoria (revisione del
 * 18/12, A1-A4, B12, C13, C14). Il caso che conta di più: il consulente invitato dal cliente X
 * ha X come azienda di casa, e lo staff di X non deve leggere niente del suo lavoro.
 */
import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { come as comeDb, creaDb, id } from "./agenziaDbProva";

const CONS = id(1), STAFF_X = id(2), ADMIN_Y = id(3), MEMBRO = id(4), ESTRANEO = id(5);
const X = id(11), Y = id(12);

let db: PGlite;
const come = <T = Record<string, unknown>>(u: string, sql: string, v: unknown[] = []) => comeDb<T>(db, u, sql, v);

beforeAll(async () => {
  db = await creaDb(["20300119110000_agenzia_identita_e_deleghe.sql"]);
  await db.exec(`
  insert into companies values('${X}','Xilo Infissi',null,null,false),('${Y}','Ypsilon Bagni',null,null,false);
  -- Il consulente è stato invitato da X: X è la sua azienda di casa.
  insert into profiles(id,company_id,first_name,last_name,email) values('${CONS}','${X}','Carlo','Consulente','carlo@studio.it'),
    ('${STAFF_X}','${X}','Sara','StaffX','sara@x.it'),('${ADMIN_Y}','${Y}','Ugo','AdminY','ugo@y.it'),('${MEMBRO}',null,'Marta','Membro','marta@studio.it'),('${ESTRANEO}',null,'Elio','Estraneo','elio@altro.it');
  insert into user_roles values('${STAFF_X}','company_staff'),('${CONS}','company_staff');
  insert into multi_company_access(user_id,company_id,access_role,status) values('${CONS}','${Y}','company_staff','active'),('${STAFF_X}','${X}','company_admin','active'),
    ('${ADMIN_Y}','${Y}','company_admin','active'),('${MEMBRO}','${Y}','company_staff','active'),('${CONS}','${X}','company_admin','active');
  insert into permessi_test select u::uuid, c::uuid, 'can_view_marketing_reports' from (values('${CONS}','${X}'),('${CONS}','${Y}'),('${STAFF_X}','${X}'),('${ADMIN_Y}','${Y}'),('${MEMBRO}','${Y}')) x(u,c);
  insert into marketing_contacts(id,company_id,created_at,source) values('${id(101)}','${X}',now()-interval '2 days','form'),('${id(102)}','${Y}',now()-interval '2 days','form');
  `);
}, 60_000);
afterAll(() => db?.close());

const aziende = async (u: string) => (await come<{ company_id: string }>(u, "select company_id from agenzia_riepilogo_clienti(current_date-29,current_date)")).map((r) => r.company_id).sort();
const salvaAttivita = (u: string, azienda: string, seg: string | null = null, titolo = "Controllare i moduli") =>
  come<{ id: string }>(u, "select agenzia_attivita_salva(null,$1,$2,'appunto interno',null,'mai',null,$3) id", [azienda, titolo, seg]).then((r) => r[0].id);

describe("chi è l'agenzia", () => {
  it("senza un'agenzia si leggono i numeri dei propri clienti, ma non si scrive niente", async () => {
    expect(await aziende(CONS)).toEqual([X, Y].sort());
    await expect(salvaAttivita(CONS, X)).rejects.toThrow(/Nessuna agenzia/);
    await expect(come(CONS, "select agenzia_marchio_salva('Studio','','')")).rejects.toThrow(/Nessuna agenzia/);
    expect((await come<{ r: { agenzia: null } }>(CONS, "select agenzia_io() r"))[0].r.agenzia).toBeNull();
  });

  it("creata l'agenzia, i clienti sono solo quelli che l'hanno delegata", async () => {
    await come(CONS, "select agenzia_crea('Studio Carlo')");
    await expect(come(CONS, "select agenzia_crea('Seconda')")).rejects.toThrow(/già parte/);
    expect(await aziende(CONS)).toEqual([]);
    // Delega: solo un amministratore del cliente. Il consulente è amministratore di X, non di Y.
    await come(CONS, "select agenzia_delega_concedi($1)", [X]);
    await expect(come(CONS, "select agenzia_delega_concedi($1)", [Y])).rejects.toThrow(/amministratore del cliente/);
    const [{ ag }] = await come<{ ag: string }>(CONS, "select (agenzia_io()->'agenzia'->>'id') ag");
    await come(ADMIN_Y, "select agenzia_delega_concedi($1,$2)", [Y, ag]);
    expect(await aziende(CONS)).toEqual([X, Y].sort());
  });

  it("casa = cliente: lo staff di X non legge appunti, attività, colleghi né marchio dell'agenzia", async () => {
    const a = await salvaAttivita(CONS, X);
    await come(CONS, "select agenzia_scheda_salva($1,current_date,10,null,null,null,null,'nota interna su X')", [X]);
    await come(CONS, "select agenzia_marchio_salva('Studio Carlo','info@studio.it','')");
    expect((await come(STAFF_X, "select id from agenzia_attivita_elenco()")).map((r) => r.id)).not.toContain(a);
    expect((await come(STAFF_X, "select note from agenzia_schede(current_date) where company_id=$1", [X]))[0].note).toBeNull();
    expect((await come(STAFF_X, "select nome, salvato from agenzia_marchio()"))[0]).toEqual({ nome: "", salvato: false });
    expect((await come(CONS, "select nome from agenzia_persone()")).map((r) => r.nome)).toEqual(["Carlo Consulente"]);
    await expect(come(STAFF_X, "select agenzia_attivita_segna($1,true)", [a])).rejects.toThrow(/Accesso negato/);
  });
});

describe("membri e deleghe", () => {
  it("il membro vede i clienti delegati a cui ha accesso; uscendo, i suoi accessi si sospendono", async () => {
    await expect(come(MEMBRO, "select agenzia_membro_invita('elio@altro.it')")).rejects.toThrow(/titolare/);
    await come(CONS, "select agenzia_membro_invita('MARTA@studio.it')");
    const [{ io }] = await come<{ io: { agenzia: null; inviti: { id: string }[] } }>(MEMBRO, "select agenzia_io() io");
    expect(io.agenzia).toBeNull();
    await expect(come(ESTRANEO, "select agenzia_invito_rispondi($1,true)", [io.inviti[0].id])).rejects.toThrow(/non trovato/);
    await come(MEMBRO, "select agenzia_invito_rispondi($1,true)", [io.inviti[0].id]);
    expect(await aziende(MEMBRO)).toEqual([Y]);
    const a = (await come<{ id: string }>(CONS, "select agenzia_attivita_salva(null,$1,'Richiamare','',null,'mai',$2) id", [Y, MEMBRO]))[0].id;
    expect((await come(CONS, "select agenzia_membro_togli($1) n", [MEMBRO]))[0].n).toBe(1);
    expect((await db.query<{ status: string }>(`select status from multi_company_access where user_id='${MEMBRO}' and company_id='${Y}'`)).rows[0].status).toBe("suspended");
    expect((await come(CONS, "select assegnata_a from agenzia_attivita_elenco() where id=$1", [a]))[0].assegnata_a).toBeNull();
    await expect(come(CONS, "select agenzia_membro_togli($1)", [CONS])).rejects.toThrow(/senza titolare/);
  });

  it("senza consenso nessuno entra: il titolare non può chiudere fuori l'amministratore di un cliente", async () => {
    // Stessa risposta per un'email che esiste e per una inventata.
    await come(CONS, "select agenzia_membro_invita('ugo@y.it')");
    await come(CONS, "select agenzia_membro_invita('nessuno@inventato.it')");
    await expect(come(CONS, "select agenzia_membro_togli($1)", [ADMIN_Y])).rejects.toThrow(/Non fa parte/);
    expect((await db.query<{ status: string }>(`select status from multi_company_access where user_id='${ADMIN_Y}'`)).rows[0].status).toBe("active");
    const [{ io }] = await come<{ io: { inviti: { id: string }[] } }>(ADMIN_Y, "select agenzia_io() io");
    await come(ADMIN_Y, "select agenzia_invito_rispondi($1,false)", [io.inviti[0].id]);
    expect((await come<{ io: { inviti: unknown[] } }>(ADMIN_Y, "select agenzia_io() io"))[0].io.inviti).toEqual([]);
    await come(CONS, "select agenzia_invito_annulla('nessuno@inventato.it')");
    expect((await come<{ io: { in_attesa: unknown[] } }>(CONS, "select agenzia_io() io"))[0].io.in_attesa).toEqual([]);
  });

  it("revocata la delega il cliente esce dall'area; chi non è né cliente né titolare non revoca", async () => {
    const [{ ag }] = await come<{ ag: string }>(CONS, "select (agenzia_io()->'agenzia'->>'id') ag");
    await expect(come(ESTRANEO, "select agenzia_delega_revoca($1,$2)", [Y, ag])).rejects.toThrow(/Accesso negato/);
    await come(ADMIN_Y, "select agenzia_delega_revoca($1,$2)", [Y, ag]);
    expect(await aziende(CONS)).toEqual([X]);
    // Anche l'accesso del consulente a Y è sospeso: riconcedere la delega non lo riapre da sola.
    expect((await db.query<{ status: string }>(`select status from multi_company_access where user_id='${CONS}' and company_id='${Y}'`)).rows[0].status).toBe("suspended");
    expect((await come(ADMIN_Y, "select agenzia, revocata_il is not null r from agenzia_deleghe_cliente($1)", [Y]))[0]).toEqual({ agenzia: "Studio Carlo", r: true });
    await come(ADMIN_Y, "select agenzia_delega_concedi($1,$2)", [Y, ag]);
  });
});

describe("attività, report ed elenchi", () => {
  it("B12: la stessa segnalazione aperta non nasce due volte, anche col titolo cambiato", async () => {
    const a = await salvaAttivita(CONS, X, "senza-risposta", "Far richiamare i lead");
    expect(await salvaAttivita(CONS, X, "senza-risposta", "Titolo ritoccato")).toBe(a);
    const [r] = await come(CONS, "select segnalazione, totale from agenzia_attivita_elenco() where id=$1", [a]);
    expect(r.segnalazione).toBe("senza-risposta");
    await come(CONS, "select agenzia_attivita_segna($1,true)", [a]);
    expect(await salvaAttivita(CONS, X, "senza-risposta")).not.toBe(a);
    expect((await come(CONS, "select chi_ha_fatto from agenzia_attivita_elenco(true) where id=$1", [a]))[0].chi_ha_fatto).toBe("Carlo Consulente");
  });

  it("C14: il mese in corso risalvato ogni giorno resta un report solo", async () => {
    const salva = (al: string, periodo: string) => come<{ id: string }>(CONS, "select agenzia_report_salva($1,date_trunc('month',current_date)::date,$2::date,'',$3) id", [X, al, periodo]).then((r) => r[0].id);
    const primo = await salva("today", "mese");
    expect(await salva("tomorrow", "mese")).toBe(primo);
    expect(await salva("today", "altro")).not.toBe(primo);
    const elenco = await come(CONS, "select periodo, totale from agenzia_report_elenco($1)", [X]);
    expect(elenco.map((r) => r.periodo).sort()).toEqual(["altro", "mese"]);
    expect(Number(elenco[0].totale)).toBe(2);
  });

  it("C13: le campagne portano i totali calcolati prima del taglio", async () => {
    await db.exec(`insert into mkt_spesa_inserzione(company_id,campagna_id,campagna_nome,giorno,spesa,obiettivo) values('${X}','c1','Uno',current_date-1,100,'OUTCOME_LEADS'),('${X}','c2','Due',current_date-1,50,'OUTCOME_LEADS')`);
    const r = await come(CONS, "select righe_totali, spesa_totale from agenzia_campagne_clienti(current_date-29,current_date)");
    expect(r.map((x) => [Number(x.righe_totali), Number(x.spesa_totale)])).toEqual([[2, 150], [2, 150]]);
  });
});

it("A4: il lavoro dell'agenzia non entra nel backup del cliente; niente aperto ad anon", async () => {
  const escl = (await db.query<{ tabella: string; motivo: string }>("select * from admin_backup_esclusioni()")).rows;
  for (const t of ["agenzia_clienti", "agenzia_obiettivi", "agenzia_report", "agenzia_attivita", "agenzia_marchi", "agenzia_membri", "agenzia_inviti", "agenzia_deleghe"])
    expect(escl.find((e) => e.tabella === t)?.motivo).toMatch(/agenzia/);
  expect(escl.find((e) => e.tabella === "accountant_audit_log")).toBeTruthy();
  const aperte = await db.query("select p.proname from pg_proc p where p.proname like 'agenzia%' and has_function_privilege('anon',p.oid,'execute')");
  expect(aperte.rows).toEqual([]);
  for (const t of ["agenzie", "agenzia_membri", "agenzia_inviti", "agenzia_deleghe"]) await expect(come(CONS, `select * from ${t}`)).rejects.toThrow(/permission denied/);
});
