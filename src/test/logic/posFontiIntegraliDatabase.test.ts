import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, expect, it } from "vitest";
const migrazione = readFileSync("supabase/migrations/20290802110000_pos_fonti_integrali_guardia.sql", "utf8");
const precedente = readFileSync("supabase/migrations/20281030170000_pos_correzioni_dal_collaudo.sql", "utf8");
const vincolo = precedente.match(/alter table public\.pos_modelli_aziendali add constraint pos_modelli_aziendali_contenuto_check check \([\s\S]*?\);/i)?.[0];
let db: PGlite;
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
}, 30_000);
afterAll(async () => { await db?.close(); });

it("blocca la perdita di fonti già presenti senza marker e non modifica il record rifiutato", async () => {
  await expect(aggiorna("preesistente", legacy)).rejects.toMatchObject({ code: "40001" });
  expect((await q("select contenuto from public.pos_documents where id='preesistente'")).rows[0]).toEqual({ contenuto: integrale });
});
it("il nuovo formato richiede marker1 già al primo inserimento", async () => {
  await expect(q("insert into public.pos_documents(id,company_id,contenuto)values('nuovo','a',$1)",[JSON.stringify(integrale)])).rejects.toMatchObject({ code: "40001" });
  await expect(q("insert into public.pos_documents(id,company_id,contenuto)values('nuovo','a',$1)",[JSON.stringify({ ...integrale, versione_fonti_integrali: 1 })])).resolves.toBeTruthy();
  await expect(aggiorna("nuovo", legacy)).rejects.toMatchObject({ code: "40001" });
});
it("permette rimozioni deliberate del nuovo client mantenendo marker1, anche eliminando tutte le schede", async () => {
  await expect(aggiorna("preesistente", { ...legacy, versione_fonti_integrali: 1, lavorazioni: [] })).resolves.toBeTruthy();
  await expect(aggiorna("preesistente", { ...legacy, lavorazioni: [] })).rejects.toMatchObject({ code: "40001" });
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
    await expect(aggiorna("legacy", { ...legacy, lavorazioni: [{ fonti_scheda: fonte }] })).rejects.toMatchObject({ code: "40001" });
});
it("non perde il controllo cambiando document_type di un POS protetto", async () => {
  await expect(q("update public.pos_documents set document_type='altro',contenuto=$1 where id='nuovo'",[JSON.stringify(legacy)])).rejects.toMatchObject({ code: "40001" });
});
it("modelli JSON ammettono solo il nuovo marker1, preservando allowlist e controlli esistenti", async () => {
  await expect(aggiorna("modello-preesistente", legacy, "pos_modelli_aziendali")).rejects.toMatchObject({ code: "40001" });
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
  await expect(aggiorna("legacy", legacy)).rejects.toMatchObject({ code: "40001" });
  await db.exec("set test.company='b';");
  expect((await q("select * from public.pos_documents")).rows).toEqual([]);
  await expect(q("insert into public.pos_documents(id,company_id,contenuto)values('intruso','a',$1)",[JSON.stringify(legacy)])).rejects.toMatchObject({ code: "42501" });
  await db.exec("reset role;");
});
