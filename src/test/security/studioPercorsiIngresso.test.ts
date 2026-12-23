/**
 * Percorsi d'ingresso fra studio e impresa (supabase/migrations/20300119103000, non applicato) su un database isolato:
 * richiesta di collegamento per partita IVA, presa in carico di un'azienda creata dallo studio, cambio di studio.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), ALTRO = id(9), TITOLARE = id(2), COLLEGA = id(3), LETTORE = id(4);
const AMM_ALFA = id(20), DIPENDENTE = id(21), AMM_BETA = id(23), AMM_GAMMA = id(24), AMM_NUOVA = id(25);
const ALFA = id(11), BETA = id(12), GAMMA = id(13), NUOVA = id(14);
const PIVA_ALFA = "01234567890", PIVA_DOPPIA = "11111111111", PIVA_NESSUNO = "99999999999";
type Riga = Record<string, unknown>;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  const base = readFileSync("src/test/security/studioTeamSostituzioni.test.ts", "utf8");
  const appoggio = base.slice(base.indexOf("  -- Le tabelle che le funzioni SQL"), base.indexOf("  insert into auth.users"));
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create table auth.users(id uuid primary key, last_sign_in_at timestamptz);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, first_name text, last_name text, email text, is_blocked boolean default false, company_id uuid);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table user_roles(user_id uuid, role text);
  create function e_amministratore_di(p_azienda uuid) returns boolean language sql stable security definer set search_path to 'public' as $f$
    select p_azienda is not null and exists (select 1 from public.profiles p join public.user_roles r on r.user_id = p.id and r.role = 'company_admin'
      where p.id = auth.uid() and not coalesce(p.is_blocked, false) and p.company_id = p_azienda) $f$;
  create table companies(id uuid primary key, name text, vat_number text);
  create table accountant_firms(id uuid primary key, status text, name text, brand_name text, vat_number text, email text);
  create table accountant_audit_log(id uuid primary key default gen_random_uuid(), firm_id uuid, company_id uuid not null, user_id uuid not null,
    action text not null, resource_type text, resource_id uuid, metadata jsonb, created_at timestamptz default now());
  create table accountant_firm_members(firm_id uuid, user_id uuid, role text, status text);
  create table accountant_company_access(id uuid primary key default gen_random_uuid(), firm_id uuid, company_id uuid, status text, access_mode text,
    permissions jsonb default '{}', granted_by uuid, accepted_by uuid, accepted_at timestamptz, revoked_at timestamptz, revoked_by uuid, unique (firm_id, company_id));
  create table accountant_change_requests(id uuid primary key default gen_random_uuid(), firm_id uuid, company_id uuid, status text,
    decided_at timestamptz, decision_note text);
  ${appoggio}
  insert into auth.users(id) select unnest(array['${TITOLARE}','${COLLEGA}','${LETTORE}','${AMM_ALFA}','${DIPENDENTE}','${AMM_BETA}','${AMM_GAMMA}','${AMM_NUOVA}']::uuid[]);
  insert into companies values('${ALFA}','Alfa','IT ${PIVA_ALFA}'),('${BETA}','Beta','${PIVA_DOPPIA}'),('${GAMMA}','Gamma','111 111 11111'),('${NUOVA}','Nuova srl',null);
  insert into profiles(id,first_name,last_name,company_id) values('${TITOLARE}','Anna','Verdi',null),('${COLLEGA}','Marco','Testa',null),('${LETTORE}','Sara','L',null),
   ('${AMM_ALFA}','Paolo','Rossi','${ALFA}'),('${DIPENDENTE}','Dino','D','${ALFA}'),('${AMM_BETA}','Bea','B','${BETA}'),('${AMM_GAMMA}','Gino','G','${GAMMA}'),('${AMM_NUOVA}','Nadia','N','${NUOVA}');
  insert into user_roles values('${AMM_ALFA}','company_admin'),('${DIPENDENTE}','employee'),('${AMM_BETA}','company_admin'),('${AMM_GAMMA}','company_admin'),('${AMM_NUOVA}','company_admin');
  insert into accountant_firms(id,status,name,brand_name,vat_number,email) values('${STUDIO}','active','Studio Bianchi','Bianchi & Associati','09876543210','studio@bianchi.it'),('${ALTRO}','active','Altro studio',null,null,null);
  insert into accountant_firm_members values('${STUDIO}','${TITOLARE}','owner','active'),('${STUDIO}','${COLLEGA}','collaborator','active'),('${STUDIO}','${LETTORE}','viewer','active');
  `);
  for (const f of ["20300119090000_area_studio_commercialista", "20300119102000_studio_messaggi_impresa", "20300119103000_studio_percorsi_ingresso", "20300119103000_studio_percorsi_ingresso"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8"));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec(`reset role; truncate studio_richieste_collegamento, studio_prese_in_carico, accountant_company_access, accountant_change_requests, accountant_audit_log;
  update auth.users set last_sign_in_at = null;`));

async function come<T = Riga>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const diretto = async <T = Riga>(sql: string) => { await db.exec("reset role"); return db.query<T>(sql); };
const chiedi = async (piva: string, u = TITOLARE) => (await come<{ r: string }>(u, "select studio_chiedi_collegamento($1,$2,'Seguiamo la vostra contabilità') r", [STUDIO, piva]))[0].r;
const stati = async () => (await come<{ partita_iva: string; stato: string; company_id: string | null }>(COLLEGA, "select * from studio_richieste_collegamento($1)", [STUDIO]))
  .map((r) => [r.partita_iva, r.stato, r.company_id]);
const inArrivo = (u: string, azienda: string) => come<{ id: string; studio: string; chiesta_da: string }>(u, "select * from azienda_richieste_studio($1)", [azienda]);

describe("lo studio chiede il collegamento a un'impresa già cliente", () => {
  it("la risposta è identica che l'impresa esista o no, e un rifiuto resta «in attesa» fino alla scadenza", async () => {
    const esiste = await chiedi(` it ${PIVA_ALFA} `), nonEsiste = await chiedi(PIVA_NESSUNO);
    expect(esiste).toBe(nonEsiste);
    const [r] = await inArrivo(AMM_ALFA, ALFA);
    // Oltre al nome scelto dallo studio, l'impresa vede ragione sociale, partita IVA ed email per riconoscerlo.
    expect(r).toMatchObject({ studio: "Bianchi & Associati", ragione_sociale: "Studio Bianchi", partita_iva: "09876543210", email: "studio@bianchi.it", chiesta_da: "Anna Verdi" });
    expect(await come(AMM_ALFA, "select azienda_rispondi_studio($1,$2,false,null) r", [ALFA, r.id])).toEqual([{ r: "rifiutata" }]);
    // Dopo il rifiuto lo stesso studio non la ripropone fino alla scadenza, e la risposta non lo rivela.
    expect(await chiedi(PIVA_ALFA)).toBe(esiste);
    expect(await inArrivo(AMM_ALFA, ALFA)).toEqual([]);
    expect((await diretto<{ action: string }>("select action from accountant_audit_log")).rows).toEqual([{ action: "company.rifiuta_collegamento_studio" }]);
    expect(await stati()).toEqual(expect.arrayContaining([[PIVA_ALFA, "in_attesa", null], [PIVA_NESSUNO, "in_attesa", null]]));
    await db.exec("reset role; update studio_richieste_collegamento set scade_il = now() - interval '1 day'");
    expect((await stati()).map((s) => s[1])).toEqual(["scaduta", "scaduta"]);
  });

  it("l'amministratore accetta scegliendo il livello: nasce la delega attiva e lo studio vede l'azienda", async () => {
    await chiedi(PIVA_ALFA);
    const [r] = await inArrivo(AMM_ALFA, ALFA);
    await expect(come(AMM_ALFA, "select azienda_rispondi_studio($1,$2,true,'tutto')", [ALFA, r.id])).rejects.toThrow(/livello/);
    await come(AMM_ALFA, "select azienda_rispondi_studio($1,$2,true,'approval_required')", [ALFA, r.id]);
    expect((await diretto<Riga>("select action, metadata from accountant_audit_log")).rows)
      .toEqual([{ action: "company.accetta_collegamento_studio", metadata: { livello: "approval_required" } }]);
    const [a] = (await diretto<Riga>(`select status, access_mode, permissions->>'write_actions' w, accepted_by from accountant_company_access where firm_id='${STUDIO}' and company_id='${ALFA}'`)).rows;
    expect(a).toEqual({ status: "active", access_mode: "approval_required", w: "false", accepted_by: AMM_ALFA });
    expect(await stati()).toEqual([[PIVA_ALFA, "collegata", ALFA]]);
    expect(await inArrivo(AMM_ALFA, ALFA)).toEqual([]);
    expect(await chiedi(PIVA_ALFA)).toBe("Questa impresa è già tra i tuoi clienti.");
  });

  it("una partita IVA su due aziende: la vedono entrambe, il collegamento va a chi accetta", async () => {
    await chiedi(PIVA_DOPPIA);
    const [b] = await inArrivo(AMM_BETA, BETA), [g] = await inArrivo(AMM_GAMMA, GAMMA);
    expect(b.id).toBe(g.id);
    expect(await inArrivo(AMM_ALFA, ALFA)).toEqual([]);
    await come(AMM_GAMMA, "select azienda_rispondi_studio($1,$2,true,'read_only')", [GAMMA, g.id]);
    await expect(come(AMM_BETA, "select azienda_rispondi_studio($1,$2,true,'read_only')", [BETA, b.id])).rejects.toThrow(/non è più in attesa/);
    expect(await stati()).toEqual([[PIVA_DOPPIA, "collegata", GAMMA]]);
  });

  it("niente doppioni, partita IVA valida, solo titolare o amministratore dello studio, al massimo 20 al giorno", async () => {
    await chiedi(PIVA_ALFA); await chiedi(PIVA_ALFA);
    expect(await stati()).toHaveLength(1);
    await expect(chiedi("1234")).rejects.toThrow(/11 cifre/);
    for (const u of [COLLEGA, LETTORE, AMM_ALFA]) await expect(chiedi(PIVA_NESSUNO, u)).rejects.toThrow(/titolare e gli amministratori|Accesso negato/);
    for (let i = 0; i < 19; i++) await chiedi(String(20000000000 + i));
    await expect(chiedi(PIVA_DOPPIA)).rejects.toThrow(/20 richieste/);
  });

  it("chi non è amministratore di quell'azienda non vede né decide; anon e la tabella restano chiusi", async () => {
    await chiedi(PIVA_ALFA);
    const [r] = await inArrivo(AMM_ALFA, ALFA);
    for (const u of [DIPENDENTE, AMM_BETA, TITOLARE]) {
      await expect(inArrivo(u, ALFA)).rejects.toThrow(/amministratore dell'azienda/);
      await expect(come(u, "select azienda_rispondi_studio($1,$2,true,'read_only')", [ALFA, r.id])).rejects.toThrow(/amministratore dell'azienda/);
    }
    // L'amministratore di un'altra azienda non accetta per conto di Alfa passando la propria.
    await expect(come(AMM_BETA, "select azienda_rispondi_studio($1,$2,true,'read_only')", [BETA, r.id])).rejects.toThrow(/non è più in attesa/);
    await expect(come(TITOLARE, "select * from studio_richieste_collegamento")).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role anon");
    await expect(db.query("select studio_chiedi_collegamento($1,$2,null)", [STUDIO, PIVA_ALFA])).rejects.toThrow(/permission denied/);
    await expect(db.query("select * from azienda_richieste_studio($1)", [ALFA])).rejects.toThrow(/permission denied/);
  });
});

describe("azienda creata dallo studio", () => {
  const crea = () => db.exec(`reset role;
    insert into accountant_company_access(firm_id,company_id,status,access_mode,permissions) values('${STUDIO}','${NUOVA}','active','operational','{"write_actions":true}');
    insert into studio_prese_in_carico(firm_id,company_id,chiave,creata_da,email_titolare,invito_esito,invito_il) values('${STUDIO}','${NUOVA}','chiave-di-prova-1','${TITOLARE}','nadia@esempio.it','inviato',now());`);
  const fasi = async () => (await come<Riga>(LETTORE, "select * from studio_prese_in_carico($1)", [STUDIO]))[0];

  it("le quattro fasi si leggono separate, e il titolare conferma la delega scegliendo il livello", async () => {
    await crea();
    expect(await fasi()).toMatchObject({ azienda: "Nuova srl", invito_esito: "inviato", titolare_attivo: false, delega_confermata_il: null, livello: "operational" });
    await db.exec(`reset role; update auth.users set last_sign_in_at = now() where id = '${AMM_NUOVA}'`);
    expect(await fasi()).toMatchObject({ titolare_attivo: true, delega_confermata_il: null });
    expect(await come(AMM_NUOVA, "select studio, livello, creata_da from azienda_deleghe_da_confermare($1)", [NUOVA])).toEqual([{ studio: "Bianchi & Associati", livello: "operational", creata_da: "Anna Verdi" }]);
    await expect(come(AMM_ALFA, "select azienda_conferma_delega($1,$2,'read_only')", [NUOVA, STUDIO])).rejects.toThrow(/amministratore dell'azienda/);
    await come(AMM_NUOVA, "select azienda_conferma_delega($1,$2,'read_only')", [NUOVA, STUDIO]);
    expect((await diretto<Riga>("select action, metadata from accountant_audit_log where company_id = '" + NUOVA + "'")).rows)
      .toEqual([{ action: "company.conferma_delega_studio", metadata: { livello_prima: "operational", livello_dopo: "read_only" } }]);
    expect(await fasi()).toMatchObject({ livello: "read_only" });
    expect((await fasi()).delega_confermata_il).not.toBeNull();
    expect((await diretto<Riga>(`select permissions->>'write_actions' w from accountant_company_access where company_id='${NUOVA}'`)).rows).toEqual([{ w: "false" }]);
    expect(await come(AMM_NUOVA, "select * from azienda_deleghe_da_confermare($1)", [NUOVA])).toEqual([]);
    await expect(come(AMM_NUOVA, "select azienda_conferma_delega($1,$2,'read_only')", [NUOVA, STUDIO])).rejects.toThrow(/Non c’è una delega da confermare/);
  });

  it("revocata la delega, l'azienda sparisce dalle prese in carico e non resta niente da confermare", async () => {
    await crea();
    await db.exec(`reset role; update accountant_company_access set status='revoked' where company_id='${NUOVA}'`);
    expect(await come(TITOLARE, "select * from studio_prese_in_carico($1)", [STUDIO])).toEqual([]);
    expect(await come(AMM_NUOVA, "select * from azienda_deleghe_da_confermare($1)", [NUOVA])).toEqual([]);
  });
});

describe("cambio di studio", () => {
  it("quando la delega smette di essere attiva, le proposte in attesa di quello studio scadono; le altre restano", async () => {
    await db.exec(`reset role;
      insert into accountant_company_access(firm_id,company_id,status,access_mode) values('${STUDIO}','${ALFA}','active','approval_required'),('${ALTRO}','${ALFA}','active','approval_required');
      insert into accountant_change_requests(firm_id,company_id,status) values('${STUDIO}','${ALFA}','pending'),('${STUDIO}','${ALFA}','approved'),('${ALTRO}','${ALFA}','pending');
      update accountant_company_access set status='revoked' where firm_id='${STUDIO}' and company_id='${ALFA}';`);
    const righe = (await diretto<{ firm_id: string; status: string; decision_note: string | null }>("select firm_id, status, decision_note from accountant_change_requests order by firm_id, status")).rows;
    expect(righe).toEqual([
      { firm_id: STUDIO, status: "approved", decision_note: null },
      { firm_id: STUDIO, status: "expired", decision_note: "Delega dello studio non più attiva" },
      { firm_id: ALTRO, status: "pending", decision_note: null },
    ]);
  });
});
