// D11: il credito di una nota già collegata a una fattura pagata si usa su un'altra, una volta sola.
// Funzioni con il corpo di produzione (lette in sola lettura il 30/12/2026); tabelle e dati finti.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const C = id(1), U = id(2), A = id(10), B = id(11), N = id(12), CA = id(20), CB = id(21);
const { funzioni, tabelle } = JSON.parse(readFileSync("src/test/fixtures/notaCreditoResto.produzione.json", "utf8")) as
  { funzioni: string[]; tabelle: Record<string, string[]> };
const migrazione = readFileSync("supabase/migrations/20300205090500_nota_credito_credito_che_avanza.sql", "utf8");
let db: PGlite;

const stub = `
create role authenticated; create role service_role; create role anon;
create schema auth; create schema private;
create function auth.uid() returns uuid language sql as $$select '${U}'::uuid$$;
create type public.app_role as enum('super_admin','company_admin');
create table public.orders(id uuid, order_code text);
create table public.documenti_fiscali(id uuid, company_id uuid, numero text, data_emissione date, cliente_snapshot jsonb, totale_da_pagare numeric, importo_pagato numeric, ordine_id uuid, deleted_at timestamptz, tipo text, stato text);
create table public.invoices(id uuid, company_id uuid, invoice_number text, issue_date date, client_company_name text, total numeric, paid_amount numeric, order_id uuid, deleted_at timestamptz, document_type text, status text);
create table public.ritenute_bonifici(id uuid, revisione int, company_id uuid, movimento_id uuid, stato text);
create function public.documento_stornato_totale(uuid) returns numeric language sql as $$select 0::numeric$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
create function public.utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
create function public.user_can_write_accountant_company(uuid) returns boolean language sql as $$select true$$;
create function public.user_can_read_accountant_company(uuid) returns boolean language sql as $$select true$$;
create function public.has_role(uuid, public.app_role) returns boolean language sql as $$select false$$;
create function public.has_permission(uuid, text) returns boolean language sql as $$select true$$;
create function public.get_my_company_id() returns uuid language sql as $$select '${C}'::uuid$$;
create function public.e_amministratore_di(uuid) returns boolean language sql as $$select true$$;
create function public.e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
create function public.puo_vedere_documenti_fornitore() returns boolean language sql as $$select true$$;
create function public.puo_registrare_costi(uuid) returns boolean language sql as $$select true$$;
create function public.authorization_ledger_context() returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.authorization_ledger_overlay(jsonb, uuid, text) returns boolean language sql as $$select true$$;
create function public.authorization_ledger_write_check(uuid, text) returns void language sql as $$select$$;
create function public.authorization_ledger_document_credit(uuid, uuid) returns numeric language sql as $$select 0::numeric$$;
create function private.commercial_rpc_restricted(uuid, uuid[]) returns boolean language sql as $$select false$$;
create function private.commercial_rpc_entita_visibili(uuid, uuid[], text) returns void language sql as $$select$$;
create function private.anticipi_compensazioni_al(uuid, date) returns table(costo_id uuid, importo numeric) language sql as $$select null::uuid, 0::numeric where false$$;
create function private.fornitore_residuo_rata(anyelement) returns numeric language sql as $$select 0::numeric$$;
`;

// Dipendono dalle tabelle: si creano dopo.
const stubDopo = `
create function public.contabilizza_fattura_ricevuta(p uuid) returns jsonb language plpgsql as $$
declare k uuid := gen_random_uuid(); begin
  insert into public.company_costs(id, company_id, amount) select k, company_id, imponibile_totale from public.fatture_ricevute where id = p;
  update public.fatture_ricevute set company_cost_id = k, stato = 'contabilizzata' where id = p;
  return jsonb_build_object('company_cost_id', k, 'esito', 'costo_creato');
end $$;
create function public.registra_pagamento_costo_con_conto(p_cost uuid, p_key uuid, p_importo numeric, p_data date, p_metodo text, p_rif text, p_banca uuid, p_liq uuid) returns jsonb language plpgsql as $$
declare k uuid := gen_random_uuid(); begin
  insert into public.prima_nota_entries(id, company_id, cost_id, direction, amount, entry_date, created_at)
    select k, company_id, id, 'uscita', p_importo, p_data, now() from public.company_costs where id = p_cost;
  return jsonb_build_object('prima_nota_id', k);
end $$;
create function public.prima_nota_elimina_registrazione(p_id uuid, p_versione timestamptz) returns void language sql as $$delete from public.prima_nota_entries where id = p_id$$;
-- Le funzioni pubbliche da cui la migrazione ricava i nomi delle copie private.
create function public.prima_nota_documenti_aperti(uuid, text) returns void language plpgsql as $$begin perform private.commercial_raw_rpc_1405182($1, $2), private.commercial_rls_rpc_1405182($1, $2); end$$;
create function public.prima_nota_annulla_gruppo(uuid, text) returns void language plpgsql as $$begin perform private.commercial_raw_rpc_1405593($1, $2); end$$;
create function public.commercial_guard_rpc_1089209(uuid, jsonb) returns jsonb language sql as $$select private.commercial_raw_rpc_1089209($1, $2)$$;
create function public.nota_credito_collega(uuid, jsonb) returns jsonb language sql as $$select private.commercial_raw_rpc_1089209($1, $2)$$;
`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(stub);
  for (const [nome, colonne] of Object.entries(tabelle)) await db.exec(`create table public.${nome}(${colonne.join(",")})`);
  await db.exec("set check_function_bodies = off");
  for (const f of funzioni) await db.exec(f);
  await db.exec(stubDopo);
  // due volte: la migrazione deve essere ripetibile
  await db.exec(migrazione);
  await db.exec(migrazione);
}, 60_000);
afterAll(async () => { await db?.close(); });

