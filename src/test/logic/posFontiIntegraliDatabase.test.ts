import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
const migrazione = readFileSync("supabase/migrations/20290802110000_pos_fonti_integrali_guardia.sql", "utf8");
const correzione = readFileSync("supabase/migrations/20290802121337_pos_fonti_integrali_guardia_no_retry.sql", "utf8");
const precedente = readFileSync("supabase/migrations/20281030170000_pos_correzioni_dal_collaudo.sql", "utf8");
const vincolo = precedente.match(/alter table public\.pos_modelli_aziendali add constraint pos_modelli_aziendali_contenuto_check check \([\s\S]*?\);/i)?.[0];
let db: PGlite;
let codiceStorico: unknown;
let metadatiPrima: unknown[], metadatiDopo: unknown[], righePrima: unknown[], righeDopo: unknown[];
const legacy = { versione_modello: 1, lavorazioni: [{ id: "l1", titolo: "Legacy" }] };
const integrale = { ...legacy, lavorazioni: [{ id: "l1", fonti_scheda: { computo: { id: "c1", voci: [{ id: "v1", descrizione_integrale: "Test completo" }] } } }] };
const q = (sql: string, values: unknown[] = []) => db.query(sql, values);
const aggiorna = (id: string, contenuto: unknown, tabella = "pos_documents") => q(`update public.${tabella} set contenuto=$1 where id=$2 returning contenuto`, [JSON.stringify(contenuto), id]);
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon;create role authenticated;create role service_role;
    create table public.pos_documents(id text primary key,company_id text,document_type text default 'pos',status text default 'bozza',contenuto jsonb not null);
    create table public.pos_modelli_aziendali(id text primary key,company_id text,contenuto jsonb not null);
    ${vincolo}
    alter table public.pos_documents enable row level security;alter table public.pos_modelli_aziendali enable row level security;
    create policy tenant on public.pos_documents to authenticated using(company_id=current_setting('test.company',true)) with check(company_id=current_setting('test.company',true));
    create policy tenant on public.pos_modelli_aziendali to authenticated using(company_id=current_setting('test.company',true)) with check(company_id=current_setting('test.company',true));
    grant select,insert,update on public.pos_documents,public.pos_modelli_aziendali to authenticated;
  `);
  // Include already existing format-bearing documents without a marker before installing the guard.
  await q("insert into public.pos_documents values('preesistente','a','pos','bozza',$1)",[JSON.stringify(integrale)]);
  await q("insert into public.pos_documents values('legacy','a','pos','bozza',$1)",[JSON.stringify(legacy)]);
  await q("insert into public.pos_modelli_aziendali values('modello-preesistente','a',$1)",[JSON.stringify(integrale)]);
  await db.exec(migrazione);
  try { await aggiorna("preesistente", legacy); } catch (e) { codiceStorico = (e as { code?: string }).code; }
  const metadati = "select oid,proacl::text,prosecdef,proconfig from pg_proc where proname='pos_fonti_integrali_guardia'";
  const righe = "select 'pos' as tipo,id,contenuto from public.pos_documents union all select 'modello',id,contenuto from public.pos_modelli_aziendali order by tipo,id";
  metadatiPrima = (await q(metadati)).rows; righePrima = (await q(righe)).rows;
  await db.exec(correzione);
  metadatiDopo = (await q(metadati)).rows; righeDopo = (await q(righe)).rows;
}, 30_000);
afterAll(async () => { await db?.close(); });

it("la correzione successiva trasforma il conflitto storico in PT409 senza cambiare identità, sicurezza o dati", async () => {
  expect(codiceStorico).toBe("40001");
  expect(metadatiDopo).toEqual(metadatiPrima); expect(righeDopo).toEqual(righePrima);
  const definizione = ((await q("select pg_get_functiondef('public.pos_fonti_integrali_guardia()'::regprocedure) as definizione")).rows[0] as { definizione: string }).definizione;
  expect(definizione).not.toMatch(/\berrcode\s*=\s*'40001'/i);
  expect(definizione).toMatch(/\berrcode\s*=\s*'PT409'/i);
});

it("blocca la perdita di fonti già presenti senza marker e non modifica il record rifiutato", async () => {
  await expect(aggiorna("preesistente", legacy)).rejects.toMatchObject({ code: "PT409" });
  expect((await q("select contenuto from public.pos_documents where id='preesistente'")).rows[0]).toEqual({ contenuto: integrale });
});
it("il nuovo formato richiede marker1 già al primo inserimento", async () => {
  await expect(q("insert into public.pos_documents(id,company_id,contenuto)values('nuovo','a',$1)",[JSON.stringify(integrale)])).rejects.toMatchObject({ code: "PT409" });
  await expect(q("insert into public.pos_documents(id,company_id,contenuto)values('nuovo','a',$1)",[JSON.stringify({ ...integrale, versione_fonti_integrali: 1 })])).resolves.toBeTruthy();
  await expect(aggiorna("nuovo", legacy)).rejects.toMatchObject({ code: "PT409" });
});
it("permette rimozioni deliberate del nuovo client mantenendo marker1, anche eliminando tutte le schede", async () => {
  await expect(aggiorna("preesistente", { ...legacy, versione_fonti_integrali: 1, lavorazioni: [] })).resolves.toBeTruthy();
  await expect(aggiorna("preesistente", { ...legacy, lavorazioni: [] })).rejects.toMatchObject({ code: "PT409" });
});
it("mantiene compatibile il salvataggio legacy senza nuovi campi", async () => {
  await expect(aggiorna("legacy", { ...legacy, lavorazioni: [{ titolo: "Modifica legacy" }] })).resolves.toBeTruthy();
});
it("rifiuta marker invalidi senza convertire stringhe o valori nulli", async () => {
  for (const versione_fonti_integrali of [0, 2, "1", null])
    await expect(aggiorna("legacy", { ...legacy, versione_fonti_integrali })).rejects.toMatchObject({ code: "22023" });
});
it("protegge anche gli accorpamenti e i marker di descrizione indisponibile", async () => {
  const fonti: Record<string, unknown>[] = [{ accorpamento: null }, { computo: { voci: [{ descrizione_oltre_limite: true }] } }, { computo: { voci: [{ caratteri_descrizione: 20_001 }] } }];
  for (const fonte of fonti)
    await expect(aggiorna("legacy", { ...legacy, lavorazioni: [{ fonti_scheda: fonte }] })).rejects.toMatchObject({ code: "PT409" });
});
it("non perde il controllo cambiando document_type di un POS protetto", async () => {
  await expect(q("update public.pos_documents set document_type='altro',contenuto=$1 where id='nuovo'",[JSON.stringify(legacy)])).rejects.toMatchObject({ code: "PT409" });
});
it("modelli JSON ammettono solo il nuovo marker1, preservando allowlist e controlli esistenti", async () => {
  await expect(aggiorna("modello-preesistente", legacy, "pos_modelli_aziendali")).rejects.toMatchObject({ code: "PT409" });
  await expect(aggiorna("modello-preesistente", { ...legacy, versione_fonti_integrali: 1 }, "pos_modelli_aziendali")).resolves.toBeTruthy();
  const cattivi: Record<string, unknown>[] = [{ ...legacy, segreto: "non ammesso" }, { ...legacy, versione_tecnica: 2 }, { ...legacy, lavorazioni: [] }];
  for (const bad of cattivi)
    await expect(q("insert into public.pos_modelli_aziendali values('bad','a',$1)",[JSON.stringify(bad)])).rejects.toBeTruthy();
});
it("non cambia RLS, permessi sulle righe o SECURITY INVOKER", async () => {
  expect((await q("select prosecdef from pg_proc where proname in ('pos_ha_fonti_integrali','pos_fonti_integrali_guardia')")).rows.every((r: { prosecdef: boolean }) => r.prosecdef === false)).toBe(true);
  expect((await q("select count(*)::int as n from pg_policies where policyname='tenant'")).rows[0]).toEqual({ n: 2 });
  await db.exec("set role authenticated;set test.company='a';");
  await expect(aggiorna("legacy", { ...legacy, versione_fonti_integrali: 1 })).resolves.toBeTruthy();
  await expect(aggiorna("legacy", legacy)).rejects.toMatchObject({ code: "PT409" });
  await db.exec("set test.company='b';");
  expect((await q("select * from public.pos_documents")).rows).toEqual([]);
  await expect(q("insert into public.pos_documents(id,company_id,contenuto)values('intruso','a',$1)",[JSON.stringify(legacy)])).rejects.toMatchObject({ code: "42501" });
  await db.exec("reset role;");
});

it("la correzione forward è idempotente e non riscrive contenuti o privilegi", async () => {
  const prima = (await q("select id,contenuto from public.pos_documents order by id")).rows;
  const funzionePrima = (await q("select oid,proacl::text,prosecdef,proconfig from pg_proc where proname='pos_fonti_integrali_guardia'")).rows;
  await db.exec(correzione);
  expect((await q("select id,contenuto from public.pos_documents order by id")).rows).toEqual(prima);
  expect((await q("select oid,proacl::text,prosecdef,proconfig from pg_proc where proname='pos_fonti_integrali_guardia'")).rows).toEqual(funzionePrima);
  await expect(aggiorna("legacy", legacy)).rejects.toMatchObject({ code: "PT409" });
});
