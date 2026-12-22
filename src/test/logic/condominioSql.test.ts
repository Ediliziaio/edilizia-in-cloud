// @vitest-environment node
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

const u = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const FILE = "20291231230000_condominio.sql";
const sql = () => {
  for (const cartella of ["migrations-pending", "migrations"]) {
    try { return readFileSync(`supabase/${cartella}/${FILE}`, "utf8"); } catch { /* spostata */ }
  }
  throw new Error(`${FILE} non trovata`);
};
const AZIENDA = u(9), ALTRA = u(10), UTENTE = u(7), PALAZZO = u(50), VICINO = u(51), TETTO = u(52), BAGNO = u(53), ALTRUI = u(54), CONDO = u(21), ROSSI = u(22);
const GEN = u(70), ASC = u(71), P1 = u(81), P2 = u(82);
let db: PGlite;
const come = async <T,>(q: string) => {
  await db.exec("set role authenticated");
  try { return (await db.query<T>(q)).rows; } finally { await db.exec("reset role"); }
};
type Letto = { importi_visibili: boolean; versione: number; quote_attive: boolean; amministratore: { id: string; nome: string; telefono: string | null } | null;
  proprieta: { id: string; nome: string }[]; tabelle: { id: string; valori: Record<string, number> }[]; lavori: { id: string; pattuito: number; tabella: string | null }[]; versamenti: { id: string; importo: number }[] };
const leggi = async (id = PALAZZO) => (await come<{ d: Letto }>(`select condominio_leggi('${id}') d`))[0].d;
const salva = (versione: number, tabelle: unknown[], proprieta: unknown[], id = PALAZZO) =>
  come(`select condominio_proprietari_salva('${id}', ${versione}, '${JSON.stringify(tabelle)}', '${JSON.stringify(proprieta)}')`);
