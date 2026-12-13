import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

it('preserva RLS e dinieghi dopo due applicazioni, su documenti esistenti e salvataggi da 72 righe', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role authenticated; create table public.orders(id uuid primary key, company_id text);
      create view public.orders_visibili with(security_invoker=true) as select * from orders where company_id=current_setting('qa.company');
      create table public.computo_uploads(id int primary key,order_id uuid,company_id text,stato text);
      insert into orders values('00000000-0000-0000-0000-000000000001','a'),('00000000-0000-0000-0000-000000000002','b');
      insert into computo_uploads values(1,'00000000-0000-0000-0000-000000000001','a','completed'),(2,'00000000-0000-0000-0000-000000000002','b','completed'),(3,null,'a','completed'),(4,'00000000-0000-0000-0000-000000000099','a','completed');
      alter table computo_uploads enable row level security;
      create policy tenant on computo_uploads to authenticated using(company_id=current_setting('qa.company')) with check(company_id=current_setting('qa.company'));
      create policy computo_uploads_commessa_visibile on computo_uploads as restrictive to authenticated using(order_id is null or order_id in(select id from orders_visibili)) with check(order_id is null or order_id in(select id from orders_visibili));
      grant usage on schema public to authenticated; grant select on orders,orders_visibili to authenticated; grant select,insert,update,delete on computo_uploads to authenticated;`);
    const snapshot = async (company: string) => {
      await db.exec(`reset role; select set_config('qa.company','${company}',false); set role authenticated;`);
      return (await db.query('select id from computo_uploads order by id')).rows;
    };
    const before = [await snapshot('a'), await snapshot('b'), await snapshot('none')];
    const migration = readFileSync('supabase/migrations/20290809000000_computo_visibilita_per_commessa.sql','utf8');
    await db.exec('reset role'); await db.exec(migration); await db.exec(migration);
    expect([await snapshot('a'), await snapshot('b'), await snapshot('none')]).toEqual(before);
    await snapshot('a');
    await expect(db.exec("insert into computo_uploads values(5,'00000000-0000-0000-0000-000000000002','a','completed')")).rejects.toThrow(/row-level security/);
    await expect(db.exec("update computo_uploads set order_id='00000000-0000-0000-0000-000000000002' where id=1")).rejects.toThrow(/row-level security/);
    await db.exec("insert into computo_uploads select i,'00000000-0000-0000-0000-000000000001','a','validating' from generate_series(100,171)i; update computo_uploads set stato='completed' where id>=100;");
    expect((await db.query<{n:number}>("select count(*)::int n from computo_uploads where stato='completed' and id>=100")).rows[0].n).toBe(72);
    await db.exec('reset role');
    expect((await db.query("select permissive,roles from pg_policies where policyname='computo_uploads_commessa_visibile'")).rows[0]).toMatchObject({permissive:'RESTRICTIVE',roles:['authenticated']});
  } finally { await db.close(); }
}, 60000);
