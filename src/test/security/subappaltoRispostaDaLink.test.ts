/** La ditta risponde dal link: la migrazione, provata sulle funzioni vere del registro. */
import { createHash } from "node:crypto";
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
  righe: [{ id: "corpo", ambito: "altri-lavori", descrizione: "Scavo", quantita: 1, unita: "a corpo", prezzoCliente: 999 },
    { id: "muro", ambito: "altri-lavori", descrizione: "Muro", quantita: 10, unita: "mq" }] });
type Pagina = { stato: string; ditta: string; richiesta?: Record<string, unknown>; risposta?: Record<string, unknown> } | null;
const crea = async (r: string, azienda = AZIENDA) => (await db.query<{ g: string }>("select public.link_preventivo($1,$2,$3) g", [azienda, COMMESSA, r])).rows[0].g;
const daLink = async (gettone: string, risposta: unknown = null) => (await db.query<{ r: Pagina }>("select public.preventivo_da_link($1,$2) r",
  [createHash("sha256").update(gettone).digest("hex"), risposta === null ? null : JSON.stringify(risposta)])).rows[0].r;
const nelRegistro = async (r: string) => (await op(null)).richieste.find((x) => x.id === r)! as Record<string, unknown>;
const scadenza = (giorni: number) => db.exec(`update private.registro_subappalto_commessa set richieste=jsonb_set(richieste,'{0,scadenza}',to_jsonb((((now() at time zone 'Europe/Rome')::date)+(${giorni}))::text))`);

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
  const proposta = migrazione("20300130120000_subappalto_annulla_richiesta.sql");
  await db.exec(proposta);
  await db.exec("create role service_role; create schema storage; create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[])");
  const link = readFileSync("supabase/migrations/20300130130000_subappalto_risposta_da_link.sql", "utf8");
  // Due volte: rilanciarla non cambia niente.
  await db.exec(link); await db.exec(link);
  await db.exec(`insert into auth.users values('${UTENTE_DITTA}');
    insert into public.orders(id,company_id,order_code) values('${COMMESSA}','${AZIENDA}','C-1');
    insert into public.subappaltatori(id,company_id,ragione_sociale,user_id) values('${ALFA}','${AZIENDA}','Alfa','${UTENTE_DITTA}'),('${BETA}','${AZIENDA}','Beta',null);
    insert into public.contratti_subappalto values('${id(30)}','${COMMESSA}','${AZIENDA}','${ALFA}');`);
}, 60_000);
afterAll(() => db?.close());
beforeEach(async () => {
  await chi(UFFICIO);
  await db.exec("delete from private.inviti_preventivo; delete from private.registro_subappalto_commessa; delete from public.preventivi_segnali");
  await db.exec("delete from private.link_preventivo");
  await op({ tipo: "multiple", richiesta: richiesta(R1, ALFA), altre: [{ id: R2, dittaId: BETA }] });
});

it("la ditta apre il link e vede solo le sue righe, mai i soldi del cliente o le altre ditte", async () => {
  const gettone = await crea(R1);
  expect(gettone).toMatch(/^[0-9a-f]{64}$/);
  expect(JSON.stringify((await db.query("select * from private.link_preventivo")).rows)).not.toContain(gettone);
  const pagina = await daLink(gettone);
  expect(pagina).toMatchObject({ stato: "aperta", ditta: "Alfa", richiesta: { id: R1, commessa: "C-1" } });
  expect((pagina!.richiesta!.righe as unknown[])).toEqual([
    { id: "corpo", descrizione: "Scavo", fase: null, unita: "a corpo", quantita: 1, comprende: null },
    { id: "muro", descrizione: "Muro", fase: null, unita: "mq", quantita: 10, comprende: null }]);
  expect(JSON.stringify(pagina)).not.toMatch(/999|Beta|prezzoCliente|destinatario/);
  expect(await daLink("0".repeat(64))).toBeNull();
});

