import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

// Il registro delle provvigioni lo scrive solo il sistema, dal trigger: gli utenti collegati lo leggono e basta.
const leggi = (f: string) => readFileSync(`supabase/migrations/${f}`, "utf8");
const nativa = leggi("20260523123000_order_commission_ledger.sql");
const chiusura = leggi("20300213130000_registro_provvigioni_solo_dal_sistema.sql");
const corpo = (nome: string) => nativa.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${nome}\\([\\s\\S]*?\\$\\$;`))![0];
const ARG = "uuid,text,numeric,text,text,jsonb,date";
const RIGA = "cc000000-0000-4000-a000-000000000003";

describe("registro provvigioni: scrive solo il sistema", () => {
  let db: PGlite;
  let copie: string[];
  const daUtente = async (sql: string) => {
    await db.exec("begin; set local role authenticated");
    try { return await db.query(sql); } finally { await db.exec("rollback"); }
  };

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role authenticated; create role anon; create role service_role;
      create schema private; create schema auth; grant usage on schema private, auth to authenticated;
      create function auth.uid() returns uuid language sql as 'select null::uuid';
      create table public.orders(id uuid primary key, company_id uuid);
      create table public.order_salespeople(id uuid primary key, order_id uuid, salesperson_id uuid, commission_type text,
        commission_value numeric, commission_amount numeric, deduction_amount numeric, is_paid boolean, paid_date date, payment_expected_date date);
      create table public.order_commission_ledger(id uuid default gen_random_uuid(), company_id uuid, order_id uuid, order_salesperson_id uuid,
        salesperson_id uuid, entry_type text, amount_delta numeric, balance_after numeric, source text, description text, metadata jsonb,
        effective_date date, created_by uuid);`);
    const api = corpo("add_order_commission_ledger_entry");
    await db.exec(api);
    const { rows } = await db.query<{ n: number }>(`select 'public.add_order_commission_ledger_entry(${ARG})'::regprocedure::oid::int n`);
    const n = rows[0].n;
    const copia = (schema: string, tipo: string) =>
      api.replace("public.add_order_commission_ledger_entry(", `${schema}.commercial_${tipo}_rpc_${n}(`);
    await db.exec(copia("private", "raw") + copia("private", "rls") + copia("public", "guard"));
    copie = [
      `public.add_order_commission_ledger_entry(${ARG})`, `private.commercial_raw_rpc_${n}(${ARG})`,
      `private.commercial_rls_rpc_${n}(${ARG})`, `public.commercial_guard_rpc_${n}(${ARG})`,
    ];
    await db.exec(corpo("log_order_salesperson_commission_changes")
      .split("public.add_order_commission_ledger_entry(").join(`private.commercial_raw_rpc_${n}(`));
    await db.exec(`
      create trigger registra after insert or update on public.order_salespeople
        for each row execute function public.log_order_salesperson_commission_changes();
      grant all on all tables in schema public to authenticated, service_role;
      grant execute on all functions in schema public, private to authenticated, service_role;
      insert into public.orders values ('cc000000-0000-4000-a000-000000000001', gen_random_uuid());
      insert into public.order_salespeople(id, order_id, salesperson_id, commission_type, commission_value, commission_amount, deduction_amount, is_paid)
        values ('${RIGA}', 'cc000000-0000-4000-a000-000000000001', gen_random_uuid(), 'fixed', 100, 100, 0, false);`);
  }, 60_000);
  afterAll(() => db?.close());

  it("prima della chiusura un utente collegato scriveva", async () => {
    await expect(daUtente(`select public.add_order_commission_ledger_entry('${RIGA}', 'manual_bonus', 200)`)).resolves.toBeTruthy();
  });

  it("dopo la chiusura nessuna copia si lascia chiamare, e rilanciarla non cambia niente", async () => {
    await db.exec(chiusura);
    await db.exec(chiusura);
    for (const f of copie) {
      const { rows } = await db.query(
        `select has_function_privilege('authenticated', '${f}', 'execute') u, has_function_privilege('anon', '${f}', 'execute') a,
                has_function_privilege('service_role', '${f}', 'execute') s`);
      expect(rows[0], f).toEqual({ u: false, a: false, s: true });
    }
    await expect(daUtente(`select public.add_order_commission_ledger_entry('${RIGA}', 'manual_bonus', 200)`)).rejects.toMatchObject({ code: "42501" });
    await expect(daUtente("insert into public.order_commission_ledger(entry_type) values ('manual_bonus')")).rejects.toMatchObject({ code: "42501" });
    await expect(daUtente("delete from public.order_commission_ledger")).rejects.toMatchObject({ code: "42501" });
  });

  it("chi segna pagata una provvigione continua a lasciare traccia, e il registro si legge", async () => {
    await db.exec("begin; set local role authenticated");
    await db.exec(`update public.order_salespeople set is_paid = true, commission_amount = 125 where id = '${RIGA}'`);
    const { rows } = await db.query("select entry_type, amount_delta::float importo from public.order_commission_ledger order by entry_type");
    await db.exec("rollback");
    expect(rows).toEqual([
      { entry_type: "base", importo: 100 },
      { entry_type: "base_adjustment", importo: 25 },
      { entry_type: "payment_marked", importo: 0 },
    ]);
  });

  it("si ferma se il trigger non gira coi diritti del proprietario", async () => {
    await db.exec("begin; alter function public.log_order_salesperson_commission_changes() security invoker");
    await expect(db.exec(chiusura)).rejects.toThrow("il trigger non gira");
    await db.exec("rollback");
  });
});
