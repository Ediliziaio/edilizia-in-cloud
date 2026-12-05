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
  // Full adjacent installment block: wrapped date calculator and original
  // server-only reversal, exactly the catalog combination on an empty preview.
  const installment = JSON.parse(readFileSync('src/test/fixtures/installmentServerNative.json', 'utf8'));
  const installmentBlock = migration.match(/DO \$installment_internal_callbacks\$[\s\S]*?END \$installment_internal_callbacks\$;/)?.[0];
  assert.ok(installmentBlock);
  await db.exec(`SET check_function_bodies=off;
    CREATE TABLE public.order_installments(trigger_evento text,trigger_status_id uuid,trigger_numero integer,is_paid boolean,expected_date date,order_id uuid,documento_fiscale_id uuid);
    ALTER TABLE public.order_installments ENABLE ROW LEVEL SECURITY;`);
  const dateApi = installment.find(f => f.name === 'data_attesa_rata');
  await db.exec(dateApi.definition);
  const dateOid = (await db.query(`select 'public.${dateApi.signature}'::regprocedure::oid id`)).rows[0].id;
  for (const f of installment) await db.exec(f.definition.replaceAll('commercial_raw_rpc_78361', `commercial_raw_rpc_${dateOid}`).replaceAll('commercial_guard_rpc_78361', `commercial_guard_rpc_${dateOid}`).replaceAll('commercial_rls_rpc_78361', `commercial_rls_rpc_${dateOid}`));
  for (const f of installment) {
    const sig = f.signature.replace('commercial_raw_rpc_78361', `commercial_raw_rpc_${dateOid}`);
    await db.exec(`REVOKE ALL ON FUNCTION ${sig} FROM PUBLIC,authenticated,anon,service_role`);
    if (['data_attesa_rata', 'storna_incasso_atomico'].includes(f.name)) await db.exec(`GRANT EXECUTE ON FUNCTION ${sig} TO service_role`);
    if (f.name === 'data_attesa_rata') await db.exec(`GRANT EXECUTE ON FUNCTION ${sig} TO authenticated`);
  }
  await db.exec(`CREATE TRIGGER trg_rata_data_da_evento BEFORE INSERT OR UPDATE OF trigger_evento,trigger_status_id,trigger_numero,is_paid,expected_date,order_id ON public.order_installments FOR EACH ROW EXECUTE FUNCTION public.rata_data_da_evento();
    CREATE TRIGGER trg_allinea_fattura_da_rata AFTER UPDATE OF is_paid,documento_fiscale_id ON public.order_installments FOR EACH ROW EXECUTE FUNCTION public.allinea_fattura_da_rata();`);
  const reversal = 'public.storna_incasso_atomico(uuid,uuid)';
  const installmentCatalog = `select jsonb_agg(to_jsonb(p) order by p.oid) value from pg_proc p where p.oid in('${reversal}'::regprocedure,'public.allinea_fattura_da_rata()'::regprocedure,'public.data_attesa_rata${dateApi.signature.slice(dateApi.signature.indexOf('('))}'::regprocedure,'private.commercial_raw_rpc_${dateOid}${dateApi.signature.slice(dateApi.signature.indexOf('('))}'::regprocedure,'private.office_write_allowed(text,text,jsonb,boolean)'::regprocedure)`;
  const beforeInstallment = (await db.query(installmentCatalog)).rows[0].value;
  for (const change of [
    `GRANT EXECUTE ON FUNCTION ${reversal} TO authenticated`,
    `GRANT EXECUTE ON FUNCTION ${reversal} TO anon`,
    `GRANT EXECUTE ON FUNCTION ${reversal} TO PUBLIC`,
    `GRANT EXECUTE ON FUNCTION ${reversal} TO unsafe_owner`,
    `REVOKE EXECUTE ON FUNCTION ${reversal} FROM service_role`,
    `ALTER FUNCTION ${reversal} SECURITY INVOKER`,
    `ALTER FUNCTION ${reversal} SET search_path=public`,
    `ALTER FUNCTION ${reversal} OWNER TO unsafe_owner`,
    `CREATE FUNCTION private.commercial_raw_rpc_${(await db.query(`select '${reversal}'::regprocedure::oid id`)).rows[0].id}() RETURNS void LANGUAGE sql AS $$SELECT$$`,
    `GRANT EXECUTE ON FUNCTION public.allinea_fattura_da_rata() TO authenticated`,
    `ALTER TABLE public.order_installments DISABLE TRIGGER trg_allinea_fattura_da_rata`,
    `ALTER TABLE public.order_installments DISABLE ROW LEVEL SECURITY`,
  ]) await transaction(async () => {
    await db.exec(change);
    await assert.rejects(() => db.exec(installmentBlock), e => e.message.includes('EIC_INSTALLMENT_')); passed++;
  });
  for (const role of ['authenticated', 'anon']) await transaction(async () => {
    await db.exec(`SET LOCAL ROLE ${role}`);
    await assert.rejects(() => db.query('select public.storna_incasso_atomico(gen_random_uuid(),gen_random_uuid())'), e => e.code === '42501'); passed++;
  });
  await db.exec(installmentBlock);
  assert.deepEqual((await db.query(installmentCatalog)).rows[0].value, beforeInstallment); passed++;
  const adjustedDate = (await db.query("select prosrc from pg_proc where oid='public.rata_data_da_evento()'::regprocedure")).rows[0].prosrc;
  assert.ok(adjustedDate.includes(`private.commercial_raw_rpc_${dateOid}(`));
  assert.ok(adjustedDate.includes('private.office_write_allowed')); passed++;
  console.log(JSON.stringify({ result: 'PASS', tests: passed, mode: embedded ? 'PGlite' : 'PostgreSQL17', productionWrites: false }));
} finally {
  if (pg) await pg.close(); else { await db.close(); cluster.stop(); }
}
