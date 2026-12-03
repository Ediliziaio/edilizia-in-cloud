import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
const sql = readFileSync("supabase/migrations/20290808230000_sdi_recupero_tracciato.sql", "utf8");
let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema private;
   create table public.sdi_log(id text primary key,company_id text,documento_id text,evento text,errori jsonb,created_at timestamptz default now());
   grant usage on schema public to authenticated, service_role;
   grant select,insert,update,delete on public.sdi_log to authenticated, service_role;
   insert into public.sdi_log(id,evento)values('storico','invio');`);
  await db.exec(sql); await db.exec(sql);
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
