import {afterAll,beforeAll,expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

// Small catalog/guard proof; full-history activation and financial isolation are
// separately exercised by scripts/test-commercial-financial-activation.py.
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();
 await db.exec(`CREATE ROLE authenticated;CREATE ROLE anon;CREATE ROLE service_role;
 CREATE SCHEMA private;
 CREATE TABLE public.orders(id integer,total_amount numeric);
 CREATE TABLE private.office_projection_fields(table_name text,column_name text);
 INSERT INTO private.office_projection_fields VALUES('orders','total_amount');
 CREATE TABLE private.commessa_importi_lettori_verificati(funzione text PRIMARY KEY,motivo text NOT NULL,verificato_il date DEFAULT current_date);
 CREATE FUNCTION private.fixture_verified_writer() RETURNS integer LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN INSERT INTO public.orders(id,total_amount) VALUES(1,0); RETURN 1;END$$;
 REVOKE ALL ON FUNCTION private.fixture_verified_writer() FROM PUBLIC,anon;
 GRANT EXECUTE ON FUNCTION private.fixture_verified_writer() TO authenticated;
 CREATE TABLE public.fixture_policy(id integer);`);
 const migration=readFileSync('supabase/migrations/20290807110000_commercial_financial_invoker_compatibility.sql','utf8');
 const registry=migration.match(/ALTER TABLE private\.commessa_importi_lettori_verificati ADD COLUMN body_md5[\s\S]*?;/)?.[0];
 const view=migration.match(/CREATE OR REPLACE VIEW private\.commessa_importi_lettori_scoperti AS[\s\S]*?REVOKE ALL ON private\.commessa_importi_lettori_scoperti FROM PUBLIC,anon,authenticated;/)?.[0];
 const guard=readFileSync('supabase/migrations/20290801170000_commessa_importi_per_colonna.sql','utf8').match(/create or replace function private\.commessa_importi_guardia\(\)[\s\S]*?\$g\$;/i)?.[0];
 if(!registry||!view||!guard)throw Error('Missing actual financial registry, view or activation guard');
 await db.exec(registry+view+guard+`CREATE TRIGGER fixture_financial_guard BEFORE INSERT ON public.fixture_policy FOR EACH ROW EXECUTE FUNCTION private.commessa_importi_guardia();`);
},30_000);
afterAll(async()=>db?.close());
async function transaction(run:()=>Promise<void>){await db.exec('BEGIN');try{await run();}finally{await db.exec('ROLLBACK');}}
async function count(){return (await db.query<{n:number}>('SELECT count(*)::int n FROM private.commessa_importi_lettori_scoperti')).rows[0].n;}
const approve=`INSERT INTO private.commessa_importi_lettori_verificati(funzione,motivo,body_md5) SELECT 'private.fixture_verified_writer','Reviewed write-only fixture',md5(prosrc) FROM pg_proc WHERE oid='private.fixture_verified_writer()'::regprocedure;`;
it('keeps the actual activation guard closed for an unreviewed candidate',async()=>{
 expect(await count()).toBe(1);
 await transaction(async()=>{await expect(db.exec('INSERT INTO public.fixture_policy VALUES(1)')).rejects.toMatchObject({code:'42501'});});
});
it('permits activation only for the exact reviewed body',async()=>{
 await transaction(async()=>{await db.exec(approve);expect(await count()).toBe(0);await db.exec('INSERT INTO public.fixture_policy VALUES(1)');});
});
it('invalidates an exception when the function changes to a protected read',async()=>{
 await transaction(async()=>{
  await db.exec(approve);
  await db.exec(`CREATE OR REPLACE FUNCTION private.fixture_verified_writer() RETURNS integer LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN RETURN(SELECT total_amount::integer FROM public.orders LIMIT 1);END$$;`);
  expect(await count()).toBe(1);
  await expect(db.exec('INSERT INTO public.fixture_policy VALUES(1)')).rejects.toMatchObject({code:'42501'});
 });
});
it('requires a new review even if a changed body no longer matches the heuristic',async()=>{
 await transaction(async()=>{
  await db.exec(approve);
  await db.exec(`CREATE OR REPLACE FUNCTION private.fixture_verified_writer() RETURNS integer LANGUAGE plpgsql SECURITY INVOKER AS $$BEGIN RETURN 1;END$$;`);
  expect(await count()).toBe(1);
  await expect(db.exec('INSERT INTO public.fixture_policy VALUES(1)')).rejects.toMatchObject({code:'42501'});
 });
});
it('blocks execution-mode or client-grant changes to a reviewed implementation',async()=>{
 for(const change of [
  'ALTER FUNCTION private.fixture_verified_writer() SECURITY DEFINER',
  'GRANT EXECUTE ON FUNCTION private.fixture_verified_writer() TO anon',
 ])await transaction(async()=>{
  await db.exec(approve);await db.exec(change);
  expect(await count()).toBe(1);
  await expect(db.exec('INSERT INTO public.fixture_policy VALUES(1)')).rejects.toMatchObject({code:'42501'});
 });
});
it('does not expose the financial scan or reviewed-body registry to client roles',async()=>{
 await db.exec('REVOKE ALL ON private.commessa_importi_lettori_verificati FROM PUBLIC,anon,authenticated;GRANT USAGE ON SCHEMA private TO authenticated,anon;');
 for(const role of ['authenticated','anon'])await transaction(async()=>{
  await db.exec(`SET LOCAL ROLE ${role}`);
  await expect(db.query('SELECT * FROM private.commessa_importi_lettori_scoperti')).rejects.toMatchObject({code:'42501'});
 });
});
