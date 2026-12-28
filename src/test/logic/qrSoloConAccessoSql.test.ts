import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

// Difetto 69: il QR «Solo con accesso» lo apre chi lavora nell'azienda, nessun altro.
let db: PGlite;
const id = (n: number) => `af190000-0000-4000-a000-0000000000${String(n).padStart(2, "0")}`;
const AZIENDA = id(1), ALTRA = id(2), QR = id(3);
const UTENTI = { titolare: id(11), collegato: id(12), cliente: id(13), bloccato: id(14), estraneo: id(15), super: id(16), scaduto: id(17) };

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
    CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE companies(id uuid PRIMARY KEY);
    CREATE TABLE profiles(id uuid PRIMARY KEY,company_id uuid REFERENCES companies(id),is_blocked boolean);
    CREATE TABLE multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz);
    CREATE TABLE user_roles(user_id uuid,role text);
    INSERT INTO companies VALUES('${AZIENDA}'),('${ALTRA}');
    ${Object.values(UTENTI).map((u) => `INSERT INTO auth.users VALUES('${u}');`).join("")}
    INSERT INTO profiles VALUES('${UTENTI.titolare}','${AZIENDA}',false),('${UTENTI.collegato}','${ALTRA}',false),
      ('${UTENTI.cliente}','${AZIENDA}',false),('${UTENTI.bloccato}','${AZIENDA}',true),('${UTENTI.estraneo}','${ALTRA}',false),
      ('${UTENTI.super}',null,false),('${UTENTI.scaduto}','${ALTRA}',false);
    INSERT INTO user_roles VALUES('${UTENTI.titolare}','company_admin'),('${UTENTI.collegato}','company_staff'),('${UTENTI.cliente}','customer'),
      ('${UTENTI.bloccato}','company_staff'),('${UTENTI.estraneo}','company_admin'),('${UTENTI.super}','super_admin'),('${UTENTI.scaduto}','company_staff');
    INSERT INTO multi_company_access VALUES('${UTENTI.collegato}','${AZIENDA}','active',null),('${UTENTI.scaduto}','${AZIENDA}','active',now()-interval '1 day');`);
  await db.exec(readFileSync("supabase/migrations/20261229004000_company_dynamic_qr_codes.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20290810075000_public_qr_resolver_compatibility.sql", "utf8"));
  await db.exec(readFileSync("supabase/migrations/20300131162000_qr_solo_con_accesso.sql", "utf8"));
  await db.exec(`GRANT USAGE ON SCHEMA public,auth TO anon,authenticated;
    INSERT INTO company_qr_codes(id,company_id,name,qr_type,destination_url,public_token,access_level,created_by)
    VALUES('${QR}','${AZIENDA}','Interno','url','/azienda/magazzino','interno','private','${UTENTI.titolare}');`);
}, 60000);
afterAll(async () => { await db?.close(); });

async function apri(utente: string | null) {
  await db.exec("RESET ROLE;BEGIN");
  try {
    await db.query("SELECT set_config('request.jwt.claim.sub',$1,true)", [utente ?? ""]);
    await db.exec(`SET LOCAL ROLE ${utente ? "authenticated" : "anon"}`);
    return Object.values((await db.query<Record<string, unknown>>("SELECT public.authorization_resolve_public_qr('interno')")).rows[0])[0];
  } finally {
    await db.exec("ROLLBACK;RESET ROLE");
  }
}

describe("QR «solo con accesso»", () => {
  it.each(["titolare", "collegato", "super"] as const)("si apre a: %s", async (chi) => {
    expect(await apri(UTENTI[chi])).toEqual({ available: true, name: "Interno", destination_url: "/azienda/magazzino" });
  });
  it.each(["estraneo", "cliente", "bloccato", "scaduto"] as const)("resta chiuso a: %s", async (chi) => {
    expect(await apri(UTENTI[chi])).toEqual({ available: false });
  });
  it("a chi non è collegato dice solo che serve l'accesso", async () => {
    expect(await apri(null)).toEqual({ available: false, login_required: true });
  });
});
