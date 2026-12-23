/**
 * Messaggi fra studio e impresa (supabase/migrations/20300119102000, non applicato) su un database isolato.
 * Le note interne dello studio restano fuori dall'impresa; i messaggi li leggono le due parti, e solo loro.
 */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const STUDIO = id(1), ALTRO = id(9), TITOLARE = id(2), COLLEGA = id(3), LETTORE = id(4), SOSTITUTO = id(8), ESTRANEO = id(5);
const AMMINISTRATORE = id(20), DIPENDENTE = id(21), BLOCCATO = id(22), AMMINISTRATORE_BETA = id(23);
const ALFA = id(11), BETA = id(12);
type Riga = Record<string, unknown>;

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  const base = readFileSync("src/test/security/studioTeamSostituzioni.test.ts", "utf8");
  const appoggio = base.slice(base.indexOf("  -- Le tabelle che le funzioni SQL"), base.indexOf("  insert into auth.users"));
  await db.exec(`
  create schema auth; create schema private; create role authenticated; create role anon;
  grant usage on schema auth, public to authenticated, anon;
  create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid', true), '')::uuid$$;
  create table profiles(id uuid primary key, first_name text, last_name text, email text, is_blocked boolean default false, company_id uuid);
  create function utente_bloccato() returns boolean language sql stable security definer as $$select coalesce((select is_blocked from public.profiles where id=auth.uid()),false)$$;
  create table user_roles(user_id uuid, role text);
  create table multi_company_access(user_id uuid, company_id uuid, access_role text, status text, expires_at timestamptz);
  -- Come in produzione (letto il 18/12/2026).
  create function e_amministratore_di(p_azienda uuid) returns boolean language plpgsql stable security definer set search_path to 'public' as $f$
  begin
    return p_azienda is not null and exists (select 1 from public.profiles p where p.id = auth.uid() and not coalesce(p.is_blocked, false)
      and ((p.company_id = p_azienda and exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = 'company_admin'))
        or exists (select 1 from public.multi_company_access m where m.user_id = p.id and m.company_id = p_azienda
                    and m.access_role = 'company_admin' and m.status = 'active' and (m.expires_at is null or m.expires_at > now()))));
  end $f$;
  create table companies(id uuid primary key, name text);
  create table accountant_firms(id uuid primary key, status text, name text, brand_name text);
  create table accountant_firm_members(firm_id uuid, user_id uuid, role text, status text);
  create table accountant_company_access(firm_id uuid, company_id uuid, status text, access_mode text);
  ${appoggio}
  insert into auth.users select unnest(array['${TITOLARE}','${COLLEGA}','${LETTORE}','${SOSTITUTO}','${ESTRANEO}','${AMMINISTRATORE}','${DIPENDENTE}','${BLOCCATO}','${AMMINISTRATORE_BETA}']::uuid[]);
  insert into companies values('${ALFA}','Alfa'),('${BETA}','Beta');
  insert into profiles(id,first_name,last_name,company_id,is_blocked) values('${TITOLARE}','Anna','Verdi',null,false),('${COLLEGA}','Marco','Testa',null,false),
   ('${LETTORE}','Sara','L',null,false),('${SOSTITUTO}','Luca','Ferri',null,false),('${ESTRANEO}','E','E',null,false),
   ('${AMMINISTRATORE}','Paolo','Rossi','${ALFA}',false),('${DIPENDENTE}','Dino','D','${ALFA}',false),('${BLOCCATO}','B','B','${ALFA}',true),('${AMMINISTRATORE_BETA}','Bea','B','${BETA}',false);
  insert into user_roles values('${AMMINISTRATORE}','company_admin'),('${BLOCCATO}','company_admin'),('${DIPENDENTE}','employee'),('${AMMINISTRATORE_BETA}','company_admin');
  insert into accountant_firms values('${STUDIO}','active','Studio Bianchi','Bianchi & Associati'),('${ALTRO}','active','Altro studio',null);
  insert into accountant_firm_members values('${STUDIO}','${TITOLARE}','owner','active'),('${STUDIO}','${COLLEGA}','collaborator','active'),
   ('${STUDIO}','${LETTORE}','viewer','active'),('${STUDIO}','${SOSTITUTO}','collaborator','active'),('${STUDIO}','${ESTRANEO}','collaborator','suspended'),('${ALTRO}','${ESTRANEO}','owner','active');
  insert into accountant_company_access values('${STUDIO}','${ALFA}','active','operational'),('${STUDIO}','${BETA}','suspended','operational'),('${ALTRO}','${ALFA}','invited','read_only');
  `);
  for (const f of ["20300119090000_area_studio_commercialista", "20300119095000_studio_revisione_mese", "20300119101000_studio_team_sostituzioni", "20300119102000_studio_messaggi_impresa", "20300119102000_studio_messaggi_impresa"])
    await db.exec(readFileSync(`supabase/migrations/${f}.sql`, "utf8"));
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec(`reset role; truncate studio_messaggi, studio_clienti, studio_sostituzioni;
  insert into studio_clienti(firm_id,company_id,responsabile,nota) values('${STUDIO}','${ALFA}','${COLLEGA}','Il titolare paga sempre in ritardo');`));