const DUE = [{ id: P1, nome: "Rossi", unita: "Int. 1", valori: { [GEN]: 400.5 } }, { id: P2, nome: "Bianchi", unita: "Int. 2", valori: { [GEN]: 599.5 } }];
const TAB = [{ id: GEN, nome: "Generale" }];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema private; create schema auth;
    grant usage on schema private, auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $f$ select nullif(current_setting('test.uid', true), '')::uuid $f$;
    create table companies(id uuid primary key); create table permessi(user_id uuid, permesso text, company_id uuid);
    create function has_permission_for_company(a uuid, b text, c uuid) returns boolean language sql stable security definer as $f$
      select exists(select 1 from permessi p where p.user_id=a and p.permesso=b and p.company_id=c) $f$;
    create function utente_bloccato() returns boolean language sql stable as $f$ select coalesce(current_setting('test.bloccato', true), '') = 'si' $f$;
    create function utente_e_cliente_esterno() returns boolean language sql stable as $f$ select coalesce(current_setting('test.esterno', true), '') = 'si' $f$;
    create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql as $f$ select false $f$;
    create table profiles(id uuid primary key, company_id uuid, business_name text, first_name text, last_name text);
    create table orders(client_name text, id uuid primary key, company_id uuid not null, customer_id uuid, description text, total_amount numeric default 0, vat_rate numeric default 10,
      vat_breakdown jsonb, commessa_generale_id uuid, deleted_at timestamptz);
    create table commesse_generali(order_id uuid primary key references orders(id), company_id uuid, modello text,
      constraint commesse_generali_modello check (modello in ('appalto','sviluppo','compravendita','manutenzione')));
    create table company_commesse_generali_settings(company_id uuid primary key, modelli_attivi text[] default '{}',
      constraint company_commesse_generali_modelli check (modelli_attivi <@ array['appalto','sviluppo','compravendita','manutenzione']));
    create function commesse_generali_impostazioni_salva(m text[]) returns boolean language plpgsql as $f$ begin
      return m <@ array['appalto', 'sviluppo', 'compravendita', 'manutenzione']; end $f$;
    create function generale_nome_modello(p_modello text) returns text language sql immutable as $f$
      select case p_modello when 'manutenzione' then 'Manutenzioni' else p_modello end $f$;
    create function silvio_tool_commessa_generale(e jsonb, r jsonb) returns text language plpgsql as $f$ declare v_def_figlie text; begin
      v_def_figlie := case when e ->> 'modello' = 'appalto' then 'ordini di lavoro' else 'unità' end;
      if true and r -> 'generale' ->> 'valore' is null then v_def_figlie := v_def_figlie || ' senza ricavi'; end if;
      if true and nullif(e -> 'piano', 'null'::jsonb) is null then v_def_figlie := v_def_figlie || ' senza piano'; end if;
      return v_def_figlie; end $f$;
    create function private.office_visible_order(p uuid) returns boolean language sql stable security definer as $f$
      select exists(select 1 from public.orders o join public.permessi p1 on p1.company_id = o.company_id and p1.user_id = auth.uid() where o.id = p) $f$;
    create function private.office_order_rights(p uuid) returns jsonb language sql stable security definer as $f$
      select jsonb_build_object('amounts', public.has_permission_for_company(auth.uid(), 'importi', o.company_id)) from public.orders o where o.id = p $f$;
    create view commesse_valore_pattuito as select id, total_amount + 100 as total_amount from orders;
    insert into companies values('${AZIENDA}'), ('${ALTRA}'); insert into profiles values('${CONDO}','${AZIENDA}','Condominio Verdi',null,null), ('${ROSSI}','${AZIENDA}','','Mario','Rossi');`);
  await db.exec(sql());
  await db.exec(sql()); // idempotente
  await db.exec(`insert into orders(id,company_id,customer_id,description,total_amount,commessa_generale_id) values
      ('${PALAZZO}','${AZIENDA}','${CONDO}','Condominio Verdi',0,null), ('${VICINO}','${AZIENDA}','${CONDO}','Condominio Blu',0,null), ('${ALTRUI}','${ALTRA}',null,'Altri',0,null),
      ('${TETTO}','${AZIENDA}','${CONDO}','Tetto',10000,'${PALAZZO}'), ('${BAGNO}','${AZIENDA}','${ROSSI}','Bagno',5000,'${PALAZZO}');
    insert into commesse_generali values('${PALAZZO}','${AZIENDA}','condominio'), ('${VICINO}','${AZIENDA}','condominio'), ('${ALTRUI}','${ALTRA}','condominio');`);
}, 30000);
afterAll(() => db.close());
beforeEach(() => db.exec(`delete from condomini; delete from condominio_amministratori; delete from permessi; select set_config('test.esterno','',false), set_config('test.bloccato','',false);
  insert into permessi select '${UTENTE}', p, '${AZIENDA}' from unnest(array['can_view_orders','can_edit_orders','importi']) p; select set_config('test.uid','${UTENTE}',false);`));

it("il tipo nuovo si accende e ha un nome", async () => {
  expect((await db.query<{ a: boolean; n: string }>("select commesse_generali_impostazioni_salva(array['condominio']) a, generale_nome_modello('condominio') n")).rows[0]).toEqual({ a: true, n: "Condominio" });
});

it("Silvio non cerca ricavi e piano in un condominio, negli altri tipi sì", async () => {
  const dice = async (m: string) => (await db.query<{ d: string }>(`select silvio_tool_commessa_generale('{"modello":"${m}"}', '{"generale":{}}') d`)).rows[0].d;
  expect(await dice("condominio")).toBe("lavori");
  expect(await dice("manutenzione")).toBe("lavori");
  expect(await dice("sviluppo")).toBe("unità senza ricavi senza piano");
});

it("cambiare studio non rinomina quello vecchio negli altri palazzi, e uno scritto due volte resta uno", async () => {
  const studi = async () => (await come<{ e: { nome: string; telefono: string; palazzi: number }[] }>(`select condominio_amministratori_elenco('${AZIENDA}') e`))[0].e.map((a) => [a.nome, a.telefono, a.palazzi]);
  await come(`select condominio_amministratore_salva('${PALAZZO}', null, 'Studio Neri', '333')`);
  const id = (await leggi()).amministratore!.id;
  await come(`select condominio_amministratore_salva('${VICINO}', '${id}', 'Studio Bianchi', '333')`);
  expect(await studi()).toEqual([["Studio Neri", "333", 2]]);
  await come(`select condominio_amministratore_salva('${VICINO}', null, 'studio neri ', '')`);
  expect(await studi()).toEqual([["Studio Neri", "333", 2]]);
  await come(`select condominio_amministratore_salva('${VICINO}', null, 'Studio Verdi', '1')`);
  expect(await studi()).toEqual([["Studio Neri", "333", 1], ["Studio Verdi", "1", 1]]);
  await come(`select condominio_amministratore_salva('${PALAZZO}', null, '')`);
  expect(await studi()).toEqual([["Studio Verdi", "1", 1]]);
});

it("salva i proprietari in un colpo e li rilegge; una seconda scheda aperta non li sovrascrive", async () => {
  expect((await leggi()).versione).toBe(0);
  await salva(0, TAB, DUE);
  const d = await leggi();
  expect(d.versione).toBe(1);
  expect(d.proprieta.map((p) => p.nome)).toEqual(["Rossi", "Bianchi"]);
  expect(d.tabelle).toEqual([{ id: GEN, nome: "Generale", valori: { [P1]: 400.5, [P2]: 599.5 } }]);
  expect(d.lavori.find((l) => l.id === TETTO)).toMatchObject({ pattuito: 10100, tabella: null });
  expect(d.lavori.map((l) => (l as unknown as { cliente_nome: string }).cliente_nome).sort()).toEqual(["Condominio Verdi", "Mario Rossi"]);
  await expect(salva(0, TAB, [])).rejects.toThrow("Qualcun altro");
  await expect(salva(1, [], [])).rejects.toThrow("da 1 a 20");
});

it("chi ha già versato non si toglie, e tiene i versamenti quando l'elenco cambia", async () => {
  await salva(0, TAB, DUE);
  await come(`select condominio_quote_attiva('${PALAZZO}', true)`);
  const [{ v }] = await come<{ v: string }>(`select condominio_versamento_salva('${PALAZZO}', '${P1}', 1500.255, '2026-12-10', ' prima rata ') v`);
  await expect(salva(1, TAB, [DUE[1]])).rejects.toThrow("Rossi");
  await salva(1, [...TAB, { id: ASC, nome: "Ascensore" }], [DUE[1], { ...DUE[0], nome: "Rossi Mario" }]);
  const d = await leggi();
  expect(d.quote_attive).toBe(true);
  expect(d.versamenti).toMatchObject([{ id: v, importo: 1500.26, nota: "prima rata" }]);
  expect(d.proprieta.map((p) => p.nome)).toEqual(["Bianchi", "Rossi Mario"]);
  await come(`select condominio_versamento_elimina('${PALAZZO}', '${v}')`);
  await salva(2, TAB, [DUE[1]]);
  expect((await leggi()).proprieta).toHaveLength(1);
  await expect(come(`select condominio_versamento_salva('${PALAZZO}', '${P1}', 10, '2026-12-10')`)).rejects.toThrow("non trovato");
  await expect(come(`select condominio_versamento_salva('${PALAZZO}', '${P2}', 0, '2026-12-10')`)).rejects.toThrow("importo");
});

it("un lavoro usa la tabella scelta, che torna alla prima se la tabella sparisce", async () => {
  await salva(0, [...TAB, { id: ASC, nome: "Ascensore" }], DUE);
  await come(`select condominio_lavoro_tabella('${PALAZZO}', '${TETTO}', '${ASC}')`);
  expect((await leggi()).lavori.find((l) => l.id === TETTO)?.tabella).toBe(ASC);
  await expect(come(`select condominio_lavoro_tabella('${VICINO}', '${TETTO}', '${ASC}')`)).rejects.toThrow("non trovati");
  await salva(1, TAB, DUE);
  expect((await leggi()).lavori.find((l) => l.id === TETTO)?.tabella).toBeNull();
});

it("l'amministratore serve per più palazzi, e i recapiti si aggiornano ovunque", async () => {
  await come(`select condominio_amministratore_salva('${PALAZZO}', null, 'Studio Neri', '333', '')`);
  const id = (await leggi()).amministratore!.id;
  await come(`select condominio_amministratore_salva('${VICINO}', '${id}', 'Studio Neri', '334', null)`);
  expect((await leggi()).amministratore).toMatchObject({ id, telefono: "334" });
  expect((await come<{ e: { palazzi: number }[] }>(`select condominio_amministratori_elenco('${AZIENDA}') e`))[0].e).toMatchObject([{ nome: "Studio Neri", palazzi: 2 }]);
  await come(`select condominio_amministratore_salva('${PALAZZO}', null, '')`);
  expect((await leggi()).amministratore).toBeNull();
  expect((await come<{ e: unknown[] }>(`select condominio_amministratori_elenco('${ALTRA}') e`))[0].e).toEqual([]);
});

it("chi non vede gli importi non vede nomi, quote né chi non ha pagato", async () => {
  await salva(0, TAB, DUE);
  await come(`select condominio_quote_attiva('${PALAZZO}', true)`);
  await db.exec("delete from permessi where permesso = 'importi'");
  expect(await leggi()).toMatchObject({ importi_visibili: false, quote_attive: false, proprieta: [], tabelle: [], versamenti: [] });
  // Quali lavori ci sono e per chi si vede già dall'elenco delle commesse; quanto valgono no.
  expect((await leggi()).lavori.map((l) => Object.keys(l).sort().join())).toEqual(["cliente,cliente_nome,id", "cliente,cliente_nome,id"]);
  await expect(salva(1, TAB, DUE)).rejects.toThrow("vede gli importi");
  await expect(come(`select condominio_versamento_salva('${PALAZZO}', '${P1}', 10, '2026-12-10')`)).rejects.toThrow("vede gli importi");
});

it("tabelle chiuse al browser; altre aziende, clienti del portale, bloccati e chi non può modificare restano fuori", async () => {
  await salva(0, TAB, DUE);
  for (const t of ["condomini", "condominio_proprieta", "condominio_millesimi", "condominio_versamenti", "condominio_amministratori"])
    await expect(come(`select * from ${t}`)).rejects.toThrow("permission denied");
  await expect(come(`select private.condominio_scrivibile('${PALAZZO}', false)`)).rejects.toThrow("permission denied");
  await expect(leggi(ALTRUI)).rejects.toThrow("non disponibile");
  await expect(salva(0, TAB, DUE, ALTRUI)).rejects.toThrow("permesso");
  await expect(salva(0, TAB, DUE, VICINO)).rejects.toThrow("altro condominio");
  await db.exec("select set_config('test.esterno','si',false)");
  await expect(leggi()).rejects.toThrow("non disponibile");
  await db.exec("select set_config('test.esterno','',false), set_config('test.bloccato','si',false)");
  await expect(leggi()).rejects.toThrow("non disponibile");
  await expect(salva(1, TAB, DUE)).rejects.toThrow("permesso");
  await db.exec("select set_config('test.bloccato','',false); delete from permessi where permesso = 'can_edit_orders'");
  await expect(salva(1, TAB, DUE)).rejects.toThrow("permesso");
});
