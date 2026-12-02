import {commercialMigrationFiles} from '../helpers/commercialMigrationFiles';
import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, it, expect } from 'vitest';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { hrIntegratoDatabaseFixture, HR_INTEGRATED_MIGRATION } from '../fixtures/hrIntegratoDatabase';
const opts = { host: '127.0.0.1', port: 6545, user: 'postgres', password: 'isolated-fixture-only', options: '-c jit=off' };
const qi = (x: string) => '"' + x.replaceAll('"', '""') + '"';
const qualified = (n:string, t:string) => qi(n) + '.' + qi(t);
let report: any;
describe.runIf(process.env.COMMERCIAL_NATIVE_PG === '1')('HR and CRM canonical migration compatibility', () => {
    beforeAll(async () => {
        const pg = (await import(/* @vite-ignore */ pathToFileURL(resolve('work/commercial-access/postgres-tool/node_modules/pg/lib/index.js')).href)).default;
        const admin = new pg.Client({ ...opts, database: 'postgres' });
        await admin.connect();
        await admin.query(readFileSync('src/test/fixtures/commercial-hr-role-bootstrap.sql','utf8'));
        const databases:string[] = [], clients:any[] = [];
        async function create(label: string) { const name = 'hr_crm_' + label + '_' + Date.now(); await admin.query('CREATE DATABASE ' + qi(name)); databases.push(name); const c = new pg.Client({ ...opts, database: name }); await c.connect(); clients.push(c); return c; }
        let phase = 'setup';
        report = { synthetic: true, remote: false, scope: 'HR integrated fixture real migration + CRM full-stack schema contracts; no full historical replay', phases: {}, schema_adaptations: [] };
        try {
            const hr = await create('hr'), db = await create('merged');
            // Native roles are shared by all fixture databases. Keep the fixture body exact apart from idempotent role creation.
            await hr.query('BEGIN;' + hrIntegratoDatabaseFixture().replace(/create role (anon|authenticated|service_role);/g, '') + 'COMMIT;');
            await hr.query('BEGIN;' + readFileSync(HR_INTEGRATED_MIGRATION, 'utf8') + 'COMMIT;');
            const full = readFileSync('src/test/logic/commercialFullStack.test.ts', 'utf8');
            const base = [...full.slice(full.search(/const files\s*=/), full.indexOf('beforeAll(async')).matchAll(/'((?:src\/test\/fixtures|supabase\/migrations)\/[^']+\.sql)'/g)].map(x => x[1]);
            for (const f of base)
                await db.query(readFileSync(f, 'utf8'));
            phase = 'union_schema';
            // Union two synthetic base schemas by catalog, preserving existing CRM permission predicates.
            const tables = (await hr.query("SELECT n.nspname,c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN('public','private') AND c.relkind='r' ORDER BY n.nspname,c.relname")).rows;
            const created = new Set();
            for (const t of tables) {
                const q = qualified(t.nspname, t.relname), exists = (await db.query('SELECT to_regclass($1) r', [q])).rows[0].r;
                const cols = (await hr.query("SELECT a.attname,format_type(a.atttypid,a.atttypmod) typ,pg_get_expr(d.adbin,d.adrelid) def,a.attnotnull FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=$1::regclass AND a.attnum>0 AND NOT a.attisdropped ORDER BY a.attnum", [q])).rows;
                const col = (c: any) => qi(c.attname) + ' ' + c.typ + (c.def ? ' DEFAULT ' + c.def : '') + (c.attnotnull ? ' NOT NULL' : '');
                if (!exists) {
                    await db.query('CREATE TABLE ' + q + '(' + cols.map(col).join(',') + ')');
                    created.add(q);
                }
                else
                    for (const c of cols)
                        await db.query('ALTER TABLE ' + q + ' ADD COLUMN IF NOT EXISTS ' + col(c));
            }
            for (const pass of [0, 1])
                for (const t of tables) {
                    const q = qualified(t.nspname, t.relname);
                    for (const c of (await hr.query("SELECT conname,contype,pg_get_constraintdef(oid) def FROM pg_constraint WHERE conrelid=$1::regclass ORDER BY CASE contype WHEN 'p' THEN 0 WHEN 'u' THEN 1 ELSE 2 END", [q])).rows) {
                        if ((c.contype === 'f') !== (pass === 1))
                            continue;
                        const exists = (await db.query("SELECT 1 FROM pg_constraint WHERE conrelid=$1::regclass AND(conname=$2 OR(contype='p' AND $3='p'))", [q, c.conname, c.contype])).rows.length;
                        if (!exists)
                            await db.query('ALTER TABLE ' + q + ' ADD CONSTRAINT ' + qi(c.conname) + ' ' + c.def);
                    }
                }
            await db.query('SET check_function_bodies=false');
            const functions = (await hr.query("SELECT n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,pg_get_functiondef(p.oid) def,p.oid::regprocedure::text signature FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN('public','private','auth') AND p.prokind='f' ORDER BY p.oid")).rows;
            for (const f of functions) {
                const exists = (await db.query('SELECT to_regprocedure($1) r', [f.signature])).rows[0].r;
                if (f.proname === 'assert_company_access') {
                    await db.query('DROP FUNCTION public.assert_company_access(uuid)');
                    await db.query(f.def);
                }
                else if (!exists)
                    await db.query(f.def);
                else
                    report.schema_adaptations.push({ preserved_existing_function: f.signature });
            }
            await db.query('SET check_function_bodies=true');
            // Preserve HR grants, policies and triggers exactly; no blanket grant on HR/private tables.
            for (const t of tables) {
                const q = qualified(t.nspname, t.relname);
                if (t.relrowsecurity)
                    await db.query('ALTER TABLE ' + q + ' ENABLE ROW LEVEL SECURITY');
                for (const a of (await hr.query("SELECT CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END role,x.privilege_type FROM pg_class c CROSS JOIN LATERAL aclexplode(c.relacl) x WHERE c.oid=$1::regclass AND (x.grantee=0 OR pg_get_userbyid(x.grantee) IN('authenticated','anon','service_role'))", [q])).rows)
                    await db.query('GRANT ' + a.privilege_type + ' ON ' + q + ' TO ' + (a.role === 'PUBLIC' ? 'PUBLIC' : qi(a.role)));
                for (const p of (await hr.query("SELECT p.polname,p.polpermissive,p.polcmd,pg_get_expr(p.polqual,p.polrelid) qual,pg_get_expr(p.polwithcheck,p.polrelid) chk,ARRAY(SELECT CASE WHEN r=0 THEN 'PUBLIC' ELSE pg_get_userbyid(r)::text END FROM unnest(p.polroles) r) roles FROM pg_policy p WHERE p.polrelid=$1::regclass", [q])).rows) {
                    const commands:Record<string,string>={r:'SELECT',a:'INSERT',w:'UPDATE',d:'DELETE','*':'ALL'};const command=commands[p.polcmd];
                    await db.query('DROP POLICY IF EXISTS ' + qi(p.polname) + ' ON ' + q);
                    await db.query('CREATE POLICY ' + qi(p.polname) + ' ON ' + q + ' AS ' + (p.polpermissive ? 'PERMISSIVE' : 'RESTRICTIVE') + ' FOR ' + command + ' TO ' + p.roles.map((x:string) => x === 'PUBLIC' ? x : qi(x)).join(',') + (p.qual ? ' USING(' + p.qual + ')' : '') + (p.chk ? ' WITH CHECK(' + p.chk + ')' : ''));
                }
            }
            for (const t of (await hr.query('SELECT tgname,pg_get_triggerdef(oid) def FROM pg_trigger WHERE NOT tgisinternal ORDER BY oid')).rows) {
                await db.query(t.def);
            }
            for (const f of functions) {
                const sig = qualified(f.nspname, f.proname) + '(' + f.args + ')';
                const current = (await hr.query("SELECT CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END role,x.privilege_type FROM pg_proc p CROSS JOIN LATERAL aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) x WHERE p.oid=to_regprocedure($1) AND (x.grantee=0 OR pg_get_userbyid(x.grantee) IN('authenticated','anon','service_role'))", [f.signature])).rows;
                if (!report.schema_adaptations.some((x:{preserved_existing_function:string}) => x.preserved_existing_function === f.signature)) {
                    await db.query('REVOKE ALL ON FUNCTION ' + sig + ' FROM PUBLIC,authenticated,anon,service_role');
                    for (const a of current)
                        await db.query('GRANT EXECUTE ON FUNCTION ' + sig + ' TO ' + (a.role === 'PUBLIC' ? 'PUBLIC' : qi(a.role)));
                }
            }
            // HR permission names absent from the narrower CRM base fixture use its real dynamic permission resolver.
            const perms = ['can_view_persone', 'can_edit_persone', 'can_view_costs', 'can_view_employees', 'can_view_giornale_lavori', 'can_edit_orders', 'can_view_order_amounts', 'can_view_margins', 'can_view_order_payment_status', 'can_manage_purchasing'];
            for (const p of perms)
                await db.query('ALTER TABLE staff_permissions ADD COLUMN IF NOT EXISTS ' + qi(p) + ' boolean DEFAULT false');
            // Exercise the real historical SELECT policy for the cost parameters; it was absent in the intentionally narrow HR unit fixture.
            const param = readFileSync('supabase/migrations/20281019040000_costo_orario_edile_per_tipo.sql', 'utf8');
            await db.query(param.slice(param.indexOf('alter table public.costo_personale_parametri enable'), param.indexOf('-- Valori edili')));
            // A second, explicitly permissive local probe isolates revoked private helpers from any incomplete table-ACL fixture.
            report.table_acl_probe = 'Synthetic SELECT on HR-only tables, preserving their RLS. This is diagnostic only and never a proposed runtime grant.';
            for (const t of tables)
                if (t.nspname === 'public' && created.has(qualified(t.nspname, t.relname)))
                    await db.query('GRANT SELECT ON ' + qualified(t.nspname, t.relname) + ' TO authenticated');
            await db.query('CREATE TABLE active_impersonations(admin_user_id uuid,target_company_id uuid,expires_at timestamptz,created_at timestamptz);CREATE TABLE active_company_selection(user_id uuid,company_id uuid)');
            const nativeResolver = readFileSync('supabase/migrations/20281127100000_azienda_per_scheda.sql', 'utf8');
            await db.query(nativeResolver.slice(nativeResolver.indexOf('CREATE OR REPLACE FUNCTION public.get_effective_company_id()'), nativeResolver.indexOf('$function$;') + '$function$;'.length));
            const id = (n: number) => `71000000-0000-4000-a000-${String(n).padStart(12, '0')}`;
            const A = id(1), B = id(2), AA = id(3), AS = id(4), BA = id(5), BS = id(6), P = id(7), O = id(8);
            const tenants = [{ c: A, admin: AA, staff: AS, order: id(9), employee: id(10), profile: id(11) }, { c: B, admin: BA, staff: BS, order: id(12), employee: id(13), profile: id(14) }];
            await db.query('INSERT INTO companies(id)VALUES($1),($2)', [A, B]);
            for (const t of tenants) {
                for (const [actor, role] of [[t.admin, 'company_admin'], [t.staff, 'company_staff']]) {
                    await db.query('INSERT INTO profiles(id,company_id,first_name,last_name)VALUES($1,$2,\'Synthetic\',\'HR\')', [actor, t.c]);
                    await db.query('INSERT INTO user_roles(user_id,role)VALUES($1,$2)', [actor, role]);
                    await db.query('INSERT INTO private.test_access(company_id,user_id,permissions,admin)VALUES($1,$2,$3,$4)', [t.c, actor, perms, role === 'company_admin']);
                    if (role === 'company_staff')
                        await db.query('INSERT INTO staff_permissions(user_id,company_id,' + perms.join(',') + ')VALUES($1,$2,' + perms.map(() => 'true').join(',') + ')', [actor, t.c]);
                }
                await db.query("INSERT INTO orders(id,company_id,assigned_to,order_code)VALUES($1,$2,$3,'Synthetic order')", [t.order, t.c, t.admin]);
                await db.query("INSERT INTO employees(id,company_id,first_name,last_name,is_active,costo_orario,gross_salary,monthly_hours)VALUES($1,$2,'Synthetic','HR',true,25,2300,170)", [t.employee, t.c]);
                await db.query("INSERT INTO hr_profili(id,company_id,employee_id,user_id,nome,cognome,attivo,lavora_in_cantiere)VALUES($1,$2,$3,$4,'Synthetic','HR',true,true)", [t.profile, t.c, t.employee, t.staff]);
                await db.query("INSERT INTO costi_orari_storico(company_id,tipo,risorsa_id,valido_dal,costo_orario)VALUES($1,'dipendente',$2,'2001-01-01',25)", [t.c, t.employee]);
            }
            await db.query("INSERT INTO multi_company_access(user_id,company_id,access_role,status)VALUES($1,$2,'company_staff','active')", [AS, B]);
            await db.query('INSERT INTO private.test_access(company_id,user_id,permissions,admin)VALUES($1,$2,$3,false)', [B, AS, perms]);
            await db.query('INSERT INTO staff_permissions(user_id,company_id,' + perms.join(',') + ')VALUES($1,$2,' + perms.map(() => 'true').join(',') + ')', [AS, B]);
            for(const [i,t]of tenants.entries()){
                await db.query("INSERT INTO external_teams(id,company_id,name,kind,is_active)VALUES($1,$2,'Synthetic crew','interna',true)",[id(50+i),t.c]);
                await db.query('INSERT INTO squadre_componenti(company_id,hr_profilo_id,squadra_id)VALUES($1,$2,$3)',[t.c,t.profile,id(50+i)]);
            }
            for(const t of tenants)await db.query('UPDATE employees SET user_id=$2 WHERE id=$1',[t.employee,t.staff]);
            // Persist one authentic report per tenant before the comparison, so reads cannot pass vacuously.
            for (const [i, t] of tenants.entries()) {
                await db.query('BEGIN');
                await db.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('test.actor',$1,true),set_config('test.company',$2,true),set_config('request.headers',json_build_object('x-azienda-scheda',$2::text)::text,true)", [t.admin, t.c]);
                await db.query('SET LOCAL ROLE authenticated');
                await db.query("SELECT hr_registro_salva_ore($1,$2,$3,'2001-09-30',8,0,'Synthetic known work','')", [id(40 + i), t.order, t.employee]);
                await db.query('COMMIT');
            }
            const flows: Record<string, (t: any) => [
                string,
                unknown[]
            ]> = { hours_read_legacy_company:t=>["SELECT ufficio_leggi_ore(NULL,'2001-09-30','2001-09-30',false) result",[]], foreign_hours: t => ['SELECT hr_registro_leggi_ore($1,\'2001-09-30\',\'2001-09-30\') result', [t.c === A ? tenants[1].order : tenants[0].order]], hours_read_company: t => ['SELECT hr_registro_leggi_ore(NULL,\'2001-09-30\',\'2001-09-30\') result', []], own_hours: t => ['SELECT campo_mie_ore(\'2001-09-01\') result', []], direct_orders: t => ['SELECT id,order_code FROM orders WHERE id=$1', [t.order]], roster: t => ['SELECT hr_registro_squadre() result', []], cost_read: t => ['SELECT personale_costo($1) result', [t.profile]], cost_save: t => ['SELECT personale_salva_costo($1,\'{"costo_orario":30}\') result', [t.profile]], hours_read: t => ['SELECT hr_registro_leggi_ore($1,\'2001-09-30\',\'2001-09-30\') result', [t.order]], hours_save: t => ['SELECT hr_registro_salva_ore($1,$2,$3,\'2001-10-01\',8,0,\'Synthetic work\',\'\') result', [id(30), t.order, t.employee]], hours_compare: t => ['SELECT hr_confronto_ore_commessa($1,\'2001-09-30\',\'2001-09-30\') result', [t.order]] };
            async function measure(label: string) { report.phases[label] = {}; for (const [i, t] of tenants.entries())
                for (const [role, who] of (i ? [['admin', t.admin], ['staff', t.staff], ['mca_primary_A', AS]] : [['admin', t.admin], ['staff', t.staff]])) {
                    const key = (i ? 'B_legacy_' : 'A_private_') + role;
                    report.phases[label][key] = {};
                    for (const [name, fn] of Object.entries(flows)) {
                        await db.query('BEGIN');
                        await db.query("SELECT set_config('request.jwt.claim.sub',$1,true),set_config('test.actor',$1,true),set_config('test.company',$2,true),set_config('request.headers',json_build_object('x-azienda-scheda',$2::text)::text,true)", [who, t.c]);
                        await db.query('SET LOCAL ROLE authenticated');
                        try {
                            const [sql, args] = fn(t);
                            const r = await db.query(sql, args);
                            report.phases[label][key][name] = { ok: true, rows: r.rows.length, result: r.rows[0]?.result };
                        }
                        catch (error) {
                            const e = error as Error & {
                                code?: string;
                            };
                            report.phases[label][key][name] = { ok: false, code: e.code, message: e.message };
                        }
                        finally {
                            await db.query('ROLLBACK');
                        }
                    }
                } }
            phase = 'baseline';
            await measure('main_baseline');
            phase = 'commercial_migrations';
            const migrations = commercialMigrationFiles();
            for (const f of migrations) {
                phase = f;
                await db.query('BEGIN');
                if(f.startsWith('20290801130000_'))await db.query(readFileSync('src/test/fixtures/commercial-main-policy-contracts.sql','utf8'));
                if(f.startsWith('20290801150000_'))await db.query(readFileSync('src/test/fixtures/commercial-main-current-contracts.sql','utf8'));
                await db.query(readFileSync('supabase/migrations/' + f, 'utf8'));
                await db.query('COMMIT');
            }
            report.commercial_count = migrations.length;
            await db.query("INSERT INTO company_feature_overrides(company_id,feature_key,is_enabled)VALUES($1,'crm_advanced_access',true)", [A]);
            await db.query("INSERT INTO marketing_pipelines(id,company_id,name)VALUES($1,$2,'Private synthetic')", [P, A]);
            await db.query('INSERT INTO marketing_opportunities(id,company_id,pipeline_id)VALUES($1,$2,$3)', [O, A, P]);
            await db.query('UPDATE orders SET opportunity_id=$2 WHERE id=$1', [tenants[0].order, O]);
            await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [AA]);
            await db.query('SET ROLE authenticated');
            await db.query("SELECT commercial_save_resource_access($1,'pipeline',$2,'{\"mode\":\"admin\"}')", [A, P]);
            await db.query('RESET ROLE');
            phase = 'merged';
            await measure('merge_51');
            report.private_hr_helper_acl = (await db.query("SELECT p.proname,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='private' AND p.proname IN('hr_registro_commessa','hr_registro_documenti','hr_registro_squadra_persona','hr_snapshot_mese') ORDER BY p.proname")).rows;
            report.rpc_registry = (await db.query("SELECT signature,implementation FROM private.commercial_rpc_versions WHERE signature ~ '(personale_|hr_registro_|hr_confronto|ufficio_leggi)' ORDER BY signature")).rows;
            report.ok = true;
        }
        catch (error) {
            const e = error as Error & {
                code?: string;
            };
            report.ok = false;
            report.failure = { phase, code: e.code, message: e.message };
        }
        finally {
            writeFileSync('work/commercial-access/hr-crm-compatibility-ci.json', JSON.stringify(report, null, 2));
            for (const c of clients)
                await c.end();
            for (const d of databases)
                await admin.query('DROP DATABASE ' + qi(d));
            await admin.end();
        }
        if (!report.ok) throw new Error(JSON.stringify(report.failure));
    }, 60000);
    it('applies 51 selected commercial migrations on the complete HR integrated fixture', () => { expect(report.ok).toBe(true); expect(report.commercial_count).toBe(51); });
    it('has a working main baseline for all HR actors before any commercial migration', () => {
        for (const actor of Object.values(report.phases.main_baseline) as any[])
            for (const [name, outcome] of Object.entries(actor) as any[])
                if (name !== 'foreign_hours')
                    expect(outcome.ok, name).toBe(true);
    });
    for (const actor of ['B_legacy_admin', 'B_legacy_staff', 'B_legacy_mca_primary_A'])
        it(`preserves the unconfigured company's native HR flows for ${actor}`, () => {
            const result = report.phases.merge_51[actor];
            for (const name of ['roster', 'cost_read', 'cost_save', 'hours_read', 'hours_read_company', 'hours_read_legacy_company', 'hours_save', 'hours_compare', 'own_hours'])
                expect(result[name].ok, name).toBe(true);
            expect(result.roster.result.company_id).toBe('71000000-0000-4000-a000-000000000002');
            expect(result.hours_read_company.result.records).toHaveLength(1);expect(result.roster.result.teams).toHaveLength(1);expect(result.roster.result.teams[0].employeeIds).toHaveLength(1);
            expect(result.foreign_hours.ok).toBe(false);
            expect(result.foreign_hours.code).toBe('42501');
        });
    it('tests personal hours against actual employee identity and the native primary-company contract',()=>{
        const baseline=report.phases.main_baseline,merged=report.phases.merge_51;
        for(const actor of ['A_private_staff','B_legacy_staff','B_legacy_mca_primary_A']){
            expect(baseline[actor].own_hours.result.giorni).toHaveLength(1);
            expect(baseline[actor].own_hours.result.totale_approvate).toBe(8);
        }
        expect(merged.B_legacy_staff.own_hours.result.giorni).toHaveLength(1);
        expect(merged.B_legacy_staff.own_hours.result.totale_approvate).toBe(8);
        expect(merged.A_private_staff.own_hours.result.giorni).toEqual([]);
        expect(merged.A_private_staff.own_hours.result.totale_approvate).toBe(0);
        // Unlike the register's per-tab resolver, campo_mie_ore explicitly uses
        // profiles.company_id. The primary-A member must not see A's private work
        // merely by selecting the allowed B header.
        expect(merged.B_legacy_mca_primary_A.own_hours.result.giorni).toEqual([]);
        expect(merged.B_legacy_mca_primary_A.own_hours.result.totale_approvate).toBe(0);
    });
    it('keeps the configured company admin working while excluding its HR-enabled staff from the private order', () => {
        const admin = report.phases.merge_51.A_private_admin, staff = report.phases.merge_51.A_private_staff;
        for (const name of ['roster', 'hours_read', 'hours_read_company', 'hours_read_legacy_company', 'hours_save', 'hours_compare'])
            expect(admin[name].ok, name).toBe(true);
        for (const name of ['roster', 'hours_read', 'hours_read_company', 'hours_save', 'hours_compare']) {
            expect(staff[name].ok, name).toBe(false);
            expect(staff[name].code).toBe('42501');
            expect(staff[name].result).toBeUndefined();
        }
        expect(staff.hours_read_legacy_company.ok).toBe(true);expect(staff.hours_read_legacy_company.result.records).toEqual([]);expect(staff.hours_read_legacy_company.result.pending).toBe(0);expect(staff.own_hours.result.giorni).toEqual([]);expect(staff.direct_orders.rows).toBe(0);
        expect(staff.cost_read.ok).toBe(true);
        expect(staff.cost_save.ok).toBe(true);
        expect(report.private_hr_helper_acl.every((row: any) => !row.authenticated_execute)).toBe(true);
    });
});
