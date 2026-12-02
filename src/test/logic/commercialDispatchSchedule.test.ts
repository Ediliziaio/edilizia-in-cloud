import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {it,expect} from 'vitest';
const sql=readFileSync('supabase/migrations/20290801124300_commercial_booking_dispatch_schedule.sql','utf8');
it('does not provision infrastructure in native fixture databases without cron',async()=>{const db=new PGlite();try{await db.exec(sql);expect((await db.query<{r:string|null}>("select to_regclass('cron.job') r")).rows[0].r).toBeNull()}finally{await db.close()}});
it('clones only the verified internal queue scheduler, retains the Vault reference and schedules idempotently',async()=>{
 const db=new PGlite();try{await db.exec(`CREATE SCHEMA cron;CREATE TABLE cron.job(jobid bigserial primary key,jobname text unique,schedule text,command text,active boolean default true);CREATE FUNCTION cron.schedule(text,text,text) RETURNS bigint LANGUAGE sql AS $$INSERT INTO cron.job(jobname,schedule,command)VALUES($1,$2,$3)ON CONFLICT(jobname)DO UPDATE SET schedule=$2,command=$3 RETURNING jobid$$;`);
 await expect(db.exec(sql)).rejects.toThrow(/Verified internal/);
 const source=`SELECT net.http_post(url := 'https://fixture.invalid/functions/v1/process-automation',headers := jsonb_build_object('x-cron-secret',(SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name='silvio_internal_cron_secret')),body := '{"action":"process_queue"}'::jsonb);`;
 await db.query('INSERT INTO cron.job(jobname,command)VALUES($1,$2)',['process-automation-queue',source]);await db.exec(sql);await db.exec(sql);
 const jobs=await db.query<{command:string;schedule:string}>("SELECT command,schedule FROM cron.job WHERE jobname='commercial-booking-effects'");expect(jobs.rows).toHaveLength(1);expect(jobs.rows[0].schedule).toBe('* * * * *');expect(jobs.rows[0].command).toContain('/functions/v1/commercial-booking-dispatch');expect(jobs.rows[0].command).toContain('silvio_internal_cron_secret');expect(jobs.rows[0].command).toContain("body := '{}'::jsonb");expect(jobs.rows[0].command).not.toContain('process_queue');
 }finally{await db.close()}
});
