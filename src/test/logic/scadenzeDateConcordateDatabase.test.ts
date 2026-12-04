// @vitest-environment node
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, afterAll, expect, it } from 'vitest';
const C='10000000-0000-4000-a000-000000000001', B='10000000-0000-4000-a000-000000000002', U='20000000-0000-4000-a000-000000000001', S='30000000-0000-4000-a000-000000000001';
let db:PGlite;
beforeAll(async()=>{
 db=new PGlite();await db.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE ROLE service_role;CREATE SCHEMA auth;GRANT USAGE ON SCHEMA auth TO authenticated;
 CREATE FUNCTION auth.uid()RETURNS uuid LANGUAGE sql AS $$SELECT '${U}'::uuid$$;
 CREATE FUNCTION public.puo_gestire_documento_fiscale(uuid,text)RETURNS boolean LANGUAGE sql AS $$SELECT $1='${C}'::uuid$$;
 CREATE TABLE companies(id uuid PRIMARY KEY);INSERT INTO companies VALUES('${C}'),('${B}');
 CREATE TABLE staff_permissions(company_id uuid,user_id uuid,sola_lettura boolean);
 CREATE TABLE scadenze(id uuid PRIMARY KEY,company_id uuid,due_date date,status text,invoice_id uuid,notes text);
 INSERT INTO scadenze VALUES('${S}','${C}','2026-12-10','da_pagare','${S}',null),('30000000-0000-4000-a000-000000000002','${B}','2026-12-10','da_pagare','${S}',null);
 ALTER TABLE scadenze ENABLE ROW LEVEL SECURITY;CREATE POLICY own ON scadenze FOR SELECT TO authenticated USING(company_id='${C}'::uuid);
 GRANT SELECT ON scadenze,staff_permissions TO authenticated;
 CREATE FUNCTION public.scadenzario_fonti(p_company_id uuid)RETURNS SETOF scadenze LANGUAGE sql SECURITY INVOKER AS $function$
 SELECT r.* FROM public.scadenze s CROSS JOIN LATERAL jsonb_populate_record(null::public.scadenze,to_jsonb(s)||jsonb_build_object('due_date', nullif(s.due_date, date '9999-12-31')))r WHERE s.company_id=p_company_id
 $function$;`);
 await db.exec(`CREATE SCHEMA private;ALTER TABLE scadenze ADD COLUMN alert_sent_at timestamptz DEFAULT now(),ADD COLUMN amount numeric DEFAULT 100;
 CREATE TABLE documenti_fiscali(id uuid PRIMARY KEY,data_scadenza date);INSERT INTO documenti_fiscali VALUES('${S}','2026-12-10');GRANT SELECT ON documenti_fiscali TO authenticated;`);
 const sql=readFileSync('supabase/migrations/20290810006000_scadenze_date_concordate.sql','utf8');await db.exec(sql);await db.exec(sql);
 const operativa=readFileSync('supabase/migrations/20290810101000_scadenze_date_concordate_promemoria.sql','utf8');await db.exec(operativa);await db.exec(operativa);
 await db.exec('SET ROLE authenticated');
},30000);
afterAll(async()=>{await db?.close()});
it('changes only the agreed operational date, preserves the original and detects stale writes',async()=>{
 await db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',[S,'2027-01-15','2026-12-10']);
 const projected=await db.query<{due_date:string}>('SELECT due_date::text FROM scadenzario_fonti($1)',[C]);expect(projected.rows[0].due_date).toBe('2027-01-15');
 const original=await db.query<{data_scadenza:string}>('SELECT data_scadenza::text FROM documenti_fiscali WHERE id=$1',[S]);expect(original.rows[0].data_scadenza).toBe('2026-12-10');
 const operativa=await db.query<{due_date:string;amount:string;alert_sent_at:string|null}>('SELECT due_date::text,amount,alert_sent_at FROM scadenze WHERE id=$1',[S]);expect(operativa.rows[0]).toEqual({due_date:'2027-01-15',amount:'100',alert_sent_at:null});
 await db.exec(`RESET ROLE;UPDATE scadenze SET due_date='2026-12-10' WHERE id='${S}';SET ROLE authenticated`);
 expect((await db.query<{due_date:string}>('SELECT due_date::text FROM scadenze WHERE id=$1',[S])).rows[0].due_date).toBe('2027-01-15');
 await expect(db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',[S,'2027-02-01','2026-12-10'])).rejects.toThrow('La data è cambiata');
 await db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',[S,'2027-02-01','2027-01-15']);
});
it('denies foreign, readonly, paid and anonymous changes',async()=>{
 await expect(db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',['30000000-0000-4000-a000-000000000002','2027-01-01','2026-12-10'])).rejects.toThrow('Scadenza non disponibile');
 await db.exec(`RESET ROLE;INSERT INTO staff_permissions VALUES('${C}','${U}',true);SET ROLE authenticated`);
 await expect(db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',[S,'2027-03-01','2027-02-01'])).rejects.toThrow(/row-level security/);
 await db.exec(`RESET ROLE;DELETE FROM staff_permissions;UPDATE scadenze SET status='pagata' WHERE id='${S}';SET ROLE authenticated`);
 await expect(db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',[S,'2027-03-01','2027-02-01'])).rejects.toThrow(/row-level security/);
 await db.exec('RESET ROLE;SET ROLE anon');
 await expect(db.query('SELECT public.scadenza_documento_data_concordata($1,$2,$3)',[S,'2027-03-01','2027-02-01'])).rejects.toThrow(/permission denied/);
});