it("prezzi parziali, note, voce esclusa e allegato arrivano nel registro; una seconda risposta no", async () => {
  const [gettone, altro] = [await crea(R1), await crea(R1)];
  const esito = await daLink(gettone, { prezzi: { muro: 12.5 }, note: { muro: "ponteggio escluso" }, escluse: ["corpo"], messaggio: " Da gennaio ", allegato: { percorso: "a/b/c.pdf", nome: "offerta.pdf", altro: 1 } });
  expect(esito).toMatchObject({ stato: "risposta", risposta: { prezzi: { muro: 12.5 }, allegato: { nome: "offerta.pdf" } } });
  expect(JSON.stringify(esito)).not.toContain("a/b/c.pdf");
  const r = await nelRegistro(R1);
  expect(r.offerta).toMatchObject({ prezzi: { muro: 12.5 }, riferimento: "Risposta online", data: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
  expect(r.risposta).toMatchObject({ da: "link", messaggio: "Da gennaio", escluse: ["corpo"], note: { muro: "ponteggio escluso" }, allegato: { percorso: "a/b/c.pdf", nome: "offerta.pdf" } });
  expect(await nelRegistro(R2)).not.toHaveProperty("offerta");
  for (const g of [gettone, altro]) await expect(daLink(g, { prezzi: { muro: 1 } })).rejects.toThrow(/già chiusa/);
  // L'ufficio corregge: alla ditta resta scritto quello che ha mandato lei.
  await op({ tipo: "offerta", id: R1, precedente: r.offerta, offerta: { data: "2026-01-01", riferimento: "tel.", prezzi: { muro: 11 } } });
  expect((await daLink(gettone))!.risposta).toMatchObject({ prezzi: { muro: 12.5 } });
});

it("rifiuta le risposte sbagliate senza scrivere niente", async () => {
  const gettone = await crea(R1);
  for (const sbagliata of [{}, { prezzi: {} }, { prezzi: { muro: 0 } }, { prezzi: { muro: -3 } }, { prezzi: { muro: 1.234 } }, { prezzi: { muro: "12" } }, { prezzi: { muro: 1e12 } },
    { prezzi: { altra: 5 } }, { prezzi: { muro: 5 }, note: { altra: "x" } }, { prezzi: { muro: 5 }, note: { muro: 7 } }, { prezzi: { muro: 5 }, note: { muro: "x".repeat(501) } },
    { prezzi: { muro: 5 }, escluse: ["muro"] }, { prezzi: { muro: 5 }, escluse: ["altra"] }, { prezzi: { muro: 5 }, escluse: "corpo" }, { prezzi: { muro: 5 }, messaggio: "x".repeat(1001) }, [], "x"])
    await expect(daLink(gettone, sbagliata), JSON.stringify(sbagliata).slice(0, 60)).rejects.toMatchObject({ code: "22023" });
  expect((await daLink(gettone))!.stato).toBe("aperta");
  expect(await nelRegistro(R1)).not.toHaveProperty("offerta");
});

it("«Non partecipo» si vede in commessa e si può cambiare idea", async () => {
  const gettone = await crea(R1);
  expect((await daLink(gettone, { rifiuto: true, messaggio: "Siamo pieni" }))!.stato).toBe("rifiutata");
  expect((await nelRegistro(R1)).rifiuto).toMatchObject({ motivo: "Siamo pieni", da: "link" });
  expect((await daLink(gettone, { prezzi: { muro: 9 } }))!.stato).toBe("risposta");
  expect(await nelRegistro(R1)).not.toHaveProperty("rifiuto");
});

it("annullata, scaduta, eliminata o ditta spenta: il link non risponde più; riaperta sì", async () => {
  await op({ tipo: "invia", id: R1 });
  const gettone = await crea(R1);
  await op({ tipo: "annulla", id: R1 });
  const annullata = await daLink(gettone);
  expect(annullata!.stato).toBe("annullata");
  expect(annullata).not.toHaveProperty("richiesta");
  await expect(daLink(gettone, { prezzi: { muro: 9 } })).rejects.toThrow(/non disponibile/);
  await expect(crea(R1)).rejects.toThrow(/chiusa o scaduta/);
  await op({ tipo: "riapri", id: R1 });
  expect((await daLink(gettone))!.stato).toBe("aperta");
  await db.exec(`update public.subappaltatori set is_active=false where id='${ALFA}'`);
  try { expect(await daLink(gettone, { prezzi: { muro: 9 } })).toBeNull(); }
  finally { await db.exec(`update public.subappaltatori set is_active=true where id='${ALFA}'`); }
  const beta = await crea(R2);
  await op({ tipo: "elimina", id: R2 });
  expect(await daLink(beta)).toBeNull();
  await db.exec("update private.link_preventivo set scade_il=now()-interval '1 second'");
  expect(await daLink(gettone)).toBeNull();
});

it("l’ultimo giorno si risponde ancora, il giorno dopo no", async () => {
  const prima = (await op(null)).richieste[0].id;
  await scadenza(0);
  const gettone = await crea(prima);
  expect((await daLink(gettone))!.stato).toBe("aperta");
  await scadenza(-1);
  expect((await daLink(gettone))!.stato).toBe("scaduta");
  await expect(daLink(gettone, { prezzi: { muro: 9 } })).rejects.toThrow(/scaduta/);
});

it("il link lo crea solo chi può modificare la commessa, e la risposta passa solo dal servizio", async () => {
  await chi(LETTORE);
  await expect(crea(R1)).rejects.toThrow(/non consentita/);
  await chi(UTENTE_DITTA);
  await expect(crea(R1)).rejects.toThrow(/non disponibile/);
  await chi(UFFICIO);
  await expect(crea(R1, id(99))).rejects.toThrow(/non disponibile/);
  await expect(crea(id(98))).rejects.toThrow(/non disponibile/);
  const puo = async (ruolo: string, f: string) => (await db.query<{ p: boolean }>("select has_function_privilege($1,$2,'execute') p", [ruolo, f])).rows[0].p;
  for (const ruolo of ["anon", "authenticated"]) for (const f of ["public.preventivo_da_link(text,jsonb)", "private.applica_risposta_ditta(jsonb,jsonb,text)", "private.richiesta_per_ditta(jsonb)"]) expect(await puo(ruolo, f), `${ruolo} ${f}`).toBe(false);
  expect(await puo("service_role", "public.preventivo_da_link(text,jsonb)")).toBe(true);
  expect(await puo("anon", "public.link_preventivo(uuid,uuid,uuid)")).toBe(false);
  expect((await db.query<{ p: boolean }>("select has_table_privilege('authenticated','private.link_preventivo','select') p")).rows[0].p).toBe(false);
});

it("restano validi gli ultimi dieci link: copiarne uno non spegne quello già spedito", async () => {
  const primo = await crea(R1);
  for (let i = 0; i < 9; i++) await crea(R1);
  expect(await daLink(primo)).not.toBeNull();
  await crea(R1);
  expect(await daLink(primo)).toBeNull();
});

it("il portale con accesso segue le stesse regole e accetta ancora la forma di prima", async () => {
  const portale = async (...p: unknown[]) => (await db.query<{ r: unknown }>(p.length ? "select public.portale_preventivi($1,$2,$3) r" : "select public.portale_preventivi() r",
    p.length ? [COMMESSA, p[0], JSON.stringify(p[1])] : [])).rows[0].r;
  await op({ tipo: "pubblica", id: R1 });
  await chi(UTENTE_DITTA);
  expect(await portale()).toEqual([expect.objectContaining({ id: R1, ordine: COMMESSA, parziali: true, rifiutata: false })]);
  expect(JSON.stringify(await portale())).not.toMatch(/999|Beta/);
  await expect(portale(R2, { prezzi: { muro: 1 } })).rejects.toThrow(/non disponibile/);
  expect(await portale(R1, { rifiuto: true })).toBe(true);
  expect(await portale()).toEqual([expect.objectContaining({ rifiutata: true })]);
  expect(await portale(R1, { corpo: 100, muro: 8 })).toBe(true);
  expect(await portale()).toEqual([]);
  await chi(UFFICIO);
  const r = await nelRegistro(R1);
  expect(r).toMatchObject({ offerta: { riferimento: "Portale ditta", prezzi: { corpo: 100, muro: 8 } }, risposta: { da: "portale" } });
});
