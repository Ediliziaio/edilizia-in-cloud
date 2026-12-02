import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

let db: PGlite;
beforeAll(async () => {
  db = new PGlite();
  await db.exec('create schema private; create role anon; create role authenticated;');
  await db.exec(await readFile('supabase/migrations/20290801130500_fattura_riparto_monotono.sql', 'utf8'));
});
afterAll(async () => { await db.close(); });

describe('Ripartizione monotona in centesimi', () => {
  it('conserva il totale, rispetta capacità e non riduce alcuna quota quando aumenta il pagamento', async () => {
    const result = await db.query<{ errors: number }>(`with cases as (
      select array[a,b,c]::numeric[] pesi, p::numeric p
      from generate_series(0,4) a cross join generate_series(0,4) b
      cross join generate_series(0,4) c cross join lateral generate_series(0,a+b+c) p
    ), allocations as (
      select *, private.fattura_riparto_monotono(pesi,p) r,
        private.fattura_riparto_monotono(pesi,least(p+1,pesi[1]+pesi[2]+pesi[3])) next from cases
    ) select count(*)::int errors from allocations
    where r[1]+r[2]+r[3]<>p or r[1]>pesi[1] or r[2]>pesi[2] or r[3]>pesi[3]
      or r[1]>next[1] or r[2]>next[2] or r[3]>next[3]`);
    expect(result.rows[0].errors).toBe(0);
  });
  it('risolve lo scarto dei tre centesimi e assegna stabilmente le parità', async () => {
    const { rows } = await db.query<{ r: string[] }>(`select private.fattura_riparto_monotono(array[1,1,1]::numeric[],p) r from generate_series(0,3) p order by p`);
    expect(rows.map(({ r }) => r.map(Number))).toEqual([[0,0,0],[1,0,0],[1,1,0],[1,1,1]]);
  });
  it('gestisce importi molto grandi, bucket non attribuito e cascata debito credito incasso', async () => {
    const { rows } = await db.query<{ ok: boolean }>(`with v as (
      select array[1000000000000000001,2000000000000000003,7000000000000000007]::numeric[] quote
    ), d as (select quote,private.fattura_riparto_monotono(quote,8000000000000000000) debito from v),
    c as (select *,private.fattura_riparto_monotono(debito,6000000000000000000) credito from d),
    i as (select *,private.fattura_riparto_monotono(credito,4000000000000000000) incasso from c)
    select (select bool_and(incasso[x]<=credito[x] and credito[x]<=debito[x] and debito[x]<=quote[x]) from generate_series(1,3) x)
      and incasso[1]+incasso[2]+incasso[3]=4000000000000000000 ok from i`);
    expect(rows[0].ok).toBe(true);
  });
  it('rifiuta input non interi, negativi, non finiti o superiori alla capacità', async () => {
    for (const expression of ["array[1,2]::numeric[],4", "array[1,-1]::numeric[],0", "array[1,2]::numeric[],1.5", "array['NaN']::numeric[],0", "array[1]::numeric[],'NaN'::numeric", "'[0:1]={1,2}'::numeric[],1"]) {
      await expect(db.query(`select private.fattura_riparto_monotono(${expression})`)).rejects.toThrow();
    }
  });
  it('non espone la funzione interna agli utenti autenticati', async () => {
    await db.exec('set role authenticated');
    await expect(db.query('select private.fattura_riparto_monotono(array[1]::numeric[],1)')).rejects.toThrow();
    await db.exec('reset role');
  });
});
