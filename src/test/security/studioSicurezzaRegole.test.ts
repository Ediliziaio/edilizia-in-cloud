/**
 * Sicurezza delle regole dell'area studio (supabase/migrations/20300119104000, non applicato) su un database isolato:
 * lettura e scrittura solo con delega attiva e studio attivo, stato dello studio non modificabile dallo studio,
 * controlli conclusi o riaperti solo da chi segue il cliente, esportazioni nel registro, backup senza il lavoro dello studio.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), TITOLARE = id(2), COLLEGA = id(3), SEGUE = id(4), SUPER = id(5), ESTRANEO = id(6);
const ATTIVA = id(11), INVITATA = id(12), SOSPESA = id(13), OPERATIVA = id(14);
type Riga = Record<string, unknown>;
const PROPOSTA = "supabase/migrations/20300119104000_studio_sicurezza_regole.sql";
// Il mese scorso: un periodo finito, che si può verificare.
const oggi = new Date();
const dal = new Date(Date.UTC(oggi.getUTCFullYear(), oggi.getUTCMonth() - 1, 1)).toISOString().slice(0, 10);
const al = new Date(Date.UTC(oggi.getUTCFullYear(), oggi.getUTCMonth(), 0)).toISOString().slice(0, 10);

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  const base = readFileSync("src/test/security/studioTeamSostituzioni.test.ts", "utf8");
  const appoggio = base.slice(base.indexOf("  -- Le tabelle che le funzioni SQL"), base.indexOf("  insert into auth.users"));
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon; create role service_role;
  grant usage on schema auth, public to authenticated, anon;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, first_name text, last_name text, email text, is_blocked boolean default false);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create function is_super_admin() returns boolean language sql stable as $$select auth.uid() = '${SUPER}'::uuid$$;
  create table companies(id uuid primary key, name text);
  create table accountant_firms(id uuid primary key, status text, name text, contract_status text default 'signed', dpa_status text default 'signed', owner_user_id uuid);
  create table accountant_firm_members(firm_id uuid, user_id uuid, role text, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text default 'read_only', permissions jsonb default '{}');
  create table accountant_audit_log(id uuid primary key default gen_random_uuid(), firm_id uuid, company_id uuid not null, user_id uuid not null,
    action text not null, resource_type text, resource_id uuid, metadata jsonb, created_at timestamptz default now());
  create function admin_backup_esclusioni() returns table(tabella text, motivo text) language sql stable set search_path to 'public' as $function$
    SELECT v.tabella, v.motivo FROM (VALUES
      ('accountant_audit_log', 'registro di controllo')
    ) AS v(tabella, motivo)
    UNION ALL SELECT 'zz_copia', 'copia di servizio';
  $function$;
  ${appoggio}
  insert into auth.users select unnest(array['${TITOLARE}','${COLLEGA}','${SEGUE}','${SUPER}','${ESTRANEO}']::uuid[]);
  insert into profiles(id,first_name,last_name) values('${TITOLARE}','Anna','Verdi'),('${COLLEGA}','Marco','Testa'),('${SEGUE}','Sara','Neri');
  insert into companies values('${ATTIVA}','Attiva'),('${INVITATA}','Invitata'),('${SOSPESA}','Sospesa'),('${OPERATIVA}','Operativa');
  `);
  for (const f of ["20300119090000_area_studio_commercialista", "20300119095000_studio_revisione_mese", "20300119101000_studio_team_sostituzioni"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8"));
  const deleghe = readFileSync("supabase/migrations/20300119091000_studio_deleghe_ricezione_e_detraibilita.sql", "utf8");
  await db.exec(deleghe.slice(deleghe.indexOf("CREATE OR REPLACE FUNCTION private.studio_aziende_delegate"), deleghe.indexOf("-- Un punto solo per funzione")).replace(/, service_role/g, ""));
  await db.exec("grant select, update on accountant_firms to authenticated;");
  await db.exec(readFileSync(PROPOSTA, "utf8"));
  // Idempotente: rilanciarla non cambia niente (le righe del backup non si raddoppiano).
  await db.exec(readFileSync(PROPOSTA, "utf8"));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec(`reset role; truncate accountant_firms, accountant_firm_members, accountant_company_access, accountant_audit_log,
    studio_clienti, studio_revisione_controlli, studio_chiusure cascade;
  insert into accountant_firms(id,status,name,owner_user_id) values('${STUDIO}','active','Studio Bianchi','${TITOLARE}');
  insert into accountant_firm_members values('${STUDIO}','${TITOLARE}','owner','active'),('${STUDIO}','${COLLEGA}','collaborator','active'),
    ('${STUDIO}','${SEGUE}','collaborator','active');
  insert into accountant_company_access values('${STUDIO}','${ATTIVA}','active','read_only'),('${STUDIO}','${INVITATA}','invited','operational'),
    ('${STUDIO}','${SOSPESA}','suspended','operational'),('${STUDIO}','${OPERATIVA}','active','operational');
  insert into studio_clienti(firm_id, company_id, responsabile) values('${STUDIO}','${ATTIVA}','${SEGUE}');`));

async function come<T = Riga>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const diretto = async <T = Riga>(sql: string) => { await db.exec("reset role"); return (await db.query<T>(sql)).rows; };
const legge = async (u: string, a: string) => (await come<{ r: boolean }>(u, "select user_can_read_accountant_company($1) r", [a]))[0].r;
const scrive = async (u: string, a: string) => (await come<{ r: boolean }>(u, "select user_can_write_accountant_company($1) r", [a]))[0].r;
const delegate = async (u: string) => {
  await db.exec(`reset role; select set_config('test.uid','${u}',false)`);
  return (await db.query<{ r: string[] }>("select private.studio_aziende_delegate(false) r")).rows[0].r;
};
const salva = (u: string, stato: string, revisione: number, motivo: string | null = null) =>
  come(u, "select studio_salva_controllo($1,$2,$3::date,$4::date,'f24',$5,null,$6,$7) r", [STUDIO, ATTIVA, dal, al, stato, motivo, revisione]);

describe("lettura e scrittura dello studio", () => {
  it("solo la delega attiva legge: invitata e sospesa no", async () => {
    expect(await legge(COLLEGA, ATTIVA)).toBe(true);
    expect(await legge(COLLEGA, INVITATA)).toBe(false);
    expect(await legge(COLLEGA, SOSPESA)).toBe(false);
    expect(await legge(ESTRANEO, ATTIVA)).toBe(false);
    expect(await scrive(COLLEGA, OPERATIVA)).toBe(true);
    expect(await scrive(COLLEGA, ATTIVA)).toBe(false);
  });

  it("uno studio sospeso non legge e non scrive più niente, nemmeno dalle funzioni della contabilità", async () => {
    expect((await delegate(COLLEGA)).sort()).toEqual([ATTIVA, OPERATIVA].sort());
    const accede = async () => (await come<{ r: boolean }>(COLLEGA, "select can_accountant_access_company($1) r", [ATTIVA]))[0].r;
    expect(await accede()).toBe(true);
    await diretto(`update accountant_firms set status = 'suspended'`);
    expect(await accede()).toBe(false);
    expect(await legge(COLLEGA, ATTIVA)).toBe(false);
    expect(await scrive(COLLEGA, OPERATIVA)).toBe(false);
    expect(await delegate(COLLEGA)).toEqual([]);
  });
});

describe("lo stato dello studio non lo cambia lo studio", () => {
  it("il titolare cambia il nome ma non lo stato, il contratto o il titolare; il super admin sì", async () => {
    await diretto(`update accountant_firms set status = 'suspended'`);
    await come(TITOLARE, "update accountant_firms set name = 'Studio Bianchi & C.' where id = $1", [STUDIO]);
    for (const campo of ["status = 'active'", "contract_status = 'approved'", "dpa_status = 'approved'", `owner_user_id = '${COLLEGA}'`])
      await expect(come(TITOLARE, `update accountant_firms set ${campo} where id = $1`, [STUDIO]), campo).rejects.toThrow(/amministrazione della piattaforma/);
    await come(SUPER, "update accountant_firms set status = 'active' where id = $1", [STUDIO]);
    expect(await diretto("select name, status from accountant_firms")).toEqual([{ name: "Studio Bianchi & C.", status: "active" }]);
  });
});

describe("concludere e riaprire un controllo", () => {
  it("chi non segue il cliente non mette «non applicabile» e non riapre un controllo verificato da altri", async () => {
    await expect(salva(COLLEGA, "non_applicabile", 0, "Nessun conto corrente")).rejects.toThrow(/spetta a chi segue il cliente/);
    const [{ r: revisione }] = await salva(SEGUE, "verificato", 0, "Tutto riconciliato") as { r: number }[];
    await expect(salva(COLLEGA, "da_iniziare", revisione)).rejects.toThrow(/spetta a chi segue il cliente/);
    await expect(salva(COLLEGA, "attesa_impresa", revisione)).rejects.toThrow(/spetta a chi segue il cliente/);
    // Chi segue il cliente e il titolare sì; un collega lavora sui controlli aperti come prima.
    const [{ r: dopo }] = await salva(TITOLARE, "in_lavorazione", revisione) as { r: number }[];
    await salva(COLLEGA, "da_verificare", dopo);
    expect(await diretto("select stato from studio_revisione_controlli")).toEqual([{ stato: "da_verificare" }]);
  });
});

describe("registro e backup", () => {
  it("un'esportazione lascia una riga per azienda in delega attiva, e solo quelle", async () => {
    const [{ r }] = await come<{ r: number }>(COLLEGA, "select studio_registra_esportazione($1,$2::uuid[],$3::date,$4::date,array['vendite','ricevute_xml']) r",
      [STUDIO, [ATTIVA, SOSPESA, ESTRANEO], dal, al]);
    expect(r).toBe(1);
    expect(await diretto("select company_id, user_id, action, metadata->'cosa' as cosa from accountant_audit_log")).toEqual([
      { company_id: ATTIVA, user_id: COLLEGA, action: "studio.esportazione", cosa: ["vendite", "ricevute_xml"] }]);
    await expect(come(ESTRANEO, "select studio_registra_esportazione($1,$2::uuid[],$3::date,$4::date,null)", [STUDIO, [ATTIVA], dal, al])).rejects.toThrow(/Accesso negato/);
    await expect(come("", "select studio_registra_esportazione($1,$2::uuid[],$3::date,$4::date,null)", [STUDIO, [ATTIVA], dal, al])).rejects.toThrow();
  });

  it("il lavoro dello studio resta fuori dal backup dell'azienda, una volta sola; i messaggi con l'impresa no", async () => {
    const righe = await diretto<{ tabella: string; motivo: string }>("select * from admin_backup_esclusioni()");
    const studio = righe.filter((r) => r.tabella.startsWith("studio_"));
    expect(studio.map((r) => r.tabella).sort()).toEqual(["studio_attivita", "studio_chiusure", "studio_cliente_controlli_esclusi", "studio_clienti",
      "studio_prese_in_carico", "studio_report", "studio_revisione_controlli", "studio_richieste_collegamento"]);
    expect(righe.map((r) => r.tabella)).toEqual(expect.arrayContaining(["accountant_audit_log", "zz_copia"]));
    expect(righe.some((r) => r.tabella === "studio_messaggi")).toBe(false);
  });

  it("le funzioni nuove sono chiuse ad anon", async () => {
    const r = await diretto<{ proname: string }>(`select p.proname from pg_proc p where p.proname in ('studio_registra_esportazione','accountant_firms_campi_protetti')
      and has_function_privilege('anon', p.oid, 'execute')`);
    expect(r).toEqual([]);
  });
});
