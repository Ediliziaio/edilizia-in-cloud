import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, expect, it } from 'vitest';

const a = '00000000-0000-4000-a000-000000000001';
const b = '00000000-0000-4000-a000-000000000002';
let db: PGlite;
beforeAll(async () => {
  db = new PGlite(); await db.waitReady;
  await db.exec(`create role anon; create role authenticated; create schema auth;
    create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function public.utente_bloccato() returns boolean language sql as $$select coalesce(current_setting('test.blocked',true),'false')='true'$$;
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select $1 is not null and $3::text=current_setting('test.company',true) and position($2 in coalesce(current_setting('test.permissions',true),'')) > 0$$;
    create table public.companies(id uuid primary key); insert into public.companies values ('${a}'), ('${b}');
    select set_config('test.uid','${a}',false), set_config('test.company','${a}',false), set_config('test.permissions','can_view_settings_orders can_edit_settings_orders',false);`);
  await db.exec(readFileSync('docs/sql-proposte/materiali-preferenze-azienda.sql','utf8'));
}, 60000);
afterAll(async () => { await db?.close(); });

it('predefinita manuale; salva la preferenza senza creare movimenti e isola aziende', async () => {
  expect((await db.query('select public.materiali_preferenze_leggi($1) as valore',[a])).rows).toEqual([{valore:'manuale'}]);
  await db.query('select public.materiali_preferenze_salva($1,$2)',[a,'automatica']);
  expect((await db.query('select public.materiali_preferenze_leggi($1) as valore',[a])).rows).toEqual([{valore:'automatica'}]);
  await expect(db.query('select public.materiali_preferenze_leggi($1)',[b])).rejects.toThrow('permesso');
  await expect(db.query('select public.materiali_preferenze_salva($1,$2)',[b,'automatica'])).rejects.toThrow('permesso');
  expect((await db.query('select company_id, updated_by from public.materiali_preferenze_azienda')).rows).toEqual([{company_id:a,updated_by:a}]);
});
it('nega scrittura non autorizzata, bloccati, input invalido e accesso diretto', async () => {
  await db.exec("select set_config('test.permissions','can_view_settings_orders',false)");
  await expect(db.query('select public.materiali_preferenze_salva($1,$2)',[a,'manuale'])).rejects.toThrow('permesso');
  await db.exec("select set_config('test.permissions','can_edit_settings_orders',false), set_config('test.blocked','true',false)");
  await expect(db.query('select public.materiali_preferenze_salva($1,$2)',[a,'manuale'])).rejects.toThrow('permesso');
  await db.exec("select set_config('test.blocked','false',false)");
  await expect(db.query('select public.materiali_preferenze_salva($1,$2)',[a,'altro'])).rejects.toThrow('non valida');
  await db.exec('set role authenticated');
  await expect(db.query('select * from public.materiali_preferenze_azienda')).rejects.toThrow('permission denied');
  await db.exec('reset role');
});
