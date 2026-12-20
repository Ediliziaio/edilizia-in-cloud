import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import {randomUUID as uuid} from 'node:crypto';

test('Bozze locali, 8 + 10 unità, concorrenza e rollback', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon; create role authenticated;
    create schema auth;
    create function auth.uid() returns uuid language sql as $$select null::uuid$$;
    create function public.puo_modificare_commessa(uuid) returns boolean language sql as $$select true$$;
    create function public.has_permission_for_company(uuid,text,uuid) returns boolean language sql as $$select true$$;
    create table commesse_generali(order_id uuid primary key, company_id uuid, modello text);
    create table generale_piano_versioni(id uuid primary key, generale_id uuid,company_id uuid,stato text);
    create table generale_piano_voci(id uuid primary key, generale_id uuid,company_id uuid, versione_id uuid,
      tipo text,categoria text,figlia_id uuid,descrizione text,importo numeric);
    create table orders(id uuid primary key, company_id uuid,commessa_generale_id uuid,deleted_at timestamp);
    create table unita_immobiliari(order_id uuid primary key,company_id uuid,sigla text,prezzo_listino numeric,divisa_il timestamp);
    grant usage on schema auth to authenticated;
    grant select on all tables in schema public to authenticated;
    grant update on generale_piano_voci to authenticated;
  `);
  await db.exec(readFileSync(new URL('../../supabase/migrations/20291224175000_generale_collega_vendite.sql',import.meta.url),'utf8'));
  for (const n of [8,10]) {
    const g=uuid(), v=uuid(), c=uuid();
    await db.exec(`insert into commesse_generali values ('${g}','${c}','sviluppo');
      insert into generale_piano_versioni values ('${v}','${g}','${c}','bozza')`);
    const righe=[];
    for(let i=1;i<=n;i++){
      const voce=uuid(), figlia=uuid(), sigla='Unità '+i;
      const piano=n===10?448000:i%2?450000:430000, listino=n===10?448000:i===1?450000:430000;
      righe.push({voce,figlia,sigla,descrizione:sigla,piano,listino});
      await db.exec(`insert into orders values ('${figlia}','${c}','${g}',null);
        insert into unita_immobiliari values ('${figlia}','${c}','${sigla}',${listino},null);
        insert into generale_piano_voci values ('${voce}','${g}','${c}','${v}','ricavo','vendite',null,'${sigla}',${piano})`);
    }
    const salva = rows => db.query('select public.generale_collega_vendite($1,$2,$3) as n',[g,v,JSON.stringify(rows)]);
    const stato = async()=> (await db.query('select count(figlia_id)::int as n,sum(importo)::int as piano from generale_piano_voci where versione_id=$1',[v])).rows[0];
    const prima=await stato();
    await db.exec('set role anon');
    await assert.rejects(salva(righe),{code:'42501'});
    await db.exec("reset role; update generale_piano_versioni set stato='approvata'; set role authenticated");
    await assert.rejects(salva(righe),{code:'42501'});
    await db.exec(`reset role; update generale_piano_versioni set stato='bozza' where id='${v}'; set role authenticated`);
    await assert.rejects(salva([righe[0],righe[0]]),{code:'P0002'});
    await assert.rejects(salva([righe[0],{...righe[1],figlia:uuid()}]),{code:'P0002'});
    const ultimo=righe.at(-1);
    const cambia=async prezzo=>db.exec(`reset role; update unita_immobiliari set prezzo_listino=${prezzo} where order_id='${ultimo.figlia}'; set role authenticated`);
    await cambia(100);
    await assert.rejects(salva(righe),{code:'P0002'});
    assert.deepEqual(await stato(),prima);
    await cambia(ultimo.listino);
    assert.equal((await salva(righe)).rows[0].n,n);
    await assert.rejects(salva(righe),{code:'P0002'});
    assert.deepEqual(await stato(),{...prima,n});
    await db.exec('reset role');
  }
});
