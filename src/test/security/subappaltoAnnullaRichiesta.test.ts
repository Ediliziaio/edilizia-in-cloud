/** Eliminare, annullare e riaprire una richiesta d'offerta: la proposta SQL provata sulle funzioni vere del registro. */
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZIENDA, COMMESSA, ALFA, BETA, UFFICIO, LETTORE, UTENTE_DITTA] = [1, 2, 3, 4, 5, 6, 7].map(id);
const [R1, R2] = [id(11), id(12)];
const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}`, "utf8").replace(/^(BEGIN|COMMIT);$/gm, "");
type Registro = { versione: number; annullabili?: boolean; richieste: Array<Record<string, unknown> & { id: string }> };
let db: PGlite;

const chi = (utente: string) => db.exec(`select set_config('prova.utente','${utente}',false)`);
const op = async (o: unknown) => (await db.query<{ r: Registro }>("select public.registro_subappalto($1,$2,$3) r", [AZIENDA, COMMESSA, o === null ? null : JSON.stringify(o)])).rows[0].r;
const richiesta = (idRichiesta: string, dittaId: string) => ({ id: idRichiesta, dittaId, creataIl: "2026-12-01",
  righe: [{ id: "corpo", ambito: "altri-lavori", descrizione: "Scavo", quantita: 1, unita: "a corpo" }] });
const portale = async () => (await db.query<{ r: Array<{ id: string }> }>("select public.portale_preventivi() r")).rows[0].r.map((x) => x.id);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema auth; create schema private;
    create publication supabase_realtime;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$select current_setting('prova.utente')::uuid$$;
    create table public.orders(id uuid primary key, company_id uuid, deleted_at timestamptz, assigned_to uuid, destination_warehouse_id uuid, order_code text, work_address text);
    create table public.subappaltatori(id uuid primary key, company_id uuid, ragione_sociale text, indirizzo text, piva text, email text, is_active boolean default true, user_id uuid);
    create table public.subappaltatori_sicurezza(id uuid primary key, campo_subappaltatore_id uuid);
    create table public.contratti_subappalto(id uuid primary key, order_id uuid, company_id uuid, subappaltatore_id uuid);
    create table public.order_work_phases(id uuid primary key, company_id uuid, order_id uuid);
    create table public.order_work_subphases(id uuid primary key, phase_id uuid);
    create table public.order_work_phase_voci(id uuid primary key, company_id uuid, order_id uuid, phase_id uuid);
    create function public.utente_bloccato() returns boolean language sql as $$select false$$;
    create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create function public.get_my_company_id() returns uuid language sql as $$select '${AZIENDA}'::uuid$$;
    create function private.office_visible_order(uuid) returns boolean language sql as $$select true$$;
    create function public.can_see_order(uuid,uuid,uuid) returns boolean language sql as $$select true$$;
    create function public.has_permission_for_company(u uuid, permesso text, a uuid) returns boolean language sql as
      $$select a='${AZIENDA}' and (u='${UFFICIO}' or (u='${LETTORE}' and permesso like 'can_view%'))$$;
  `);
  for (const m of ["20290420120000_registro_subappalto_commessa.sql", "20291216230000_richieste_multiple_portale.sql", "20291216231000_subappalto_segnali.sql"]) await db.exec(migrazione(m));
  const proposta = readFileSync("docs/migrazioni-proposte/subappalto_annulla_richiesta.sql", "utf8");
  // Due volte: rilanciarla non cambia niente.
  await db.exec(proposta); await db.exec(proposta);
  await db.exec(`insert into auth.users values('${UTENTE_DITTA}');
    insert into public.orders(id,company_id,order_code) values('${COMMESSA}','${AZIENDA}','C-1');
    insert into public.subappaltatori(id,company_id,ragione_sociale,user_id) values('${ALFA}','${AZIENDA}','Alfa','${UTENTE_DITTA}'),('${BETA}','${AZIENDA}','Beta',null);
    insert into public.contratti_subappalto values('${id(30)}','${COMMESSA}','${AZIENDA}','${ALFA}');`);
}, 60_000);
afterAll(() => db?.close());
beforeEach(async () => {
  await chi(UFFICIO);
  await db.exec("delete from private.inviti_preventivo; delete from private.registro_subappalto_commessa; delete from public.preventivi_segnali");
  await op({ tipo: "multiple", richiesta: richiesta(R1, ALFA), altre: [{ id: R2, dittaId: BETA }] });
});

