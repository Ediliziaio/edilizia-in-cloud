import { PGlite } from "@electric-sql/pglite";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error laboratorio locale scritto in .mjs, senza tipi
import { COMPANY_A, USER_A, fixtureSchema } from "../../../scripts/search-engine-fixture.mjs";

// 29/12/2026: due parole comuni che raramente stanno insieme costavano 1,4 secondi per ognuna delle sei fasce di
// risultati. Ora si legge una volta sola: qui si controlla che risultati, ordine e «ce ne sono altri» restino uguali.
const cartella = "supabase/migrations";
const nome = "ricerca_fatture_un_passaggio.sql";
const pubblicata = readdirSync(cartella).find((f) => f.endsWith(`_${nome}`));
const nuova = readFileSync(pubblicata ? `${cartella}/${pubblicata}` : `supabase/migrations-pending/${nome}`, "utf8");
const prima = [
  "20290801090001_search_engine_invoice_documents", "20290801090002_search_engine_invoice_ids",
  "20290810110100_fatture_ricerca_parziale", "20290822170100_ricerca_fatture_solo_azienda_cercata",
  "20290822170200_ricerca_fatture_importi_in_un_colpo", "20290822170300_ricerca_fatture_sonda_unica",
  "20290901350000_riduci_memoria_rls_ricerca_e_conteggi_automazioni", "20291228200000_ricerca_fatture_parola_piu_rara",
];

let db: PGlite;
const id = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;
let seme = 7;
const caso = (n: number) => { seme = (seme * 1103515245 + 12345) % 2147483648; return Math.floor(seme / 65536) % n; };
const parole = ["fornitura", "posa", "trasporto", "sconto", "vetro", "telaio", "nr", "porta", "portafinestra", "1220", "50", "srl"];
const frase = (n: number) => Array.from({ length: n }, () => parole[caso(parole.length)]).join(" ");

beforeAll(async () => {
  db = new PGlite();
  await db.exec(fixtureSchema);
  for (const f of prima) {
    expect(existsSync(`${cartella}/${f}.sql`)).toBe(true);
    let sql = readFileSync(`${cartella}/${f}.sql`, "utf8");
    // Questa migrazione contiene anche una parte sulle automazioni, che qui non esistono: si prende solo la ricerca.
    if (f.includes("riduci_memoria_rls")) sql = sql.slice(sql.indexOf("CREATE OR REPLACE FUNCTION search_private.invoice_acl_receipts"), sql.indexOf("DO $postcondition$"));
    await db.exec(sql);
  }
  for (let i = 1; i <= 90; i++) {
    const righe = Array.from({ length: 1 + caso(4) }, () => ({ descrizione: frase(1 + caso(4)), prezzo_unitario: [50, 1220, 7][caso(3)], imponibile: 50 + caso(3) }));
    await db.query(`insert into public.fatture_ricevute(id,company_id,numero_fattura,data_fattura,cedente_ragione_sociale,stato,righe,totale_documento)
      values($1,$2,$3,$4,$5,'ricevuta',$6,$7)`, [id(i), COMPANY_A, `N-${i}`, `202${5 + caso(2)}-0${1 + caso(9)}-1${caso(9)}`, frase(2), JSON.stringify(righe), [1220, 50, 99][caso(3)]]);
  }
  // Ordini d'acquisto con più righe, legati alle fatture nei due modi possibili; uno non legato a niente.
  await db.exec("alter table public.fatture_ricevute add column if not exists purchase_order_id uuid");
  for (let o = 1; o <= 6; o++) {
    await db.query("insert into public.purchase_orders(id,company_id,oda_number,status) values($1,$2,$3,'inviato')", [id(500 + o), COMPANY_A, `ODA-${o}`]);
    for (let r = 1; r <= 3; r++) await db.query("insert into public.purchase_order_items(id,company_id,purchase_order_id,description) values($1,$2,$3,$4)", [id(600 + o * 10 + r), COMPANY_A, id(500 + o), `cerniera ${frase(1)}`]);
    if (o <= 3) await db.query("update public.fatture_ricevute set purchase_order_id=$1 where id=$2", [id(500 + o), id(o)]);
    else if (o <= 5) await db.query("insert into public.fattura_ricevuta_ordini(id,company_id,fattura_id,purchase_order_id) values($1,$2,$3,$4)", [id(700 + o), COMPANY_A, id(o), id(500 + o)]);
  }
  await db.exec(`do $$ declare d text; begin
    select pg_get_functiondef(oid) into d from pg_proc where proname='invoice_acl_order_lines';
    execute replace(d,'search_private.invoice_acl_order_lines(','search_private.righe_ordine_vecchia(');
    select pg_get_functiondef(oid) into d from pg_proc where proname='search_broad_documents';
    execute replace(d,'search_private.search_broad_documents(','search_private.broad_vecchia('); end $$;`);
  await db.exec(`begin; ${nuova} commit;`);
  await db.exec(`grant execute on function search_private.broad_vecchia(uuid,text,jsonb,integer,integer,jsonb) to authenticated;
    grant execute on function search_private.righe_ordine_vecchia() to authenticated;
    select set_config('app.user','${USER_A}',false),set_config('app.company','${COMPANY_A}',false),set_config('app.billing','true',false),set_config('search.azienda','${COMPANY_A}',false);
    set role authenticated;`);
}, 120_000);
afterAll(async () => { await db?.close(); });

