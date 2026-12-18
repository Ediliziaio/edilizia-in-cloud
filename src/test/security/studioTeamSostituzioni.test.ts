/**
 * Team dello studio: sostituzioni, passaggio del lavoro, disattivazione.
 * SQL vero (docs/sql-proposte 20291216180000 → 20291217120000 → 20291217140000, non ancora applicato) su un database isolato.
 * Il punto che conta di più: un collega disattivato è fuori dall'area dello studio, subito e per ogni funzione.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), TITOLARE = id(2), COLLEGA = id(3), LETTORE = id(4), ADMIN = id(7), NUOVO = id(8), ADMIN2 = id(10);
const ALFA = id(11), BETA = id(12);
type Riga = Record<string, unknown>;
const oggi = () => new Date(Date.now() + 3_600_000).toISOString().slice(0, 10); // Europa/Roma, abbastanza per le prove
const fra = (g: number) => new Date(Date.now() + 3_600_000 + g * 86_400_000).toISOString().slice(0, 10);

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
  -- Le tabelle che le funzioni SQL dello studio leggono: vuote, servono solo a crearle.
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
  insert into auth.users select unnest(array['${TITOLARE}','${COLLEGA}','${LETTORE}','${ADMIN}','${NUOVO}','${ADMIN2}']::uuid[]);
  insert into profiles(id,first_name,last_name) values('${TITOLARE}','Anna','Verdi'),('${COLLEGA}','Marco','Testa'),('${LETTORE}','Sara','L'),
   ('${ADMIN}','Ada','Admin'),('${NUOVO}','Luca','Ferri'),('${ADMIN2}','Bea','Admin');
  insert into companies values('${ALFA}','Alfa'),('${BETA}','Beta');
  insert into accountant_firms values('${STUDIO}','active');
  insert into accountant_company_access values('${STUDIO}','${ALFA}','active'),('${STUDIO}','${BETA}','active');
  `);
  for (const f of ["20291216180000_area_studio_commercialista", "20291217120000_studio_revisione_mese", "20291217140000_studio_team_sostituzioni"])
    await db.exec(readFileSync(`docs/sql-proposte/${f}.sql`, "utf8"));
  // Idempotente: rilanciare il file del team non deve rompere niente.
  await db.exec(readFileSync("docs/sql-proposte/20291217140000_studio_team_sostituzioni.sql", "utf8"));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec(`reset role; truncate studio_clienti, studio_attivita, studio_revisione_controlli, studio_sostituzioni;
  truncate accountant_firm_members;
  insert into accountant_firm_members values('${STUDIO}','${TITOLARE}','owner','active'),('${STUDIO}','${COLLEGA}','collaborator','active'),
   ('${STUDIO}','${LETTORE}','viewer','active'),('${STUDIO}','${ADMIN}','admin','active'),('${STUDIO}','${NUOVO}','collaborator','active'),
   ('${STUDIO}','${ADMIN2}','admin','active');`));

async function come<T = Riga>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const sostituisci = (u: string, assente: string, sostituto: string, dal = oggi(), al = fra(10)) =>
  come(u, "select studio_crea_sostituzione($1,$2,$3,$4::date,$5::date,'Ferie') as id", [STUDIO, assente, sostituto, dal, al]);
const colleghi = (u = TITOLARE) => come<{ user_id: string; sostituisce: string[]; sostituito_da: string | null; assente_al: string | null }>(u, "select * from studio_colleghi($1)", [STUDIO]);
const lavoroDi = async (chi: string) => {
  await db.exec("reset role");
  const q = (sql: string) => db.query<{ n: number }>(sql, [chi]).then((r) => Number(r.rows[0].n));
  return {
    clienti: await q("select count(*) n from studio_clienti where responsabile=$1"),
    attivita: await q("select count(*) n from studio_attivita where assegnata_a=$1 and stato in ('da_fare','in_corso')"),
    controlli: await q("select count(*) n from studio_revisione_controlli where assegnato_a=$1 and stato not in ('verificato','non_applicabile')"),
  };
};
const conLavoro = () => db.exec(`reset role;
  insert into studio_clienti(firm_id,company_id,responsabile) values('${STUDIO}','${ALFA}','${COLLEGA}'),('${STUDIO}','${BETA}','${COLLEGA}');
  insert into studio_attivita(firm_id,company_id,titolo,scadenza,stato,assegnata_a) values
   ('${STUDIO}','${ALFA}','Estratti conto','2026-12-20','da_fare','${COLLEGA}'),('${STUDIO}','${ALFA}','Fatta','2026-12-01','fatto','${COLLEGA}');
  insert into studio_revisione_controlli(firm_id,company_id,dal,al,controllo,stato,assegnato_a) values
   ('${STUDIO}','${ALFA}','2026-11-01','2026-11-30','banca','in_lavorazione','${COLLEGA}'),('${STUDIO}','${ALFA}','2026-11-01','2026-11-30','f24','verificato','${COLLEGA}');`);

describe("collega disattivato", () => {
  it("dopo la disattivazione non entra più in nessuna funzione dello studio, e sparisce dal team", async () => {
    await conLavoro();
    expect(await colleghi(COLLEGA)).toHaveLength(6);
    const [{ esito }] = await come<{ esito: Record<string, number> }>(TITOLARE, "select studio_disattiva_collega($1,$2,$3) as esito", [STUDIO, COLLEGA, NUOVO]);
    expect(esito).toEqual({ clienti: 2, attivita: 1, controlli: 1 });
    for (const sql of ["select * from studio_colleghi($1)", "select * from studio_elenco_clienti($1)", "select * from studio_sostituzioni($1)",
      "select * from studio_carico_colleghi($1,'2026-11-01','2026-11-30')", "select * from studio_perimetro_clienti($1)",
      "select * from studio_revisione_controlli($1,'2026-11-01','2026-11-30')"])
      await expect(come(COLLEGA, sql, [STUDIO])).rejects.toThrow(/Accesso negato/);
    expect((await colleghi()).map((c) => c.user_id)).not.toContain(COLLEGA);
    await db.exec("reset role");
    expect((await db.query("select status from accountant_firm_members where user_id=$1", [COLLEGA])).rows).toEqual([{ status: "suspended" }]);
    // Il lavoro (aperto) è passato; il concluso resta a nome di chi l'ha fatto.
    expect(await lavoroDi(NUOVO)).toEqual({ clienti: 2, attivita: 1, controlli: 1 });
    expect(await lavoroDi(COLLEGA)).toEqual({ clienti: 0, attivita: 0, controlli: 0 });
  });

  it("le sue sostituzioni si chiudono, in tutti e due i versi", async () => {
    await sostituisci(TITOLARE, COLLEGA, NUOVO);
    await sostituisci(TITOLARE, ADMIN, COLLEGA, fra(20), fra(25));
    await come(TITOLARE, "select studio_disattiva_collega($1,$2,null)", [STUDIO, COLLEGA]);
    expect(await come(TITOLARE, "select * from studio_sostituzioni($1)", [STUDIO])).toEqual([]);
    expect((await colleghi()).find((c) => c.user_id === NUOVO)?.sostituisce ?? []).toEqual([]);
  });

  it("nessuno disattiva sé stesso o il titolare; un amministratore non disattiva un amministratore; un collaboratore non disattiva nessuno", async () => {
    await expect(come(TITOLARE, "select studio_disattiva_collega($1,$2,null)", [STUDIO, TITOLARE])).rejects.toThrow(/te stesso/);
    await expect(come(ADMIN, "select studio_disattiva_collega($1,$2,null)", [STUDIO, TITOLARE])).rejects.toThrow(/titolare non si disattiva/);
    await expect(come(ADMIN, "select studio_disattiva_collega($1,$2,null)", [STUDIO, ADMIN2])).rejects.toThrow(/solo il titolare/);
    await expect(come(NUOVO, "select studio_disattiva_collega($1,$2,null)", [STUDIO, COLLEGA])).rejects.toThrow(/titolare e gli amministratori/);
    await expect(come(LETTORE, "select studio_disattiva_collega($1,$2,null)", [STUDIO, COLLEGA])).rejects.toThrow(/titolare e gli amministratori/);
    await come(TITOLARE, "select studio_disattiva_collega($1,$2,null)", [STUDIO, ADMIN2]);
    await expect(come(ADMIN, "select studio_disattiva_collega($1,$2,$3)", [STUDIO, COLLEGA, ADMIN2])).rejects.toThrow(/non lavora più nello studio/);
    await expect(come(TITOLARE, "select studio_disattiva_collega($1,$2,null)", [STUDIO, ADMIN2])).rejects.toThrow(/non è attiva/);
  });
});

describe("sostituzioni", () => {
  it("il sostituto segue i clienti dell'assente solo nei giorni scelti", async () => {
    await conLavoro();
    await sostituisci(TITOLARE, COLLEGA, NUOVO);
    await sostituisci(TITOLARE, ADMIN, COLLEGA, fra(20), fra(25)); // futura: oggi non conta
    const c = await colleghi(NUOVO);
    expect(c.find((x) => x.user_id === NUOVO)?.sostituisce).toEqual([COLLEGA]);
    const assente = c.find((x) => x.user_id === COLLEGA)!;
    expect(assente.sostituito_da).toBe(NUOVO);
    expect(new Date(assente.assente_al as unknown as string).toISOString().slice(0, 10)).toBe(fra(10));
    expect(c.find((x) => x.user_id === COLLEGA)?.sostituisce).toEqual([]);
    await db.exec("reset role");
    const segue = (u: string) => db.query<{ s: boolean }>("select private.studio_segue_cliente($1,$2,$3) s", [STUDIO, ALFA, u]).then((r) => r.rows[0].s);
    expect(await segue(COLLEGA)).toBe(true);
    expect(await segue(NUOVO)).toBe(true);
    expect(await segue(ADMIN)).toBe(false);
  });

  it("niente sovrapposizioni, catene, lettori come sostituti, date sbagliate; la decidono solo titolare e amministratori", async () => {
    await sostituisci(TITOLARE, COLLEGA, NUOVO);
    await expect(sostituisci(TITOLARE, COLLEGA, ADMIN, fra(5), fra(15))).rejects.toThrow(/già un sostituto/);
    await expect(sostituisci(TITOLARE, NUOVO, ADMIN, fra(2), fra(3))).rejects.toThrow(/sostituisce qualcuno/);
    await expect(sostituisci(TITOLARE, ADMIN, COLLEGA, fra(2), fra(3))).rejects.toThrow(/sostituto è assente/);
    await expect(sostituisci(TITOLARE, ADMIN, LETTORE)).rejects.toThrow(/non lavora più nello studio/);
    await expect(sostituisci(TITOLARE, ADMIN, ADMIN)).rejects.toThrow(/due persone diverse/);
    await expect(sostituisci(TITOLARE, ADMIN, NUOVO, fra(-20), fra(-10))).rejects.toThrow(/Date non valide/);
    await expect(sostituisci(TITOLARE, ADMIN, NUOVO, oggi(), fra(400))).rejects.toThrow(/Date non valide/);
    await expect(sostituisci(NUOVO, ADMIN, COLLEGA, fra(30), fra(31))).rejects.toThrow(/titolare e gli amministratori/);
    await sostituisci(ADMIN, TITOLARE, ADMIN2, fra(30), fra(31));
  });

  it("annullata, il sostituto torna a seguire solo i suoi", async () => {
    const [{ id: s }] = await sostituisci(TITOLARE, COLLEGA, NUOVO) as { id: string }[];
    await expect(come(NUOVO, "select studio_annulla_sostituzione($1,$2)", [STUDIO, s])).rejects.toThrow(/titolare e gli amministratori/);
    await come(ADMIN, "select studio_annulla_sostituzione($1,$2)", [STUDIO, s]);
    expect((await colleghi()).find((x) => x.user_id === NUOVO)?.sostituisce).toEqual([]);
  });
});

describe("passa il lavoro e carico", () => {
  it("sposta solo ciò che si sceglie, e solo il lavoro aperto", async () => {
    await conLavoro();
    const [{ esito }] = await come<{ esito: Record<string, number> }>(ADMIN, "select studio_passa_lavoro($1,$2,$3,true,false,true) as esito", [STUDIO, COLLEGA, NUOVO]);
    expect(esito).toEqual({ clienti: 2, attivita: 0, controlli: 1 });
    expect(await lavoroDi(COLLEGA)).toEqual({ clienti: 0, attivita: 1, controlli: 0 });
    await db.exec("reset role");
    expect((await db.query("select revisione from studio_revisione_controlli where controllo='banca'")).rows).toEqual([{ revisione: 2 }]);
  });

  it("non passa a un lettore o a chi è fuori, e non lo decide un collaboratore", async () => {
    await conLavoro();
    await expect(come(TITOLARE, "select studio_passa_lavoro($1,$2,$3,true,true,true)", [STUDIO, COLLEGA, LETTORE])).rejects.toThrow(/non lavora più nello studio/);
    await expect(come(TITOLARE, "select studio_passa_lavoro($1,$2,$3,false,false,false)", [STUDIO, COLLEGA, NUOVO])).rejects.toThrow(/cosa passare/);
    await expect(come(NUOVO, "select studio_passa_lavoro($1,$2,$3,true,true,true)", [STUDIO, COLLEGA, NUOVO])).rejects.toThrow(/titolare e gli amministratori/);
    expect(await lavoroDi(COLLEGA)).toEqual({ clienti: 2, attivita: 1, controlli: 1 });
  });

  it("il carico conta clienti, attività aperte e controlli non conclusi del periodo", async () => {
    await conLavoro();
    const righe = await come<{ user_id: string; clienti: number; attivita_aperte: number; controlli_aperti: number }>(NUOVO,
      "select * from studio_carico_colleghi($1,'2026-11-01','2026-11-30')", [STUDIO]);
    expect(righe.find((r) => r.user_id === COLLEGA)).toMatchObject({ clienti: 2, attivita_aperte: 1, controlli_aperti: 1 });
    expect(righe.find((r) => r.user_id === NUOVO)).toMatchObject({ clienti: 0, attivita_aperte: 0, controlli_aperti: 0 });
  });

  it("anon non chiama niente e la tabella delle sostituzioni non si legge direttamente", async () => {
    await expect(come(TITOLARE, "select * from studio_sostituzioni")).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role anon");
    for (const f of ["studio_sostituzioni($1)", "studio_carico_colleghi($1,'2026-11-01','2026-11-30')"])
      await expect(db.query(`select * from ${f}`, [STUDIO])).rejects.toThrow(/permission denied/);
  });
});
