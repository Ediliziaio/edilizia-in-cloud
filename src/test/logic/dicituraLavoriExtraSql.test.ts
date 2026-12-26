/**
 * «Lavori extra» al posto di «variante» nei messaggi del database (26/12/2026). La migrazione riscrive frasi dentro
 * funzioni che esistono già: qui gira quella vera, su funzioni finte che contengono ognuna una delle frasi vecchie.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const NOME = "dicitura_lavori_extra.sql";
/** Si cerca per nome: quando si applica cambia cartella, e la prova deve valere lo stesso. */
const leggi = (cartelle: string[]) => {
  const file = cartelle.flatMap(c => readdirSync(c).filter(f => f.endsWith(`_${NOME}`)).map(f => `${c}/${f}`));
  expect(file).toHaveLength(1);
  return readFileSync(file[0], "utf8");
};
const MIGRAZIONE = leggi(["supabase/migrations-pending", "supabase/migrations"]);
const RITORNO = leggi(["supabase/rollback"]);
const FRASI = [...MIGRAZIONE.matchAll(/\(\$v\$([\s\S]*?)\$v\$,\s*\$n\$([\s\S]*?)\$n\$\)/g)].map(m => ({ vecchia: m[1], nuova: m[2] }));

let pg: PGlite;
const corpi = async () => (await pg.query<{ proname: string; prosrc: string }>(
  "select proname, prosrc from pg_proc where proname like 'finta_%' order by proname")).rows;
const lancia = (sql: string) => pg.exec(`begin;${sql}\ncommit;`).catch(async e => { await pg.exec("rollback"); throw e; });

beforeAll(async () => { pg = new PGlite(); });
afterAll(async () => { await pg.close(); });
beforeEach(async () => {
  await pg.exec(`drop schema if exists private cascade; drop schema public cascade; create schema public; create schema private;
    create table private.definizioni_sostituite(versione text, oggetto text, definizione text, primary key(versione,oggetto));`);
  await pg.exec("set check_function_bodies = off");
  for (const [i, f] of FRASI.entries())
    await pg.exec(`create function ${i % 2 ? "private" : "public"}.finta_${String(i).padStart(2, "0")}() returns void language plpgsql security definer set search_path to '' as $corpo$ /* ${f.vecchia} */ begin perform 'variante'; end $corpo$`);
});

describe("dicitura «lavori extra» nel database", () => {
  it("ogni frase vecchia parla di varianti, ogni frase nuova no", () => {
    expect(FRASI.length).toBeGreaterThan(40);
    for (const f of FRASI) expect(f.nuova).not.toMatch(/variant[ei]|\b(una|la|della|questa) lavoro|approvata|rifiutata|Firmata/i);
  });

  it("riscrive le frasi e lascia stare le chiavi tecniche; la seconda volta non fa niente", async () => {
    await lancia(MIGRAZIONE);
    const dopo = await corpi();
    dopo.forEach((r, i) => {
      expect(r.prosrc).toContain(FRASI[i].nuova);
      expect(r.prosrc).not.toContain(FRASI[i].vecchia);
      expect(r.prosrc).toContain("perform 'variante'");
    });
    await lancia(MIGRAZIONE);
    expect(await corpi()).toEqual(dopo);
  });

  it("il ritorno rimette le definizioni di prima", async () => {
    const prima = await corpi();
    await lancia(MIGRAZIONE);
    await lancia(RITORNO);
    expect(await corpi()).toEqual(prima);
  });

  it("l'impronta di chi legge gli importi segue il testo, all'andata e al ritorno", async () => {
    await pg.exec(`create table private.commessa_importi_lettori_verificati(funzione text primary key, body_md5 text);
      insert into private.commessa_importi_lettori_verificati select 'private.finta_01', md5(prosrc) from pg_proc where proname='finta_01';
      insert into private.commessa_importi_lettori_verificati values ('private.finta_03','gia-diversa');`);
    const stato = async () => (await pg.query<{ funzione: string; body_md5: string; ora: string }>(
      `select l.funzione, l.body_md5, md5(p.prosrc) ora from private.commessa_importi_lettori_verificati l
         join pg_proc p on 'private.'||p.proname=l.funzione order by 1`)).rows;
    const prima = await stato();
    await lancia(MIGRAZIONE);
    const dopo = await stato();
    expect(dopo[0].body_md5).toBe(dopo[0].ora);
    expect(dopo[0].body_md5).not.toBe(prima[0].body_md5);
    expect(dopo[1].body_md5).toBe("gia-diversa");
    await lancia(RITORNO);
    expect(await stato()).toEqual(prima);
  });

  it("se una frase non c'è più si ferma e non cambia niente", async () => {
    await pg.exec("drop function public.finta_00()");
    const prima = await corpi();
    await expect(lancia(MIGRAZIONE)).rejects.toThrow(/Frase non trovata/);
    expect(await corpi()).toEqual(prima);
  });
});
