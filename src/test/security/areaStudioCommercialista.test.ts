/**
 * Area dello studio: assegnazioni, scadenzario, chiusure e scheda cliente.
 * SQL vero (docs/sql-proposte, non ancora applicato) su un database isolato.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), ALTRO = id(9), TITOLARE = id(2), COLLEGA = id(3), LETTORE = id(4), ESTRANEO = id(5), USCITO = id(6);
const ALFA = id(11), BETA = id(12), GAMMA = id(13), DELTA = id(14);
type Riga = Record<string, unknown>;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, first_name text, last_name text, email text, is_blocked boolean default false);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table companies(id uuid primary key, name text);
  create table accountant_firms(id uuid primary key, status text);
  create table accountant_firm_members(firm_id uuid, user_id uuid, role text, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text);
  create table private.cg_fatture_vendite_iva_fonti(company_id uuid, tipo text, data_emissione date, imponibile_totale numeric, iva_totale numeric, stato text, deleted_at timestamptz);
  create table private.fattura_collisioni_pendenti(company_id uuid);
  create table fatture_ricevute(company_id uuid, tipo_documento text, data_fattura date, imponibile_totale numeric, iva_totale numeric, stato text);
  create table documenti_fiscali(company_id uuid, tipo text, data_emissione date, stato text, sdi_stato text, deleted_at timestamptz);
  create table scadenze(id uuid default gen_random_uuid(), company_id uuid, direction text, description text, status text, amount numeric, paid_amount numeric, due_date date, is_previsionale boolean);
  create table fiscalita_impostazioni_iva(company_id uuid, anno int, periodicita text, regime text);
  create table adempimenti_fiscali(id uuid default gen_random_uuid(), company_id uuid, titolo text, scadenza date, stato text, importo_stimato numeric);
  create table f24_entries(company_id uuid, tributo_descrizione text, importo numeric, stato text, data_scadenza date);
  create table fiscal_reports(company_id uuid, report_type text, status text, period_start date, period_end date);
  create table fiscalita_periodi(company_id uuid, mese date, stato text);
  insert into auth.users select unnest(array['${TITOLARE}','${COLLEGA}','${LETTORE}','${ESTRANEO}','${USCITO}']::uuid[]);
  insert into profiles(id,first_name,last_name,email) values('${TITOLARE}','Anna','Verdi','a@x.it'),('${COLLEGA}','Luca','Neri','l@x.it'),('${LETTORE}',null,null,'lettore@x.it'),('${ESTRANEO}','E','E','e@x.it'),('${USCITO}','U','U','u@x.it');
  insert into companies values('${ALFA}','Alfa'),('${BETA}','Beta'),('${GAMMA}','Gamma'),('${DELTA}','Delta');
  insert into accountant_firms values('${STUDIO}','active'),('${ALTRO}','active');
  insert into accountant_firm_members values('${STUDIO}','${TITOLARE}','owner','active'),('${STUDIO}','${COLLEGA}','collaborator','active'),
   ('${STUDIO}','${LETTORE}','viewer','active'),('${STUDIO}','${USCITO}','collaborator','suspended'),('${ALTRO}','${ESTRANEO}','owner','active');
  insert into accountant_company_access values('${STUDIO}','${ALFA}','active'),('${STUDIO}','${BETA}','active'),('${STUDIO}','${GAMMA}','invited'),('${STUDIO}','${DELTA}','suspended'),('${ALTRO}','${DELTA}','active');
  insert into private.cg_fatture_vendite_iva_fonti values('${ALFA}','fattura','2026-11-05',1000,220,'emessa',null),('${ALFA}','nota_credito','2026-11-20',100,22,'emessa',null),
   ('${ALFA}','fattura','2025-11-05',400,88,'pagata',null),('${ALFA}','fattura','2026-12-01',50,11,'emessa',null);
  insert into fatture_ricevute values('${ALFA}','TD01','2026-11-30',300,66,'letta'),('${ALFA}','TD17','2026-11-30',900,0,'letta'),('${ALFA}','TD04','2026-10-02',-50,-11,'contabilizzata');
  insert into documenti_fiscali values('${ALFA}','fattura','2026-11-30','bozza',null,null),('${ALFA}','fattura','2026-12-02','bozza',null,null),('${ALFA}','fattura','2026-11-03','emessa','NS',null);
  insert into fiscalita_impostazioni_iva values('${ALFA}',2026,'mensile','ordinario');
  insert into fiscal_reports values('${ALFA}','lipe','submitted','2026-11-01','2026-11-30'),('${ALFA}','lipe','draft','2026-10-01','2026-10-31');
  insert into fiscalita_periodi values('${ALFA}','2026-11-01','chiuso');
  insert into adempimenti_fiscali(id,company_id,titolo,scadenza,stato,importo_stimato) values('${id(51)}','${ALFA}','Saldo IRES','2026-12-20','aperto',900),('${id(52)}','${DELTA}','Segreto','2026-12-20','aperto',1);
  insert into f24_entries values('${ALFA}','IVA novembre',500,'da_pagare','2026-12-16'),('${ALFA}','Ritenute',120,'pagato','2026-12-16'),('${ALFA}','Vecchio',9,'annullato','2026-12-16');
  insert into scadenze(company_id,direction,description,status,amount,paid_amount,due_date,is_previsionale) values
   ('${ALFA}','entrata','Rata Rossi','parziale',300,100,'2020-02-01',false),('${ALFA}','entrata','Stima','da_pagare',999,0,'2020-01-01',true),('${ALFA}','uscita','Ferramenta','da_pagare',80,0,'2020-01-01',false);
  `);
  await db.exec(readFileSync("docs/sql-proposte/20291216180000_area_studio_commercialista.sql", "utf8"));
  // Idempotente: rilanciarla non deve rompere niente.
  await db.exec(readFileSync("docs/sql-proposte/20291216180000_area_studio_commercialista.sql", "utf8"));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec("reset role; truncate studio_clienti, studio_attivita, studio_chiusure"));

async function come<T = Riga>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const scadenze = (u = TITOLARE) => come(u, "select * from studio_scadenze($1,'2026-11-01','2027-03-31')", [STUDIO]);
const segna = (u: string, voci: unknown, cambi: unknown) => come(u, "select studio_segna_scadenze($1,$2::jsonb,$3::jsonb)", [STUDIO, JSON.stringify(voci), JSON.stringify(cambi)]);
const IVA = { azienda: ALFA, chiave: "iva:2026-12-16", titolo: "IVA di novembre", scadenza: "2026-12-16" };
const periodo = (u = TITOLARE) => come(u, "select * from studio_chiusura_periodo($1,'2026-11-01','2026-11-30')", [STUDIO]);
const chiudi = (u: string, azienda: string, nota: string | null, stato = "chiusa", revisione = 0, controlli = ["banca"]) =>
  come<{ r: number }>(u, "select studio_salva_chiusura($1,$2,'2026-11-01','2026-11-30',$3,$4,$5,$6) as r", [STUDIO, azienda, controlli, nota, stato, revisione]);

describe("chi entra", () => {
  it("chi non è dello studio, è sospeso, bloccato o anonimo non legge niente", async () => {
    for (const u of [ESTRANEO, USCITO, ""]) {
      for (const sql of ["select * from studio_colleghi($1)", "select * from studio_elenco_clienti($1)", "select * from studio_scadenze($1,'2026-01-01','2026-12-31')",
        "select * from studio_chiusura_periodo($1,'2026-11-01','2026-11-30')", `select * from studio_cliente_andamento($1,'${ALFA}',2026)`, `select * from studio_cliente_scaduti($1,'${ALFA}')`])
        await expect(come(u, sql, [STUDIO])).rejects.toThrow(/Accesso negato/);
    }
    await db.exec(`reset role; update profiles set is_blocked=true where id='${COLLEGA}'`);
    await expect(scadenze(COLLEGA)).rejects.toThrow(/Accesso negato/);
    await db.exec(`reset role; update profiles set is_blocked=false where id='${COLLEGA}'; set role anon`);
    await expect(db.query("select * from studio_colleghi($1)", [STUDIO])).rejects.toThrow(/permission denied/);
  });
  it("le tabelle non si toccano direttamente, nemmeno dal titolare", async () => {
    for (const t of ["studio_clienti", "studio_attivita", "studio_chiusure"]) await expect(come(TITOLARE, `select * from ${t}`)).rejects.toThrow(/permission denied/);
  });
  it("inviti non accettati e deleghe sospese restano fuori da ogni funzione", async () => {
    for (const azienda of [GAMMA, DELTA]) {
      await expect(come(TITOLARE, "select * from studio_cliente_andamento($1,$2,2026)", [STUDIO, azienda])).rejects.toThrow(/Delega non attiva/);
      await expect(come(TITOLARE, "select * from studio_cliente_scaduti($1,$2)", [STUDIO, azienda])).rejects.toThrow(/Delega non attiva/);
      await expect(come(TITOLARE, "select studio_assegna_clienti($1,$2,null)", [STUDIO, [ALFA, azienda]])).rejects.toThrow(/Delega non attiva/);
      await expect(come(TITOLARE, "select studio_nota_cliente($1,$2,'x')", [STUDIO, azienda])).rejects.toThrow(/Delega non attiva/);
      await expect(come(TITOLARE, "select studio_crea_attivita($1,$2,'CU','2027-03-16',null,null,1,1)", [STUDIO, [azienda]])).rejects.toThrow(/Delega non attiva/);
      await expect(segna(TITOLARE, [{ ...IVA, azienda }], { stato: "fatto" })).rejects.toThrow(/Delega non attiva/);
      await expect(chiudi(TITOLARE, azienda, "nota lunga")).rejects.toThrow(/Delega non attiva/);
    }
    expect((await periodo()).map((r) => r.company_id).sort()).toEqual([ALFA, BETA]);
    expect(JSON.stringify(await scadenze())).not.toContain("Segreto");
  });
  it("il lettore consulta ma non scrive", async () => {
    expect((await periodo(LETTORE)).length).toBe(2);
    await expect(segna(LETTORE, [IVA], { stato: "fatto" })).rejects.toThrow(/solo consultare/);
    await expect(chiudi(LETTORE, BETA, null)).rejects.toThrow(/solo consultare/);
    await expect(come(LETTORE, "select studio_nota_cliente($1,$2,'x')", [STUDIO, ALFA])).rejects.toThrow(/solo consultare/);
  });
});

describe("assegnazione dei clienti", () => {
  it("assegna il titolare, non il collaboratore; e solo a chi lavora nello studio", async () => {
    const assegna = (u: string, a: string | null) => come(u, "select studio_assegna_clienti($1,$2,$3)", [STUDIO, [ALFA, BETA], a]);
    await expect(assegna(COLLEGA, COLLEGA)).rejects.toThrow(/titolare o un amministratore/);
    for (const a of [ESTRANEO, USCITO, LETTORE]) await expect(assegna(TITOLARE, a)).rejects.toThrow(/non lavora più/);
    await assegna(TITOLARE, COLLEGA);
    await come(COLLEGA, "select studio_nota_cliente($1,$2,'  Chiama prima delle 9  ')", [STUDIO, ALFA]);
    const righe = await come(COLLEGA, "select * from studio_elenco_clienti($1) order by company_id", [STUDIO]);
    expect(righe).toEqual([{ company_id: ALFA, responsabile: COLLEGA, nota: "Chiama prima delle 9", iva_periodicita: "mensile", iva_regime: "ordinario" }, { company_id: BETA, responsabile: COLLEGA, nota: null, iva_periodicita: null, iva_regime: null }]);
    // Chi lascia lo studio non resta responsabile.
    await db.exec(`reset role; update accountant_firm_members set status='suspended' where user_id='${COLLEGA}'`);
    expect((await come(TITOLARE, "select * from studio_elenco_clienti($1)", [STUDIO])).every((r) => r.responsabile === null)).toBe(true);
    await db.exec(`reset role; update accountant_firm_members set status='active' where user_id='${COLLEGA}'`);
  });
  it("i colleghi hanno nome, o l'email quando manca", async () => {
    expect((await come(COLLEGA, "select nome, sono_io from studio_colleghi($1) order by nome collate \"C\"", [STUDIO]))).toEqual([{ nome: "Anna Verdi", sono_io: false }, { nome: "Luca Neri", sono_io: true }, { nome: "lettore@x.it", sono_io: false }]);
  });
});

describe("scadenzario", () => {
  it("gli F24 dello stesso giorno sono un impegno solo, pagato solo se lo sono tutti", async () => {
    const righe = await scadenze();
    expect(righe.map((r) => [r.origine, r.chiave, r.stato, Number(r.importo)])).toEqual([["azienda", `adempimento:${id(51)}`, "da_fare", 900], ["azienda", "f24:2026-12-16", "da_fare", 620]]);
  });
  it("segnare due volte la stessa scadenza non la raddoppia; riaprirla toglie chi l'aveva chiusa", async () => {
    await segna(COLLEGA, [IVA], { assegnata_a: COLLEGA });
    await segna(TITOLARE, [IVA], { stato: "fatto", nota: "Versata" });
    let mie = (await scadenze()).filter((r) => r.origine === "studio");
    expect(mie).toHaveLength(1);
    expect(mie[0]).toMatchObject({ stato: "fatto", assegnata_a: COLLEGA, nota: "Versata", chiusa_da: "Anna Verdi" });
    await segna(COLLEGA, [{ id: mie[0].id }], { stato: "da_fare" });
    mie = (await scadenze()).filter((r) => r.origine === "studio");
    expect(mie[0]).toMatchObject({ stato: "da_fare", chiusa_da: null, chiusa_il: null, nota: "Versata" });
  });
  it("una voce sbagliata nel gruppo annulla tutto", async () => {
    await expect(segna(TITOLARE, [IVA, { ...IVA, azienda: DELTA }], { stato: "fatto" })).rejects.toThrow();
    expect((await scadenze()).filter((r) => r.origine === "studio")).toEqual([]);
    for (const [voci, cambi] of [[[], { stato: "fatto" }], [[IVA], {}], [[IVA], { stato: "boh" }], [[{ ...IVA, chiave: "x'y" }], { stato: "fatto" }]]) await expect(segna(TITOLARE, voci, cambi)).rejects.toThrow();
  });
  it("le attività a mano si ripetono a fine mese senza sforare, e un altro studio non le tocca", async () => {
    await come(COLLEGA, "select studio_crea_attivita($1,$2,'Estratti conto','2026-12-31',$3,null,1,3)", [STUDIO, [ALFA, BETA, ALFA], COLLEGA]);
    const righe = (await come<{ id: string; scadenza: string }>(TITOLARE, "select id, company_id, scadenza::text from studio_scadenze($1,'2026-11-01','2027-03-31') where origine='studio'", [STUDIO]));
    expect(righe).toHaveLength(6);
    expect([...new Set(righe.map((r) => r.scadenza))].sort()).toEqual(["2026-12-31", "2027-01-31", "2027-02-28"]);
    await expect(come(ESTRANEO, "select studio_elimina_attivita($1,$2)", [ALTRO, righe[0].id])).rejects.toThrow(/non disponibile/);
    await come(COLLEGA, "select studio_elimina_attivita($1,$2)", [STUDIO, righe[0].id]);
    expect((await scadenze()).filter((r) => r.origine === "studio")).toHaveLength(5);
  });
});

describe("chiusura del periodo", () => {
  it("conta solo quello che cade nel periodo", async () => {
    const a = (await periodo()).find((r) => r.company_id === ALFA)!;
    expect([a.emesse, a.ricevute, a.bozze, a.scartate, a.da_contabilizzare, a.senza_importi, a.possibili_doppioni, a.lipe_confermate, a.lipe_inviate, a.mesi_chiusi_azienda].map(Number)).toEqual([2, 1, 1, 1, 1, 0, 0, 1, 1, 1]);
    expect(a).toMatchObject({ stato: "aperta", controlli: [], revisione: 0, iva_periodicita: "mensile" });
  });
  it("con cose aperte serve una nota; chi arriva con una versione vecchia non sovrascrive", async () => {
    await expect(chiudi(COLLEGA, ALFA, null)).rejects.toThrow(/cose aperte/);
    expect((await chiudi(COLLEGA, ALFA, "Bozza da annullare, sentito il cliente"))[0].r).toBe(1);
    await expect(chiudi(TITOLARE, ALFA, "altro testo", "aperta", 0)).rejects.toThrow(/collega/);
    const a = (await periodo()).find((r) => r.company_id === ALFA)!;
    expect(a).toMatchObject({ stato: "chiusa", chiusa_da: "Luca Neri", controlli: ["banca"], fotografia: { bozze: 1, emesse: 2 } });
    // La nota cambiata dal titolare non riscrive chi ha chiuso.
    await chiudi(TITOLARE, ALFA, "Nota corretta", "chiusa", 1);
    expect((await periodo()).find((r) => r.company_id === ALFA)).toMatchObject({ chiusa_da: "Luca Neri", nota: "Nota corretta", revisione: 2 });
    await chiudi(TITOLARE, ALFA, null, "aperta", 2);
    expect((await periodo()).find((r) => r.company_id === ALFA)).toMatchObject({ stato: "aperta", chiusa_da: null, fotografia: null });
    await chiudi(COLLEGA, BETA, null);
  });
  it("niente periodi a caso, futuri o controlli inventati", async () => {
    const salva = (dal: string, al: string, controlli: string[]) => come(TITOLARE, "select studio_salva_chiusura($1,$2,$3,$4,$5,null,'chiusa',0)", [STUDIO, BETA, dal, al, controlli]);
    await expect(salva("2026-11-02", "2026-11-30", [])).rejects.toThrow(/mese o un trimestre/);
    await expect(salva("2026-02-01", "2026-04-30", [])).rejects.toThrow(/mese o un trimestre/);
    await expect(salva("2090-01-01", "2090-01-31", [])).rejects.toThrow(/non è ancora finito/);
    await expect(salva("2026-11-01", "2026-11-30", ["inventato"])).rejects.toThrow();
  });
});

describe("scheda del cliente", () => {
  it("ventiquattro mesi, note di credito in meno, mese chiuso segnato", async () => {
    await chiudi(TITOLARE, ALFA, "Chiuso comunque");
    const righe = await come(LETTORE, "select *, mese::text as m from studio_cliente_andamento($1,$2,2026)", [STUDIO, ALFA]);
    expect(righe).toHaveLength(24);
    const nov = righe.find((r) => r.m === "2026-11-01")!, prima = righe.find((r) => r.m === "2025-11-01")!;
    expect([nov.emesse, nov.emesse_imponibile, nov.emesse_iva, nov.ricevute_imponibile, nov.da_contabilizzare].map(Number)).toEqual([2, 900, 198, 300, 1]);
    expect([nov.chiuso, prima.chiuso, Number(prima.emesse_imponibile)]).toEqual([true, false, 400]);
  });
  it("gli scaduti sono il residuo, senza le stime", async () => {
    expect((await come(TITOLARE, "select verso, descrizione, residuo, quante, totale from studio_cliente_scaduti($1,$2)", [STUDIO, ALFA])).map((r) => [r.verso, r.descrizione, Number(r.residuo), Number(r.quante), Number(r.totale)]))
      .toEqual([["entrata", "Rata Rossi", 200, 1, 200], ["uscita", "Ferramenta", 80, 1, 80]]);
  });
});