async function come<T = Riga>(utente: string, sql: string, valori: unknown[] = []) {
  await db.exec(`reset role; select set_config('test.uid','${utente}',false); set role authenticated`);
  return (await db.query<T>(sql, valori)).rows;
}
const scriveStudio = (u: string, testo = "Ci mandate gli estratti di novembre?", azienda = ALFA) => come(u, "select studio_scrivi_messaggio($1,$2,$3)", [STUDIO, azienda, testo]);
const scriveImpresa = (u: string, testo = "Domani", studio = STUDIO) => come(u, "select azienda_scrivi_allo_studio($1,$2,$3)", [ALFA, studio, testo]);
const dallImpresa = (u = AMMINISTRATORE) => come<{ testo: string; da_studio: boolean; autore: string; letto_il: unknown }>(u, "select * from azienda_messaggi_studio($1,$2)", [ALFA, STUDIO]);
const dalloStudio = (u = TITOLARE) => come<{ testo: string; da_studio: boolean; autore: string; mio: boolean; letto_il: unknown }>(u, "select * from studio_messaggi_cliente($1,$2)", [STUDIO, ALFA]);

describe("conversazione", () => {
  it("lo studio scrive, l'impresa legge e risponde, ognuno segna letti i messaggi dell'altro", async () => {
    await scriveStudio(COLLEGA);
    expect(await dallImpresa()).toMatchObject([{ testo: "Ci mandate gli estratti di novembre?", da_studio: true, autore: "Marco Testa", letto_il: null }]);
    expect((await come<{ da_leggere: number }>(AMMINISTRATORE, "select * from azienda_studi($1)", [ALFA]))[0].da_leggere).toBe(1);
    expect(await come<{ n: number }>(AMMINISTRATORE, "select azienda_messaggi_letti($1,$2) n", [ALFA, STUDIO])).toEqual([{ n: 1 }]);
    expect((await dalloStudio())[0].letto_il).not.toBeNull();
    await scriveImpresa(AMMINISTRATORE, "  Ve li mandiamo domani  ");
    const [riga] = await come<{ company_id: string; da_leggere: number; ultimo_testo: string }>(LETTORE, "select * from studio_messaggi_da_leggere($1)", [STUDIO]);
    expect(riga).toMatchObject({ company_id: ALFA, da_leggere: 1, ultimo_testo: "Ve li mandiamo domani" });
    // Il lettore dello studio legge e segna letto, ma non scrive.
    await come(LETTORE, "select studio_messaggi_letti($1,$2)", [STUDIO, ALFA]);
    expect(await come(LETTORE, "select * from studio_messaggi_da_leggere($1)", [STUDIO])).toEqual([]);
    await expect(scriveStudio(LETTORE)).rejects.toThrow(/lettore/);
    expect((await dalloStudio(COLLEGA)).map((m) => [m.da_studio, m.mio])).toEqual([[true, true], [false, false]]);
  });

  it("messaggi vuoti o troppo lunghi non partono", async () => {
    await expect(scriveStudio(COLLEGA, "   ")).rejects.toThrow(/vuoto/);
    await expect(scriveImpresa(AMMINISTRATORE, "x".repeat(2001))).rejects.toThrow(/2000/);
  });
});

