import {setupFlows} from './flows.mjs';
import {readFileSync} from 'node:fs';
import {paginationFixtureSql} from '../../scripts/operations-os360/pagination-fixture.mjs';
const {default:pg}=await import(new URL('../../work/commercial-access/postgres-tool/node_modules/pg/lib/index.js',import.meta.url));
const options={host:'127.0.0.1',port:6547,user:'postgres',password:'isolated-os360-only'};
const admin=new pg.Client({...options,database:'postgres'});await admin.connect();
const exists=await admin.query("select 1 from pg_database where datname='os360_demo_local'");
if(!exists.rowCount)await admin.query('CREATE DATABASE os360_demo_local');await admin.end();
const db=new pg.Client({...options,database:'os360_demo_local'});await db.connect();
try{await db.query('BEGIN');const ready=await db.query("SELECT to_regclass('public.tasks') IS NOT NULL AS ready");if(!ready.rows[0].ready)await db.query(paginationFixtureSql(125));await db.query(readFileSync('docs/operations-os360/2026-12-03/sql-candidates/attivita-elenco-pagina.sql','utf8'));await db.query(`DROP POLICY IF EXISTS local_task_insert ON public.tasks;DROP POLICY IF EXISTS local_task_update ON public.tasks;
CREATE POLICY local_task_insert ON public.tasks FOR INSERT TO authenticated WITH CHECK(company_id=public.get_effective_company_id() AND created_by=auth.uid() AND (assigned_to=auth.uid() OR assigned_to IS NULL));
CREATE POLICY local_task_update ON public.tasks FOR UPDATE TO authenticated USING(company_id=public.get_effective_company_id() AND (assigned_to=auth.uid() OR assigned_to IS NULL)) WITH CHECK(company_id=public.get_effective_company_id() AND (assigned_to=auth.uid() OR assigned_to IS NULL));
GRANT INSERT,UPDATE ON public.tasks TO authenticated;
CREATE TABLE IF NOT EXISTS public.os360_local_activity(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),company_id uuid NOT NULL,actor_id uuid NOT NULL,task_id uuid NOT NULL REFERENCES public.tasks(id),payload jsonb NOT NULL,created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.os360_local_activity ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS local_audit_insert ON public.os360_local_activity;
CREATE POLICY local_audit_insert ON public.os360_local_activity FOR INSERT TO authenticated WITH CHECK(company_id=public.get_effective_company_id() AND actor_id=auth.uid() AND EXISTS(SELECT 1 FROM public.tasks t WHERE t.id=task_id AND t.company_id=os360_local_activity.company_id));
GRANT INSERT ON public.os360_local_activity TO authenticated;`);await setupFlows(db);await db.query('COMMIT');console.log('Database locale sintetico pronto (125 attività)');}catch(e){await db.query('ROLLBACK');throw e;}finally{await db.end();}
