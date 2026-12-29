/**
 * La proposta «Vedi come» eseguita per intero in un Postgres vero in memoria: chi entra, che cosa vede, che non
 * scriva. PostgREST chiama prima_della_richiesta() all'inizio di ogni transazione: qui lo fa `richiesta()`.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (x: string) => `a0000000-0000-4000-8000-0000000000${x}`;
const AZIENDA = "d0000000-0000-4000-8000-000000000001";
const sessioni: Record<string, string> = { a1: "1", a2: "2", b1: "3" };
let db: PGlite;

async function richiesta<T = Record<string, unknown>>(chi: string, sql: string, { visita, path = "/x" }: { visita?: string; path?: string } = {}): Promise<T[]> {
  return db.transaction(async (tx) => {
    const imposta = (k: string, v: string) => tx.query("select set_config($1, $2, true)", [k, v]);
    await imposta("request.jwt.claims", JSON.stringify({ sub: id(chi), role: "authenticated", session_id: `e0000000-0000-4000-8000-00000000000${sessioni[chi] ?? 9}` }));
    await imposta("request.headers", JSON.stringify({ accept: "*/*", ...(visita === undefined ? {} : { "x-visita": visita }) }));
    await imposta("request.path", path);
    await imposta("role", "authenticated");
    await tx.query("select public.prima_della_richiesta()");
    return (await tx.query<T>(sql)).rows;
  });
}
const entra = async (chi: string, persona: string) => {
  const [r] = await richiesta<{ v: { id: string; segreto: string } }>(chi, `select public.visita_inizia('${AZIENDA}', '${id(persona)}') v`);
  return `${r.v.id}.${r.v.segreto}`;
};

beforeAll(async () => {
  db = new PGlite();
  // In PGlite pgcrypto è un'aggiunta a parte: qui serve solo un segreto qualsiasi.
  await db.exec(readFileSync("src/test/fixtures/visita-base.sql", "utf8").replace("create extension pgcrypto schema extensions;",
    () => "create function extensions.gen_random_bytes(int) returns bytea language sql as $$ select uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) $$;"));
  const proposta = readFileSync("docs/migrazioni-proposte/20300202100000_vedi_come_persona.sql", "utf8");
  await db.exec(`begin; ${proposta} commit;`);
  await db.exec(`begin; ${proposta} commit;`); // si può rilanciare
}, 120_000);
afterAll(() => db?.close());

describe("«Vedi come» nel database", () => {
  it.each([["a1", "a1"], ["a1", "a2"], ["a1", "b2"], ["a1", "b3"], ["a1", "b4"], ["a1", "c1"], ["a1", "51"], ["b1", "b2"], ["b1", "a1"], ["51", "b1"]])(
    "%s non può vedere come %s", async (chi, persona) => { await expect(entra(chi, persona)).rejects.toThrow(); });

  it("vede le righe della persona e non può scrivere, nemmeno con una funzione del proprietario", async () => {
    const visita = await entra("a1", "b1");
    expect(await richiesta("a1", "select id from lavori")).toHaveLength(3);
    expect(await richiesta("a1", "select id from lavori", { visita })).toHaveLength(1);
    expect(await richiesta("a1", "select public.visita_stato() s", { visita })).toEqual([{ s: { persona: id("b1"), in_visita: true, sola_lettura: true } }]);
    for (const sql of ["update lavori set nota='no'", "delete from lavori", "select public.scrive_da_proprietario()", "select public.riapre()"]) {
      await expect(richiesta("a1", sql, { visita })).rejects.toThrow();
    }
    expect((await db.query("select 1 from lavori where nota <> 'x'")).rows).toHaveLength(0);
  });

  it("posta, chat e funzioni personali restano fuori, anche col nome codificato", async () => {
    const visita = await entra("a1", "b1");
    expect(await richiesta("a1", "select id from email_inbox", { visita })).toEqual([{ id: 2 }]);
    expect(await richiesta("a1", "select id from internal_chat_messages", { visita })).toEqual([]);
    expect(await richiesta("b1", "select id from internal_chat_messages")).toHaveLength(1);
    for (const path of ["/rpc/silvio_lista_cartelle", "/rpc/silvio%5Flista_cartelle", "/r%70c/silvio_lista_cartelle", "/rpc/email_imap_get_credentials"]) {
      await expect(richiesta("a1", "select 1", { visita, path })).rejects.toThrow("Parte personale");
    }
  });

  it("intestazione rubata, sbagliata o vuota: errore, mai i dati dell'amministratore", async () => {
    const visita = await entra("a1", "b1");
    await expect(richiesta("a2", "select 1", { visita })).rejects.toThrow("VISITA_FINITA");
    for (const v of ["", "x", `${visita.split(".")[0]}.altro`]) await expect(richiesta("a1", "select 1", { visita: v })).rejects.toThrow("VISITA_FINITA");
  });

  it("finisce da sola, all'uscita e se la persona viene bloccata", async () => {
    let visita = await entra("a1", "b1");
    await db.query("update profiles set is_blocked = true where id = $1", [id("b1")]);
    await expect(richiesta("a1", "select 1", { visita })).rejects.toThrow("VISITA_FINITA");
    await db.query("update profiles set is_blocked = false where id = $1", [id("b1")]);
    await richiesta("a1", `select public.visita_termina('${visita.split(".")[0]}')`);
    await expect(richiesta("a1", "select 1", { visita })).rejects.toThrow("VISITA_FINITA");
    visita = await entra("a1", "b1");
    await db.query("update visite_persona set iniziata_il = now() - interval '1 hour', scade_il = now() - interval '1 second'");
    await expect(richiesta("a1", "select 1", { visita })).rejects.toThrow("VISITA_FINITA");
  });

  it("il registro lo leggono gli amministratori, senza segreto, e nessuno lo ritocca", async () => {
    await entra("a1", "b1");
    expect((await richiesta("a2", "select admin_nome, persona_nome from visite_persona")).at(-1)).toEqual({ admin_nome: "Anna Prova", persona_nome: "Bruno Prova" });
    expect(await richiesta("b1", "select id from visite_persona")).toEqual([]);
    await expect(richiesta("a1", "select segreto_hash from visite_persona")).rejects.toThrow();
    await expect(richiesta("a1", "delete from visite_persona")).rejects.toThrow();
  });

  it("anon non può chiamare nessuna delle funzioni nuove", async () => {
    const { rows } = await db.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname in ('public','private') and p.proname ~ '^(visita_|in_visita)' and has_function_privilege('anon', p.oid, 'execute')`);
    expect(rows).toEqual([]);
  });
});
