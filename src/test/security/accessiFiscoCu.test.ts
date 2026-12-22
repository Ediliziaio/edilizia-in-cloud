/** Chi legge e scrive F24, report fiscali e paghe della CU, su PostgreSQL vero (PGlite). */
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [az, altra, admin, finanza, impiegato, commercialista] = [1, 2, 3, 4, 5, 6].map(id);
const migrazione = () => readFile("supabase/migrations/20291230110000_accessi_f24_report_fiscali_cu.sql", "utf8");

describe("accessi a F24, report fiscali e CU", () => {
  const db = new PGlite();
  const come = async <T>(utente: string, sql: string) => {
    await db.exec(`select set_config('test.user','${utente}',false); set role authenticated;`);
    try { return (await db.query<T>(sql)).rows; } finally { await db.exec("reset role"); }
  };
  beforeAll(async () => {
    const cu = (nome: string, definer: string) => `create function private.${nome}(p_company_id uuid, p_anno integer) returns text language plpgsql ${definer} as $x$
BEGIN
  IF public.user_can_access_company(p_company_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'Accesso negato' USING ERRCODE = '42501';
  END IF;
  RETURN 'paghe';
END $x$;`;
    await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth; create schema private;
      create type app_role as enum('super_admin','company_admin');
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.user',true),'')::uuid$$;
      create function auth.role() returns text language sql stable as $$select coalesce(nullif(current_setting('test.role',true),''),'authenticated')$$;
      create function e_amministratore_di(uuid) returns boolean language sql stable as $$select $1='${az}' and auth.uid()='${admin}'$$;
      create function has_role(uuid,app_role) returns boolean language sql stable as $$select false$$;
      create function user_can_write_accountant_company(uuid) returns boolean language sql stable as $$select $1='${az}' and auth.uid()='${commercialista}'$$;
      create function puo_vedere_finanza(uuid) returns boolean language sql stable as $$select $1='${az}' and auth.uid() in ('${admin}','${finanza}')$$;
      create function user_can_access_company(uuid) returns boolean language sql stable as $$select $1='${az}'$$;
      create table f24_entries(id uuid primary key default gen_random_uuid(), company_id uuid, importo numeric);
      create table fiscal_reports(id uuid primary key default gen_random_uuid(), company_id uuid, report_type text, status text);
      create table private.commercial_rpc_versions(signature text primary key, original_definition text);
      alter table f24_entries enable row level security; alter table fiscal_reports enable row level security;
      create policy tutti on f24_entries using (company_id='${az}'); create policy tutti on fiscal_reports using (company_id='${az}');
      grant all on f24_entries, fiscal_reports to authenticated, anon; grant usage on schema auth, private to authenticated;
      insert into f24_entries(company_id,importo) values('${az}',10),('${altra}',20);
      insert into fiscal_reports(company_id,report_type,status) values('${az}','lipe','draft'),('${az}','cu','draft'),('${altra}','lipe','draft');
      ${cu("commercial_raw_rpc_4242", "security definer")} ${cu("commercial_rls_rpc_4242", "")}
      insert into private.commercial_rpc_versions select 'cu_componi(uuid,integer)', pg_get_functiondef('private.commercial_raw_rpc_4242(uuid,integer)'::regprocedure);
      create function public.cu_componi(p_company_id uuid, p_anno integer) returns text language sql as $$select private.commercial_raw_rpc_4242(p_company_id,p_anno)$$;`);
    expect(await come(impiegato, "select 1 from f24_entries")).toHaveLength(1); // il difetto di partenza
    await db.exec(await migrazione());
    await db.exec(await migrazione()); // si può rilanciare
  }, 60000);
  afterAll(() => db.close());

  it.each([[admin, 1, 2], [finanza, 1, 1], [commercialista, 1, 2], [impiegato, 0, 0]])(
    "utente %s: %i F24, %i report", async (u, f24, report) => {
      expect(await come(u, "select 1 from f24_entries")).toHaveLength(f24);
      expect(await come(u, "select 1 from fiscal_reports")).toHaveLength(report);
    });
  it("scrive solo chi amministra", async () => {
    const modifica = "update fiscal_reports set status='x' where report_type='lipe' returning id";
    expect(await come(finanza, modifica)).toHaveLength(0);
    expect(await come(impiegato, modifica)).toHaveLength(0);
    expect(await come(admin, modifica)).toHaveLength(1);
    const nuovo = `insert into fiscal_reports(company_id,report_type) values('${az}','lipe') returning id`;
    await expect(come(finanza, nuovo)).rejects.toThrow(/row-level security/);
    expect(await come(admin, nuovo)).toHaveLength(1);
    expect(await come(finanza, "delete from fiscal_reports returning id")).toHaveLength(0);
    await expect(come(admin, "truncate fiscal_reports")).rejects.toThrow(/permission denied/);
  });
  it("la CU con le paghe esce solo a chi amministra", async () => {
    const cu = `select private.commercial_raw_rpc_4242('${az}',2026) v`;
    await expect(come(impiegato, cu)).rejects.toThrow(/Accesso negato/);
    await expect(come(finanza, cu)).rejects.toThrow(/Accesso negato/);
    expect(await come(admin, cu)).toEqual([{ v: "paghe" }]);
    const [v] = (await db.query<{ ok: boolean }>("select strpos(original_definition,'fisco_puo_scrivere')>0 ok from private.commercial_rpc_versions")).rows;
    expect(v.ok).toBe(true);
  });
});