const q = async <T = Record<string, unknown>>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

beforeEach(async () => {
  await db.exec(`truncate public.fatture_ricevute, public.note_credito_storni, public.rate_fornitori, public.company_costs, public.prima_nota_gruppi, public.prima_nota_entries, public.bank_reconciliations, public.scadenze;
    insert into public.company_costs(id, company_id, amount) values ('${CA}','${C}',1000), ('${CB}','${C}',500);`);
  const fattura = (fid: string, numero: string, tipo: string, imp: number, iva: number, costo: string | null) => db.query(
    `insert into public.fatture_ricevute(id, company_id, cedente_ragione_sociale, cedente_piva, numero_fattura, data_fattura, tipo_documento, imponibile_totale, iva_totale, totale_documento, company_cost_id, stato)
     values ($1,'${C}','Fornitore','99999999999',$2,'2026-12-01',$3,$4::numeric,$5::numeric,$4::numeric+$5::numeric,$6,'ricevuta')`, [fid, numero, tipo, imp, iva, costo]);
  await fattura(A, "A", "TD01", 1000, 220, CA);
  await fattura(B, "B", "TD01", 500, 110, CB);
  await fattura(N, "N", "TD04", 300, 66, null);
});

const paga = async (fattura: string, importo: number, nota?: number) => (await q<{ e: { gruppo_id: string } }>(
  `select private.prima_nota_divisa_scrivi('${C}', $1::jsonb, $2::jsonb) as e`, [
    JSON.stringify({ direction: "uscita", data: "2026-12-30", importo }),
    JSON.stringify([{ tipo: "fattura_ricevuta", id: fattura, importo }, ...(nota ? [{ tipo: "nota_credito", id: N, fattura_id: fattura, importo: nota }] : [])]),
  ]))[0].e.gruppo_id;
const collegaA = () => db.query(`select public.nota_credito_collega('${N}', $1::jsonb)`, [JSON.stringify([{ fattura_id: A, importo: 366 }])]);
const elenco = async () => (await q<{ residuo: string }>(
  `select residuo from private.commercial_raw_rpc_1405182('${C}','uscita') where tipo='nota_credito'`)).map((r) => Number(r.residuo));
const quote = async () => (await q<{ fattura_id: string; importo: string }>(
  "select fattura_id, importo from public.note_credito_storni order by fattura_id")).map((r) => [r.fattura_id === A ? "A" : "B", Number(r.importo)]);
const costi = async () => (await q<{ amount: string }>("select amount from public.company_costs order by id")).map((r) => Number(r.amount));

describe("nota di credito su fattura già pagata", () => {
  it("il credito compare in Prima nota, si usa a pezzi e non si conta due volte", async () => {
    await paga(A, 1220);
    await collegaA();
    expect(await elenco()).toEqual([366]);
    await expect(paga(B, 100, 400)).rejects.toThrow(/restano da usare 366,00/);

    await paga(B, 410, 200);
    expect(await quote()).toEqual([["A", 166], ["B", 200]]);
    expect(await elenco()).toEqual([166]);
    const [{ somma }] = await q<{ somma: string }>("select sum(importo) as somma from public.note_credito_storni");
    expect(Number(somma)).toBe(366); // mai più della nota
    // l'imponibile della nota (300) è tolto una volta sola fra i due costi
    const [a, b] = await costi();
    expect(a + b).toBeCloseTo(1200, 2);
  });

  it("annullando il pagamento il credito torna dov'era, senza scollegare la nota", async () => {
    await paga(A, 1220);
    await collegaA();
    const prima = { quote: await quote(), costi: await costi() };
    const gruppo = await paga(B, 244, 366);
    expect(await elenco()).toEqual([]);
    await db.query("select private.commercial_raw_rpc_1405593($1, 'prova')", [gruppo]);
    expect({ quote: await quote(), costi: await costi() }).toEqual(prima);
    expect(await elenco()).toEqual([366]);
  });

  it("su una fattura ancora da pagare il credito ha già ridotto il debito: non si offre", async () => {
    await collegaA();
    expect(await elenco()).toEqual([]);
  });

  it("la parte di nota mai assegnata resta usabile", async () => {
    await db.query(`select public.nota_credito_collega('${N}', $1::jsonb)`, [JSON.stringify([{ fattura_id: A, importo: 100 }])]);
    expect(await elenco()).toEqual([266]);
  });
});