const chiama = async (funzione: string, q: object, limite: number, salto: number) =>
  (await db.query<{ r: { results: { id: string }[]; hasMore: boolean } }>(
    `select search_private.${funzione}($1,'ricevute',$2,$3,$4,'{}') r`, [COMPANY_A, JSON.stringify(q), limite, salto])).rows[0].r;

describe("ricerca fatture in un passaggio", () => {
  const base = { version: "1", terms: [] as string[], phrases: [] as string[], excluded: [] as string[], filters: [] as object[] };
  const richieste: [string, object][] = [
    ["una parola", { ...base, terms: ["fornitura"] }],
    ["una parte di parola", { ...base, terms: ["port"] }],
    ["due parole", { ...base, terms: ["sconto", "trasporto"] }],
    ["tre parole", { ...base, terms: ["sconto", "trasporto", "vetro"] }],
    ["un numero che è anche un importo", { ...base, terms: ["1220"] }],
    ["un numero breve", { ...base, terms: ["50"] }],
    ["una frase", { ...base, phrases: ["fornitura posa"] }],
    ["una parola esclusa", { ...base, terms: ["vetro"], excluded: ["telaio"] }],
    ["un anno", { ...base, terms: ["srl"], filters: [{ field: "anno", operator: ":", value: "2025" }] }],
    ["un prezzo", { ...base, terms: ["posa"], filters: [{ field: "prezzo", operator: ">", value: "40" }] }],
    ["solo filtri", { ...base, filters: [{ field: "anno", operator: ":", value: "2026" }] }],
    ["una parola delle righe d'ordine", { ...base, terms: ["cerniera"] }],
    ["niente", { ...base, terms: ["inesistente"] }],
  ];

  it.each(richieste)("%s: identica alla vecchia, pagina per pagina", async (_nome, q) => {
    for (const [limite, salto] of [[5, 0], [5, 5], [25, 0], [100, 0]]) {
      expect(await chiama("search_broad_documents", q, limite, salto)).toEqual(await chiama("broad_vecchia", q, limite, salto));
      const soloId = { ...q, mode: "ids" };
      expect(await chiama("search_broad_documents", soloId, limite, salto)).toEqual(await chiama("broad_vecchia", soloId, limite, salto));
    }
  }, 60_000);

  it("le prove trovano davvero qualcosa", async () => {
    expect((await chiama("search_broad_documents", { ...base, terms: ["fornitura"] }, 5, 0)).hasMore).toBe(true);
    expect((await chiama("search_broad_documents", { ...base, terms: ["sconto", "trasporto"] }, 100, 0)).results.length).toBeGreaterThan(3);
    expect((await chiama("search_broad_documents", { ...base, terms: ["1220"] }, 100, 0)).results.length).toBeGreaterThan(10);
  });

  it("le righe d'ordine leggibili sono le stesse, con e senza azienda cercata", async () => {
    const righe = async (f: string) => (await db.query(`select * from search_private.${f}() order by 1,2,3,4`)).rows;
    for (const azienda of [COMPANY_A, "", id(999)]) {
      await db.query("select set_config('search.azienda',$1,false)", [azienda]);
      expect(await righe("invoice_acl_order_lines")).toEqual(await righe("righe_ordine_vecchia"));
      expect((await righe("invoice_acl_order_lines")).length).toBe(azienda === id(999) ? 0 : 15);
    }
    await db.query("select set_config('search.azienda',$1,false)", [COMPANY_A]);
  });

  it("chi non può leggere le fatture non trova niente", async () => {
    await db.exec("select set_config('app.billing','false',false)");
    expect((await chiama("search_broad_documents", { ...base, terms: ["fornitura"] }, 25, 0)).results).toEqual([]);
    await db.exec("select set_config('app.billing','true',false)");
  });
});
