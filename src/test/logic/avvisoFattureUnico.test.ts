/** Fatture dei fornitori da controllare: un avviso solo per persona, che si aggiorna (01/01/2027). */
// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const SQL = readFileSync("supabase/migrations/20300217090000_avviso_fatture_unico.sql", "utf8").replace(/^set local.*$/gm, "");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZ, ANNA, BRUNO, SPENTO, COMMESSA] = [1, 2, 3, 4, 5].map(id);
let db: PGlite;

type Riga = { user_id: string; title: string; body: string; action_url: string; is_read: boolean; is_dismissed: boolean };
const avvisi = async (chi = ANNA) => (await db.query<Riga>("select * from notifications where user_id=$1 order by created_at", [chi])).rows;
const vivi = async (chi = ANNA) => (await avvisi(chi)).filter((a) => !a.is_read && !a.is_dismissed);
const apri = (n: number, tipo = "ddt", chi: string | null = ANNA, dati = "{}") =>
  db.query("select private.operazioni_eccezione_salva($1,$2,$3,$4,$5,'2027-01-10',$6,$7)",
    [AZ, tipo, id(100 + n), tipo === "cantiere" ? COMMESSA : null, chi, `${tipo === "ddt" ? "Completa i DDT della" : "Verifica la"} fattura ${n}`, dati]);
const chiudi = (n: number, tipo = "ddt") => db.query("select private.operazioni_eccezione_chiudi($1,$2)", [tipo, id(100 + n)]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create schema private;
    create table notifications(id uuid primary key default gen_random_uuid(), company_id uuid not null, user_id uuid not null, type text not null, title text not null,
      body text, entity_type text, entity_id uuid, action_url text, is_read boolean not null default false, is_dismissed boolean not null default false,
      created_at timestamptz not null default now());
    create table operazioni_eccezioni(id uuid primary key default gen_random_uuid(), company_id uuid not null, tipo text not null, origine_id uuid not null,
      commessa_id uuid, responsabile uuid, scadenza date not null, titolo text not null, dati jsonb not null, aperta_il timestamptz not null default now(),
      aggiornata_il timestamptz not null default now(), chiusa_il timestamptz, unique(company_id,tipo,origine_id));
    create function private.avviso_scelto(p_user uuid, p_gruppo text, p_canale text) returns boolean language sql as
      $$ select not (p_user='${SPENTO}' and p_gruppo='fatture' and p_canale='app') $$;`);
  await db.exec(SQL);
  await db.exec(SQL); // si può rilanciare
}, 60_000);
beforeEach(() => db.exec("truncate notifications, operazioni_eccezioni"));
afterAll(() => db.close());

describe("fatture da controllare", () => {
  it("cento fatture importate insieme: un avviso, col numero e l'ultima arrivata", async () => {
    await db.exec("begin"); // il lavoro in coda ne fa 25 per transazione: stesso now()
    for (let n = 1; n <= 100; n++) await apri(n);
    await db.exec("commit");
    const r = await avvisi();
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ title: "100 fatture dei fornitori da controllare", action_url: "/azienda/attivita?tab=eccezioni",
      body: "Bolle da completare: 100\nUltima: Completa i DDT della fattura 100" });
  });

  it("una fattura sola: testo e collegamento diretto, anche se ha due cose da sistemare", async () => {
    await apri(7); await apri(7, "pagamento");
    expect(await avvisi()).toMatchObject([{ title: "Completa i DDT della fattura 7", body: "Da fare entro il 10/01/2027",
      action_url: `/azienda/documenti/fatture-ricevute?fattura=${id(107)}` }]);
  });

  it("letto: la prossima fattura riapre un avviso, un ricalcolo no", async () => {
    await apri(1);
    await db.exec("update notifications set is_read=true");
    await apri(1, "ddt", ANNA, '{"x":1}');
    expect(await avvisi()).toHaveLength(1);
    await apri(2);
    expect((await vivi()).map((a) => a.title)).toEqual(["2 fatture dei fornitori da controllare"]);
  });

  it("sistemandole il numero scende senza risalire in cima, e alla fine l'avviso si chiude", async () => {
    await apri(1); await apri(2); await apri(2, "pagamento"); await apri(3);
    await db.exec("update notifications set created_at='2027-01-01'");
    await chiudi(1);
    const r = await db.query<{ title: string; body: string; fermo: boolean }>("select title,body,created_at='2027-01-01' fermo from notifications");
    expect(r.rows).toEqual([{ title: "2 fatture dei fornitori da controllare", body: "Bolle da completare: 2 · Da verificare prima del pagamento: 1", fermo: true }]);
    await chiudi(2); await chiudi(2, "pagamento"); await chiudi(3);
    expect(await vivi()).toEqual([]);
    expect(await avvisi()).toHaveLength(1);
  });

  it("ognuno il suo; senza responsabile o con il gruppo spento, niente", async () => {
    await apri(1); await apri(2, "pagamento", BRUNO); await apri(3, "ddt", null); await apri(4, "ddt", SPENTO);
    expect([(await avvisi()).length, (await avvisi(BRUNO)).length, (await avvisi(SPENTO)).length]).toEqual([1, 1, 0]);
    expect((await db.query("select 1 from notifications")).rows).toHaveLength(2);
  });

  it("i materiali a rischio restano un avviso per uno, con la loro commessa", async () => {
    await apri(1, "cantiere"); await apri(2, "cantiere");
    expect((await avvisi()).map((a) => a.action_url)).toEqual([1, 2].map(() => `/azienda/ordini/${COMMESSA}`));
  });

  it("se l'avviso non si può scrivere, la fattura resta comunque da controllare", async () => {
    await db.exec("alter table notifications add constraint guasto check (type<>'warning')");
    await apri(1);
    await db.exec("alter table notifications drop constraint guasto");
    expect((await db.query("select 1 from operazioni_eccezioni")).rows).toHaveLength(1);
  });
});
