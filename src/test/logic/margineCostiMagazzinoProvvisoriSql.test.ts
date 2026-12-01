import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { margineAffidabile } from '@/lib/marginalita/fasceMargine';

const sql = readFileSync('docs/sql-proposte/margine-costi-magazzino-provvisori.sql', 'utf8');

it('segnala gli scarichi provvisori anche con costo positivo senza contare carichi o righe ODA', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema private;
      create table warehouse_movements (movement_type text, unit_cost numeric, costo_provvisorio boolean, coperto_oda boolean);
      insert into warehouse_movements values ('scarico', 12, true, false), ('scarico', 0, false, false), ('scarico', 5, false, false), ('carico', 10, true, false), ('scarico', 10, true, true);
      create view private.office_order_economics_base as select count(*) filter (where wm.movement_type='scarico'::text and coalesce(wm.unit_cost,0::numeric)<=0::numeric)::bigint as movimenti_magazzino_senza_costo from warehouse_movements wm where not wm.coperto_oda;`);
    const count = async () => Number((await db.query<{ movimenti_magazzino_senza_costo: string }>('select * from private.office_order_economics_base')).rows[0].movimenti_magazzino_senza_costo);
    expect(await count()).toBe(1);
    await db.exec(sql);
    expect(await count()).toBe(2);
    const first = (await db.query<{ definition: string }>("select pg_get_viewdef('private.office_order_economics_base'::regclass, true) definition")).rows[0].definition;
    await db.exec(sql);
    expect((await db.query<{ definition: string }>("select pg_get_viewdef('private.office_order_economics_base'::regclass, true) definition")).rows[0].definition).toBe(first);
    expect(margineAffidabile({ preventivo_totale: 100, consuntivo: 20, movimenti_magazzino_senza_costo: await count() })).toBe(false);
    await db.exec("update warehouse_movements set costo_provvisorio=false, unit_cost=10 where movement_type='scarico' and not coperto_oda");
    expect(await count()).toBe(0);
    expect(margineAffidabile({ preventivo_totale: 100, consuntivo: 20, movimenti_magazzino_senza_costo: await count() })).toBe(true);
  } finally { await db.close(); }
});

it('interrompe la modifica se la definizione della vista non è riconosciuta', async () => {
  const db = new PGlite();
  try {
    await db.exec('create schema private; create view private.office_order_economics_base as select 1 as movimenti_magazzino_senza_costo');
    await expect(db.exec(sql)).rejects.toThrow('Conteggio costi magazzino inatteso');
    expect((await db.query('select * from private.office_order_economics_base')).rows).toEqual([{ movimenti_magazzino_senza_costo: 1 }]);
  } finally { await db.close(); }
});
