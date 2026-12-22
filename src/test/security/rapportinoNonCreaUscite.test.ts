// Il rapportino non crea uscite in contabilità: le funzioni vere, in un Postgres isolato e senza dati cliente.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const CARTELLA = "supabase/migrations/";
const NUOVA = `${CARTELLA}20291231160000_rapportino_non_crea_uscite.sql`;
const C = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", O = "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb";
const R = "cccccccc-cccc-4ccc-cccc-cccccccccccc", V = "ffffffff-ffff-4fff-ffff-ffffffffffff";
const db = new PGlite();

beforeAll(async () => {
  await db.exec(`
    create role anon; create role authenticated; create schema private;
    create function private.rendiconto_dai_rapportini() returns boolean language sql as $$select true$$;
    create table campo_rapportini(id uuid primary key, company_id uuid, order_id uuid, approvato boolean, data_lavoro date);
    create table rapportino_voci_libere(id uuid primary key default gen_random_uuid(),rapportino_id uuid,company_id uuid,order_id uuid,descrizione text,quantita numeric,unita text,costo_unitario numeric,vendita_unitaria numeric,company_cost_id uuid,appalto_tariffa_id uuid,viaggio jsonb,updated_at timestamptz default now());
    create table company_costs(id uuid primary key default gen_random_uuid(),company_id uuid,name text,cost_type text,amount numeric,recurrence text,due_date date,is_paid boolean,paid_date date,category text,notes text,order_id uuid,senza_fattura boolean);
    create table appalto_rendiconto_righe(id uuid default gen_random_uuid(),order_id uuid,data date,tariffa_id uuid,quantita numeric,employee_id uuid,fase_id uuid,origine text,rapportino_id uuid,stato text,descrizione text,unita_misura text,prezzo_unitario numeric,costo_interno numeric,note text,voce_libera_id uuid,extra_contratto boolean);
    alter table appalto_rendiconto_righe add column if not exists extra_contratto boolean;
  `);
  const originale = readFileSync(`${CARTELLA}20290115160000_rapportino_voci_libere.sql`, "utf8");
  const ritira = originale.indexOf("create or replace function public.rapportino_voce_ritira(");
  await db.exec(originale.slice(ritira, originale.indexOf("$$;", ritira) + 3));
  const nuova = readFileSync(NUOVA, "utf8");
  await db.exec(nuova);
  await db.exec(nuova); // rilanciabile
  const trigger = originale.indexOf("create or replace function public.rapportino_voci_trg(");
  await db.exec(originale.slice(trigger, originale.indexOf("-- Il quadro economico", trigger)));
}, 30_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`truncate rapportino_voci_libere, company_costs, appalto_rendiconto_righe, campo_rapportini;
    insert into campo_rapportini values('${R}','${C}','${O}',false,'2026-11-06');
    insert into rapportino_voci_libere(id, rapportino_id, descrizione, quantita, unita, costo_unitario, vendita_unitaria)
      values('${V}','${R}','Tegole',100,'cad',1.5,2);`);
});

const approva = (si: boolean) => db.query("update campo_rapportini set approvato = $1 where id = $2", [si, R]);
const costi = async () => (await db.query<{ name: string; importo: number }>("select name, amount::float8 importo from company_costs")).rows;

describe("Il rapportino non crea uscite", () => {
  it("approvandolo non nasce nessuna uscita, e il costo resta nella voce e nel rendiconto", async () => {
    await approva(true);
    expect(await costi()).toEqual([]);
    expect((await db.query("select costo_unitario::float8 c, company_cost_id from rapportino_voci_libere")).rows).toEqual([{ c: 1.5, company_cost_id: null }]);
    expect((await db.query("select prezzo_unitario::float8 p, costo_interno::float8 c from appalto_rendiconto_righe")).rows).toEqual([{ p: 2, c: 150 }]);
  });

  it("nemmeno correggendo la voce o aggiungendone una a rapportino già approvato", async () => {
    await approva(true);
    await db.exec(`update rapportino_voci_libere set quantita = 200 where id = '${V}';
      insert into rapportino_voci_libere(rapportino_id, descrizione, quantita, unita, costo_unitario) values('${R}','Chiodi',1,'pacco',21);`);
    expect(await costi()).toEqual([]);
  });

  it("una copia nata prima segue la voce e sparisce se il rapportino torna da approvare", async () => {
    await db.exec(`insert into company_costs(company_id, name, amount) values('${C}','Tegole',150);
      update campo_rapportini set approvato = true;
      update rapportino_voci_libere set company_cost_id = (select id from company_costs);
      update rapportino_voci_libere set quantita = 200;`);
    expect(await costi()).toEqual([{ name: "Tegole", importo: 300 }]);
    await approva(false);
    expect(await costi()).toEqual([]);
  });

  it("nessuna migrazione successiva rimette la copia in contabilità", () => {
    // Dalla più recente all'indietro, fermandosi alla prima: rileggerle tutte supera il tempo del test.
    const FIRMA = /create or replace function public\.rapportino_voce_applica\(/i;
    let ultima = "";
    for (const f of readdirSync(CARTELLA).filter((x) => x.endsWith(".sql")).sort().reverse()) {
      const testo = readFileSync(CARTELLA + f, "utf8");
      if (FIRMA.test(testo)) { ultima = testo; break; }
    }
    expect(ultima).not.toBe("");
    const inizio = ultima.search(FIRMA);
    expect(ultima.slice(inizio, ultima.indexOf("$function$;", inizio))).not.toMatch(/insert into public\.company_costs/i);
  });
});