describe("chi legge", () => {
  it("dell'impresa solo l'amministratore, non bloccato; il commercialista non scrive «come impresa»", async () => {
    await scriveStudio(COLLEGA);
    for (const u of [DIPENDENTE, BLOCCATO, AMMINISTRATORE_BETA, COLLEGA, TITOLARE]) {
      await expect(dallImpresa(u)).rejects.toThrow(/amministratore dell'azienda/);
      await expect(scriveImpresa(u)).rejects.toThrow(/amministratore dell'azienda/);
      await expect(come(u, "select * from azienda_studi($1)", [ALFA])).rejects.toThrow(/amministratore dell'azienda/);
    }
  });

  it("dello studio solo chi è attivo e ha la delega attiva", async () => {
    await scriveImpresa(AMMINISTRATORE);
    for (const u of [ESTRANEO, AMMINISTRATORE, ""]) await expect(dalloStudio(u)).rejects.toThrow(/Accesso negato/);
    await expect(scriveStudio(COLLEGA, "Ciao", BETA)).rejects.toThrow(/Delega non attiva/);
    await expect(come(TITOLARE, "select * from studio_messaggi_cliente($1,$2)", [STUDIO, BETA])).rejects.toThrow(/Delega non attiva/);
  });

  it("l'impresa scrive solo agli studi con delega attiva", async () => {
    await expect(scriveImpresa(AMMINISTRATORE, "Ciao", ALTRO)).rejects.toThrow(/delega attiva/);
    await db.exec(`reset role; update accountant_company_access set status='suspended' where firm_id='${STUDIO}' and company_id='${ALFA}'`);
    await expect(scriveImpresa(AMMINISTRATORE)).rejects.toThrow(/delega attiva/);
    expect(await come(AMMINISTRATORE, "select * from azienda_studi($1)", [ALFA])).toEqual([]);
    await db.exec(`reset role; update accountant_company_access set status='active' where firm_id='${STUDIO}' and company_id='${ALFA}'`);
  });

  it("la tabella non si legge direttamente; anon non chiama niente", async () => {
    await expect(come(TITOLARE, "select * from studio_messaggi")).rejects.toThrow(/permission denied/);
    await expect(come(AMMINISTRATORE, "select * from studio_messaggi")).rejects.toThrow(/permission denied/);
    await db.exec("reset role; set role anon");
    await expect(db.query("select * from azienda_studi($1)", [ALFA])).rejects.toThrow(/permission denied/);
    await expect(db.query("select * from studio_messaggi_cliente($1,$2)", [STUDIO, ALFA])).rejects.toThrow(/permission denied/);
  });
});

describe("chi opera, visto dall'impresa", () => {
  it("mostra lo studio col suo marchio, chi segue (anche il sostituto di oggi) e chi può operare; mai la nota interna", async () => {
    const oggi = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10);
    await come(TITOLARE, "select studio_crea_sostituzione($1,$2,$3,$4::date,$4::date + 5,'Ferie')", [STUDIO, COLLEGA, SOSTITUTO, oggi]);
    const [s] = await come<{ studio: string; livello: string; persone: { nome: string; ruolo: string; segue: boolean; puo_operare: boolean }[] }>(AMMINISTRATORE, "select * from azienda_studi($1)", [ALFA]);
    expect(s.studio).toBe("Bianchi & Associati");
    expect(s.livello).toBe("operational");
    expect(s.persone[0]).toEqual({ nome: "Marco Testa", ruolo: "collaborator", segue: true, puo_operare: true });
    expect(s.persone.find((p) => p.nome === "Luca Ferri")).toMatchObject({ segue: true });
    expect(s.persone.find((p) => p.nome === "Sara L")).toMatchObject({ segue: false, puo_operare: false });
    expect(s.persone.map((p) => p.nome)).not.toContain("E E");
    expect(JSON.stringify(s)).not.toContain("ritardo");
  });

  it("con la delega in sola lettura nessuno può operare", async () => {
    await db.exec(`reset role; update accountant_company_access set access_mode='read_only' where firm_id='${STUDIO}' and company_id='${ALFA}'`);
    const [s] = await come<{ persone: { puo_operare: boolean }[] }>(AMMINISTRATORE, "select * from azienda_studi($1)", [ALFA]);
    expect(s.persone.every((p) => !p.puo_operare)).toBe(true);
    await db.exec(`reset role; update accountant_company_access set access_mode='operational' where firm_id='${STUDIO}' and company_id='${ALFA}'`);
  });
});
