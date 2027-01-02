import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";

// Prima di essere applicata una migrazione sta in migrations-pending, poi passa in migrations.
const leggi = (f: string) => readFileSync(["supabase/migrations", "supabase/migrations-pending"].map((c) => `${c}/${f}`).find(existsSync)!, "utf8");
const blocco = leggi("20300218090000_provvigione_pagata_non_si_cancella.sql");
const margine = leggi("20300218090100_compensi_aggiunti_nel_margine.sql");
const id = (n: number) => `cc000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const SOMMA = "sum(greatest(greatest(osp.commission_amount, 0::numeric) - greatest(osp.deduction_amount, 0::numeric), 0::numeric))";
const CONTO = `select o.id, (select ${SOMMA} from public.order_salespeople osp where osp.order_id = o.id) as costo_provvigioni from public.orders o`;
const [AZIENDA, COMMESSA, VENDITORE, BENEFICIARIO, TECNICO, RIGA] = [1, 2, 3, 4, 5, 6].map(id);

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role authenticated; create role anon; create schema private;
    create table public.companies(id uuid primary key);
    create table public.orders(id uuid primary key, company_id uuid references public.companies(id) on delete cascade, deleted_at timestamptz);
    create table public.salespeople(id uuid primary key, company_id uuid references public.companies(id) on delete cascade);
    create table public.order_salespeople(id uuid primary key, order_id uuid references public.orders(id) on delete cascade,
      salesperson_id uuid references public.salespeople(id) on delete cascade, commission_type text, commission_value numeric,
      commission_amount numeric, deduction_amount numeric default 0, is_paid boolean);
    create table public.compensation_beneficiaries(id uuid primary key, source_type text, source_id uuid);
    create table public.order_variable_compensations(id uuid primary key default gen_random_uuid(), order_id uuid references public.orders(id) on delete cascade,
      beneficiary_id uuid, legacy_order_salesperson_id uuid, compensation_type text, compensation_value numeric,
      gross_amount numeric default 0, bonus_amount numeric default 0, deduction_amount numeric default 0, status text);
    create table public.valutazioni(ordine uuid, causa text, costo numeric);
    create view private.office_order_economics_base as ${CONTO};
    do $d$ begin perform set_config('search_path', '', true);
      execute 'create function private.office_order_economics_projection() returns table(id uuid, costo_provvigioni numeric) language sql security definer set search_path to '''' as $q$'
        || pg_get_viewdef('private.office_order_economics_base'::regclass, true) || '$q$'; end $d$;
    create function public.ordine_margine_valuta(p uuid, causa text) returns void language sql security definer set search_path to '' as $$
      insert into public.valutazioni select o.id, causa, (select ${SOMMA} FROM public.order_salespeople osp
        WHERE osp.order_id = o.id) from public.orders o where o.id = p $$;
    create function public.tg_ordine_margine() returns trigger language plpgsql security definer set search_path to '' as $$
      begin perform public.ordine_margine_valuta((case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end ->> 'order_id')::uuid, case tg_table_name
        WHEN 'order_salespeople'    THEN 'una provvigione'
        else tg_table_name end); return null; end $$;`);
  for (let giro = 0; giro < 2; giro++) await db.exec(`begin; ${blocco} ${margine} commit;`);
}, 60_000);
afterAll(() => db?.close());
beforeEach(async () => {
  await db.exec(`truncate public.companies, public.orders, public.salespeople, public.order_salespeople, public.compensation_beneficiaries,
      public.order_variable_compensations, public.valutazioni cascade;
    insert into public.companies values ('${AZIENDA}'); insert into public.orders values ('${COMMESSA}', '${AZIENDA}');
    insert into public.salespeople values ('${VENDITORE}', '${AZIENDA}');
    insert into public.compensation_beneficiaries values ('${BENEFICIARIO}', 'salesperson', '${VENDITORE}'), ('${TECNICO}', 'manual', null);`);
});
const provvigione = (pagata: boolean) => db.exec(`insert into public.order_salespeople values ('${RIGA}', '${COMMESSA}', '${VENDITORE}', 'percentage_sold', 5, 500, 0, ${pagata})`);
const aggiunto = (chi: string, tipo: string, valore: number, lordo: number, stato: string, resto = "0, 0, null") =>
  db.exec(`insert into public.order_variable_compensations(order_id, beneficiary_id, compensation_type, compensation_value, gross_amount, status, bonus_amount, deduction_amount, legacy_order_salesperson_id)
    values ('${COMMESSA}', '${chi}', '${tipo}', ${valore}, ${lordo}, '${stato}', ${resto})`);
