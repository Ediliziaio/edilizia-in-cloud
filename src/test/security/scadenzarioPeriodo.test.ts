import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { refreshFinancialQueries, refreshPurchasingQueries } from '@/lib/orders/financialRefresh';

it('tra schede aggiorna la lista prima del riepilogo anche dopo due commit', async () => {
  const client = new QueryClient();
  const ends: (() => void)[] = [];
  const summary = vi.fn(async () => 1);
  const observe = (part: string, queryFn: () => Promise<number>) =>
    new QueryObserver(client, { queryKey: ['scadenzario',part,'demo'], initialData: 0, staleTime: Infinity, queryFn }).subscribe(() => {});
  const off = observe('list', () => new Promise(resolve => ends.push(() => resolve(1))));
  const stop = observe('summary', summary);
  try {
    refreshFinancialQueries(client, false);
    refreshPurchasingQueries(client, false);
    expect(ends).toHaveLength(2);
    ends[0]();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(summary).not.toHaveBeenCalled();
    ends[1]();
    await vi.waitFor(() => expect(summary).toHaveBeenCalledTimes(1));
  } finally { off(); stop(); client.clear(); }
});

it('rispetta date concordate, azienda e permessi e torna alla fonte se cambia', async () => {
  const db = new PGlite();
  const migration = readFileSync('supabase/migrations/20291215194000_scadenzario_periodo.sql', 'utf8');
  const company = '00000000-0000-4000-8000-000000000001';
  const query = `select amount from public.scadenzario_periodo('${company}','2026-12-01','2026-12-31')`;
  try {
    await db.exec(`
      create role authenticated; create role service_role; create role anon;
      create schema private;
      create table scadenze(id uuid,company_id uuid,due_date date,amount numeric);
      create table scadenze_date_concordate(scadenza_id uuid,company_id uuid,data_concordata date);
      create view scadenze_saldi_operativi as select * from scadenze;
      insert into scadenze values ('${company}','${company}','2026-11-02',10),(gen_random_uuid(),'${company}','2026-12-02',20),
        (gen_random_uuid(),gen_random_uuid(),'2026-12-03',30),(gen_random_uuid(),'${company}',null,40);
      insert into scadenze_date_concordate select id,company_id,case when amount=10 then date '2026-12-01' else date '2027-01-01' end from scadenze where amount in (10,20);
      create function private.scadenze_saldi_autorizzati(uuid,uuid[]) returns table(id uuid,amount numeric)
        language sql as $$select id,amount+1 from scadenze where company_id=$1 and id=any($2)$$;
      create function public.assert_company_access(uuid) returns boolean language sql as $$select $1='${company}'$$;
      create function public.puo_vedere_scadenze(uuid) returns boolean language sql as $$select true$$;
      create function public.scadenzario_fonti(p_company_id uuid) returns setof public.scadenze language plpgsql as $$
      declare v_saldi public.scadenze_saldi_operativi[];
      begin
        if not public.assert_company_access(p_company_id) or not public.puo_vedere_scadenze(p_company_id) then raise exception 'negato'; end if;
        select coalesce(array_agg(s), array[]::public.scadenze_saldi_operativi[]) into v_saldi
    from public.scadenze_saldi_operativi s where s.company_id = p_company_id;
        return query select s.id,s.company_id,coalesce(dc.data_concordata,s.due_date),s.amount from unnest(v_saldi) s left join scadenze_date_concordate dc on s.id=dc.scadenza_id;
      end $$;`);
    await db.exec(migration);
    await db.exec(migration);
    expect((await db.query(query)).rows).toEqual([{amount:'11'}]);
    await expect(db.query(query.replace(company, company.slice(0,-1)+'2'))).rejects.toThrow('negato');
    await db.exec('create or replace function public.scadenzario_fonti(p_company_id uuid) returns setof public.scadenze language sql as $$select * from public.scadenze where false$$');
    expect((await db.query(query)).rows).toEqual([]);
  } finally { await db.close(); }
}, 30000);