it("elimina solo una bozza, senza toccare le altre, e ripeterlo non dà errore", async () => {
  expect((await op(null)).annullabili).toBe(true);
  expect((await op({ tipo: "elimina", id: R1 })).richieste.map((r) => r.id)).toEqual([R2]);
  expect((await op({ tipo: "elimina", id: R1 })).richieste.map((r) => r.id)).toEqual([R2]);
  await op({ tipo: "invia", id: R2 });
  await expect(op({ tipo: "elimina", id: R2 })).rejects.toThrow(/si può annullare, non eliminare/);
  expect((await op(null)).richieste).toHaveLength(1);
});

it("eliminata l’ultima bozza resta un elenco vuoto, non nullo", async () => {
  await op({ tipo: "elimina", id: R1 });
  expect((await op({ tipo: "elimina", id: R2 })).richieste).toEqual([]);
});

it("annulla una richiesta pubblicata: sparisce dal portale, la ditta riceve il segnale, si può riaprire", async () => {
  await expect(op({ tipo: "annulla", id: R1 })).rejects.toThrow(/bozza/);
  await op({ tipo: "pubblica", id: R1 });
  await chi(UTENTE_DITTA);
  expect(await portale()).toEqual([R1]);
  await chi(UFFICIO);
  await db.exec("delete from public.preventivi_segnali");
  const annullata = (await op({ tipo: "annulla", id: R1, motivo: " Lavoro rinviato " })).richieste.find((r) => r.id === R1)!;
  expect(annullata).toMatchObject({ motivoAnnullo: "Lavoro rinviato", annullataIl: expect.any(String), inviataIl: expect.any(String) });
  expect(annullata).not.toHaveProperty("pubblicata");
  expect((await db.query("select 1 from public.preventivi_segnali")).rows).toHaveLength(1);
  await chi(UTENTE_DITTA);
  expect(await portale()).toEqual([]);
  await expect(db.query("select public.portale_preventivi($1,$2,$3)", [COMMESSA, R1, '{"corpo":10}'])).rejects.toThrow(/non disponibile/);
  await chi(UFFICIO);
  for (const o of [{ tipo: "invia", id: R1 }, { tipo: "pubblica", id: R1 }, { tipo: "contratto", id: R1, contrattoId: id(30) },
    { tipo: "offerta", id: R1, precedente: null as null, offerta: { data: "2026-01-01", prezzi: { corpo: 5 } } }]) await expect(op(o)).rejects.toThrow(/annullata/);
  const riaperta = (await op({ tipo: "riapri", id: R1 })).richieste.find((r) => r.id === R1)!;
  expect(riaperta).not.toHaveProperty("annullataIl");
  expect(riaperta).toHaveProperty("inviataIl");
});

it("con un contratto collegato non si annulla", async () => {
  await op({ tipo: "invia", id: R1 });
  await op({ tipo: "contratto", id: R1, contrattoId: id(30) });
  await expect(op({ tipo: "annulla", id: R1 })).rejects.toThrow(/contratto collegato/);
});

it("chi può solo leggere non cambia niente, e un’altra azienda non arriva alla commessa", async () => {
  await chi(LETTORE);
  expect((await op(null)).richieste).toHaveLength(2);
  for (const tipo of ["elimina", "annulla", "riapri"]) await expect(op({ tipo, id: R1 })).rejects.toThrow(/non consentita/);
  await chi(UFFICIO);
  await expect(db.query("select public.registro_subappalto($1,$2,$3)", [id(99), COMMESSA, JSON.stringify({ tipo: "elimina", id: R1 })])).rejects.toThrow(/non disponibile/);
  expect((await op(null)).richieste).toHaveLength(2);
});
