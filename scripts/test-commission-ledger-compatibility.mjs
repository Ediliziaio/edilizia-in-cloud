import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { startQaCluster } from './test-ciclo-passivo-pg-driver.mjs';

// Exact historical native bodies; all domain rows below are invented locally.
// The wrapped dispatcher variant is also exercised by the full-history replay.
const embedded = process.env.EIC_QA_PGLITE === '1';
const pg = embedded ? new (await import('@electric-sql/pglite')).PGlite() : null;
const cluster = embedded ? { connect: () => pg } : startQaCluster();
const db = cluster.connect();
const native = readFileSync('supabase/migrations/20260523123000_order_commission_ledger.sql', 'utf8');
const migration = readFileSync('supabase/migrations/20290807110000_commercial_financial_invoker_compatibility.sql', 'utf8');
const block = migration.match(/DO \$commission_ledger_internal\$[\s\S]*?END \$commission_ledger_internal\$;/)?.[0];
const signature = 'public.add_order_commission_ledger_entry(uuid,text,numeric,text,text,jsonb,date)';
const caller = 'public.log_order_salesperson_commission_changes()';
let passed = 0;
async function transaction(run) {
  await db.exec('BEGIN');
  try { await run(); } finally { await db.exec('ROLLBACK'); }
}
const catalog = `select jsonb_build_object('functions',(select jsonb_agg(to_jsonb(p) order by p.oid) from pg_proc p where p.oid in('${signature}'::regprocedure,'${caller}'::regprocedure)),'trigger',(select to_jsonb(t) from pg_trigger t where tgname='trg_log_order_salesperson_commission_changes'),'rls',(select relrowsecurity from pg_class where oid='public.order_salespeople'::regclass)) value`;
try {
  assert.ok(block);
  await db.exec(`CREATE ROLE authenticated;CREATE ROLE anon;CREATE ROLE service_role;CREATE ROLE unsafe_owner;
    DO $$BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='postgres')THEN CREATE ROLE postgres SUPERUSER;END IF;END$$;
    CREATE SCHEMA private;CREATE SCHEMA auth;
    CREATE FUNCTION auth.uid()RETURNS uuid LANGUAGE sql AS $$SELECT NULL::uuid$$;
    CREATE TABLE public.orders(id uuid primary key,company_id uuid);
    CREATE TABLE public.order_salespeople(id uuid primary key,order_id uuid,salesperson_id uuid,commission_type text,commission_value numeric,commission_amount numeric,deduction_amount numeric,is_paid boolean,paid_date date,payment_expected_date date);
    ALTER TABLE public.order_salespeople ENABLE ROW LEVEL SECURITY;
    CREATE TABLE public.order_commission_ledger(id uuid default gen_random_uuid(),company_id uuid,order_id uuid,order_salesperson_id uuid,salesperson_id uuid,entry_type text,amount_delta numeric,balance_after numeric,source text,description text,metadata jsonb,effective_date date,created_by uuid);`);
  for (const name of ['add_order_commission_ledger_entry', 'log_order_salesperson_commission_changes']) {
    const definition = native.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\([\\s\\S]*?\\$\\$;`))?.[0];
    assert.ok(definition); await db.exec(definition);
  }
  await db.exec(`REVOKE ALL ON FUNCTION ${signature},${caller} FROM PUBLIC,authenticated,anon,service_role;
    GRANT EXECUTE ON FUNCTION ${signature} TO service_role;
    CREATE TRIGGER trg_log_order_salesperson_commission_changes AFTER INSERT OR UPDATE OF commission_type,commission_value,commission_amount,deduction_amount,is_paid,paid_date,payment_expected_date ON public.order_salespeople FOR EACH ROW EXECUTE FUNCTION ${caller};`);
  const before = (await db.query(catalog)).rows[0].value;
  await db.exec(block);
  assert.deepEqual((await db.query(catalog)).rows[0].value, before); passed++;
  await db.exec(block);
  assert.deepEqual((await db.query(catalog)).rows[0].value, before); passed++;
  const mutations = [
    `GRANT EXECUTE ON FUNCTION ${signature} TO authenticated`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO anon`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO PUBLIC`,
    `GRANT EXECUTE ON FUNCTION ${signature} TO unsafe_owner`,
    `REVOKE EXECUTE ON FUNCTION ${signature} FROM service_role`,
    `ALTER FUNCTION ${signature} SECURITY INVOKER`,
    `ALTER FUNCTION ${signature} SET search_path=public,private`,
    `ALTER FUNCTION ${signature} OWNER TO unsafe_owner`,
    `CREATE OR REPLACE FUNCTION ${signature.replace('(uuid,text,numeric,text,text,jsonb,date)', '(p_order_salesperson_id uuid,p_entry_type text,p_amount_delta numeric DEFAULT 0,p_description text DEFAULT NULL,p_source text DEFAULT \'system\',p_metadata jsonb DEFAULT \'{}\'::jsonb,p_effective_date date DEFAULT CURRENT_DATE)')} RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$BEGIN RETURN NULL;END$$`,
    `GRANT EXECUTE ON FUNCTION ${caller} TO authenticated`,
    `ALTER FUNCTION ${caller} SECURITY INVOKER`,
    `ALTER TABLE public.order_salespeople DISABLE TRIGGER trg_log_order_salesperson_commission_changes`,
    `ALTER TABLE public.order_salespeople DISABLE ROW LEVEL SECURITY`,
    `CREATE FUNCTION private.commercial_raw_rpc_${(await db.query(`select '${signature}'::regprocedure::oid id`)).rows[0].id}() RETURNS void LANGUAGE sql AS $$SELECT$$`,
  ];
  for (const change of mutations) await transaction(async () => {
    await db.exec(change);
    await assert.rejects(() => db.exec(block), e => e.message.includes('EIC_COMMISSION_LEDGER_')); passed++;
  });
  for (const role of ['authenticated', 'anon']) await transaction(async () => {
    await db.exec(`SET LOCAL ROLE ${role}`);
    await assert.rejects(() => db.query(`select ${signature.split('(')[0]}(gen_random_uuid(),'base')`), e => e.code === '42501'); passed++;
  });
  await db.exec(`INSERT INTO public.orders VALUES('cc000000-0000-4000-a000-000000000001','cc000000-0000-4000-a000-000000000002');
    INSERT INTO public.order_salespeople(id,order_id,salesperson_id,commission_type,commission_value,commission_amount,deduction_amount,is_paid)
    VALUES('cc000000-0000-4000-a000-000000000003','cc000000-0000-4000-a000-000000000001','cc000000-0000-4000-a000-000000000004','fixed',100,100,0,false);
    UPDATE public.order_salespeople SET commission_amount=125 WHERE id='cc000000-0000-4000-a000-000000000003';`);
  const rows = (await db.query('select entry_type,amount_delta::text,balance_after::text from public.order_commission_ledger order by balance_after')).rows;
  assert.deepEqual(rows,[{entry_type:'base',amount_delta:'100.00',balance_after:'100.00'},{entry_type:'base_adjustment',amount_delta:'25.00',balance_after:'125.00'}]); passed++;
  assert.deepEqual((await db.query(catalog)).rows[0].value, before); passed++;
  console.log(JSON.stringify({ result: 'PASS', tests: passed, mode: embedded ? 'PGlite' : 'PostgreSQL17', productionWrites: false }));
} finally {
  if (pg) await pg.close(); else { await db.close(); cluster.stop(); }
}