const costo = async () => {
  const vista = await db.query<{ c: string | null }>("select costo_provvigioni c from private.office_order_economics_base");
  const funzione = await db.query<{ c: string | null }>("select costo_provvigioni c from private.office_order_economics_projection()");
  expect(funzione.rows).toEqual(vista.rows);
  return vista.rows[0].c === null ? null : Number(vista.rows[0].c);
};

describe("una provvigione pagata non si cancella", () => {
  it("né da sola né eliminando il venditore; annullato il pagamento sì", async () => {
    await provvigione(true);
    for (const tabella of ["order_salespeople", "salespeople"])
      await expect(db.exec(`delete from public.${tabella}`)).rejects.toThrow(/prima annulla il pagamento/);
    await db.exec("update public.order_salespeople set is_paid = false; delete from public.order_salespeople");
    expect((await db.query("select 1 from public.order_salespeople")).rows).toHaveLength(0);
  });
  it("una da pagare si toglie come prima", async () => {
    await provvigione(false);
    await expect(db.exec("delete from public.order_salespeople")).resolves.toBeTruthy();
  });
  it("cestino e rimozione dell'azienda funzionano", async () => {
    await provvigione(true);
    await db.exec("begin; update public.orders set deleted_at = now(); delete from public.orders; rollback");
    await expect(db.exec("delete from public.companies")).resolves.toBeTruthy();
    expect((await db.query("select 1 from public.order_salespeople")).rows).toHaveLength(0);
  });
});

describe("i compensi aggiunti entrano nel costo, una volta sola", () => {
  it("senza compensi resta vuoto; con la sola provvigione della commessa niente cambia", async () => {
    expect(await costo()).toBeNull();
    await provvigione(false);
    expect(await costo()).toBe(500);
  });
  it("si somma quello di un'altra persona, con premio e decurtazione; l'annullato no", async () => {
    await provvigione(false);
    await aggiunto(TECNICO, "manual", 200, 200, "payable", "50, 30, null");
    await aggiunto(TECNICO, "manual", 999, 999, "cancelled");
    expect(await costo()).toBe(720);
  });
  it("il doppione non si conta; una percentuale diversa sì", async () => {
    await provvigione(false);
    await aggiunto(BENEFICIARIO, "percentage_sold", 5, 480, "payable");
    expect(await costo()).toBe(500);
    await aggiunto(BENEFICIARIO, "percentage_sold", 2, 200, "payable");
    expect(await costo()).toBe(700);
  });
  it("se è pagato solo il doppione vale la cifra pagata; se sono pagati tutti e due vale quella della commessa", async () => {
    await provvigione(false);
    await aggiunto(BENEFICIARIO, "percentage_sold", 5, 480, "paid");
    expect(await costo()).toBe(480);
    await db.exec("update public.order_salespeople set is_paid = true");
    expect(await costo()).toBe(500);
  });
  it("il collegamento esplicito vale anche con importo fisso", async () => {
    await provvigione(false);
    await aggiunto(TECNICO, "fixed", 300, 300, "payable", `0, 0, '${RIGA}'`);
    expect(await costo()).toBe(500);
  });
  it("aggiungerne uno fa ricalcolare subito il margine della commessa", async () => {
    await aggiunto(TECNICO, "manual", 200, 200, "payable");
    expect((await db.query("select causa, costo::int costo from public.valutazioni")).rows).toEqual([{ causa: "una provvigione", costo: 200 }]);
  });
  it("la funzione contiene il testo della vista alla lettera, a capo compresi", async () => {
    await db.exec("begin; set local search_path to ''");
    const r = await db.query<{ v: string; f: string }>("select pg_get_viewdef('private.office_order_economics_base'::regclass, true) v, prosrc f from pg_proc where proname = 'office_order_economics_projection'");
    await db.exec("rollback");
    expect(r.rows[0].v).toMatch(/private\.compensi_commessa osp\s*\n\s*WHERE/);
    expect(r.rows[0].f).toContain(r.rows[0].v);
  });
  it("gli utenti collegati non leggono la vista", async () => {
    const { rows } = await db.query<{ ok: boolean }>("select has_table_privilege('authenticated', 'private.compensi_commessa', 'select') ok");
    expect(rows[0].ok).toBe(false);
  });
});
