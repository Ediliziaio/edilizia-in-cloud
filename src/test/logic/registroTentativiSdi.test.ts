import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
const sql = readFileSync("supabase/migrations/20290808230000_sdi_recupero_tracciato.sql", "utf8");
const correzione = readFileSync("supabase/migrations/20290808233000_sdi_log_cancellazioni_referenziali.sql", "utf8");
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema private;
   create table companies(id text primary key);
   create table documenti_fiscali(id text primary key,company_id text references companies(id)on delete cascade);
   create table public.sdi_log(id text primary key,company_id text references companies(id)on delete cascade,
    documento_id text references documenti_fiscali(id)on delete set null,evento text,errori jsonb,created_at timestamptz default now());
   grant usage on schema public to authenticated, service_role;
   grant select,insert,update,delete on public.sdi_log to authenticated, service_role;
   grant select,delete on companies,documenti_fiscali to authenticated;
   insert into public.sdi_log(id,evento)values('storico','invio');`);
  await db.exec(sql); await db.exec(sql);
  // Riproduzione prima della correzione: la SET NULL della FK veniva negata.
  await db.exec("insert into companies values('c0');insert into documenti_fiscali values('d0','c0');insert into sdi_log(id,company_id,documento_id,evento)values('j0','c0','d0','invio_incerto');set role authenticated");
  await expect(db.exec("delete from documenti_fiscali where id='d0'")).rejects.toMatchObject({code:'42501'});
  await db.exec("reset role");
  await db.exec(correzione); await db.exec(correzione);
});
afterAll(async () => db?.close());
it("la migrazione è ripetibile e lascia invariati i registri preesistenti", async () => {
  expect((await db.query("select evento,sdi_verifica_dopo from sdi_log where id='storico'")).rows).toEqual([{ evento: "invio", sdi_verifica_dopo: null }]);
});
it("non basta falsificare il JWT per costruire un tentativo recuperabile", async () => {
  await db.exec("set role authenticated; select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false)");
  await expect(db.exec("insert into public.sdi_log(id,evento)values('falso','invio_incerto')")).rejects.toMatchObject({ code: "42501" });
  await db.exec("reset role");
});
it("solo il servizio può inserire, modificare o cancellare i tentativi protetti", async () => {
  await db.exec("set role service_role; insert into public.sdi_log(id,evento)values('vero','invio_iniziato'); reset role; set role authenticated");
  await expect(db.exec("update public.sdi_log set evento='invio_recuperato' where id='vero'")).rejects.toMatchObject({ code: "42501" });
  await expect(db.exec("delete from public.sdi_log where id='vero'")).rejects.toMatchObject({ code: "42501" });
  await expect(db.exec("update public.sdi_log set evento='invio' where id='vero'")).rejects.toMatchObject({ code: "42501" });
  await db.exec("reset role; set role service_role; update public.sdi_log set evento='invio_recuperato' where id='vero'; reset role");
});
it("il registro ordinario mantiene il comportamento precedente", async () => {
  await db.exec("set role authenticated; insert into public.sdi_log(id,evento)values('normale','evento_ordinario'); reset role");
  expect((await db.query("select evento from sdi_log where id='normale'")).rows).toEqual([{ evento: "evento_ordinario" }]);
});
it("un definer chiamato dall'utente non può falsificare il registro del servizio", async () => {
  await db.exec(`create function public.definer_di_prova()returns void language sql security definer as
   $$insert into public.sdi_log(id,evento)values('tramite_definer','invio_incerto')$$;
   set role authenticated;`);
  await expect(db.exec("select public.definer_di_prova()" )).rejects.toMatchObject({ code: "42501" });
  await db.exec("reset role");
});
it("la FK stacca il documento eliminato e conserva il registro senza sbloccare modifiche dirette", async () => {
  await db.exec("set role authenticated; delete from documenti_fiscali where id='d0'; reset role");
  expect((await db.query("select documento_id,evento from sdi_log where id='j0'")).rows).toEqual([{ documento_id:null,evento:'invio_incerto' }]);
  await db.exec("set role authenticated");
  await expect(db.exec("update sdi_log set evento='invio_recuperato' where id='j0'")).rejects.toMatchObject({code:'42501'});
  await db.exec("reset role");
});
it("la cancellazione autorizzata dell'azienda mantiene la cascata delle FK", async () => {
  await db.exec("insert into companies values('cx');insert into documenti_fiscali values('dx','cx');insert into sdi_log(id,company_id,documento_id,evento)values('jx','cx','dx','invio_incerto');set role authenticated;delete from companies where id='cx';reset role");
  expect((await db.query("select id from sdi_log where id='jx'")).rows).toEqual([]);
});
it("non basta nascondere il padre con la RLS per staccare manualmente un registro", async () => {
  await db.exec("insert into documenti_fiscali values('nascosto','c0');insert into sdi_log(id,company_id,documento_id,evento)values('jn','c0','nascosto','invio_incerto');alter table documenti_fiscali enable row level security;set role authenticated");
  expect((await db.query("select id from documenti_fiscali where id='nascosto'")).rows).toEqual([]);
  await expect(db.exec("update sdi_log set documento_id=null where id='jn'")).rejects.toMatchObject({code:'42501'});
  await db.exec("reset role");
});
