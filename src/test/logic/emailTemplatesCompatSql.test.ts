import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { expect,it } from 'vitest';
it('salva il template email sullo schema marketing reale senza perdere HTML, spazi o isolamento aziendale',async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql as $$select '00000000-0000-4000-a000-000000000001'::uuid$$;
  create table email_templates(id uuid primary key default gen_random_uuid(),company_id uuid not null,name text not null,subject text not null default '',html_content text not null default '',json_content jsonb,type text default 'html',created_by uuid not null);
  insert into email_templates(company_id,name,html_content,json_content,created_by) values('a1000000-0000-4000-a000-000000000002','Storico','<p>Prima &amp; seconda</p><p><br/></p><p>Ultima</p>','{"builder":true}',auth.uid());
  alter table email_templates enable row level security;create policy tenant on email_templates to authenticated using(company_id='a1000000-0000-4000-a000-000000000002') with check(company_id='a1000000-0000-4000-a000-000000000002');grant usage on schema auth,public to authenticated;grant select,insert,update on email_templates to authenticated;`);
  const migration=await readFile('supabase/migrations/20290812020000_email_templates_testo_compatibile.sql','utf8');await db.exec(migration);await db.exec(migration);
  const old=await db.query<{html_content:string;body_text:string;json_content:unknown}>('select * from email_templates');expect(old.rows[0]).toMatchObject({html_content:'<p>Prima &amp; seconda</p><p><br/></p><p>Ultima</p>',body_text:'Prima & seconda\n\nUltima',json_content:{builder:true}});
  await db.exec('set role authenticated');
  const saved=await db.query<{id:string;html_content:string;body_text:string;created_by:string}>("insert into email_templates(company_id,name,subject,body_text,category) values('a1000000-0000-4000-a000-000000000002','Demo','Prova',$1,'generale') returning *",['Prima <test>\n\nSeconda']);expect(saved.rows[0]).toMatchObject({body_text:'Prima <test>\n\nSeconda',html_content:'<p>Prima &lt;test&gt;<br/><br/>Seconda</p>',created_by:'00000000-0000-4000-a000-000000000001'});
  await db.query('update email_templates set html_content=$1 where id=$2',['<p><b>Modifica</b></p>',saved.rows[0].id]);expect((await db.query<{body_text:string}>('select body_text from email_templates where id=$1',[saved.rows[0].id])).rows[0].body_text).toBe('Modifica');
  await expect(db.exec("insert into email_templates(company_id,name) values('a1000000-0000-4000-a000-000000000003','Vietato')")).rejects.toThrow(/row-level security/);
 }finally{await db.close();}
},30000);
