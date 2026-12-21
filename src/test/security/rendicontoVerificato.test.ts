import { it, expect } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

it("confronta il perimetro prima e dopo l'assegnazione e annulla ogni differenza", async () => {
  const db = new PGlite();
  try {
    const originale = await readFile(
      "supabase/migrations/20290624100700_rendiconto_al_committente_senza_appalto.sql",
      "utf8",
    );
    const sql = await readFile(
      "supabase/migrations/20291224160000_rendiconto_anteprima_verificata.sql",
      "utf8",
    );
    await db.exec(
      `
create schema auth;create schema private;create role anon;create role authenticated;
create function auth.uid() returns uuid language sql as 'select md5(''user'')::uuid';
create function utente_bloccato() returns boolean language sql as 'select false';
create function utente_e_cliente_esterno() returns boolean language sql as 'select false';
create function utente_sola_lettura(uuid) returns boolean language sql as 'select false';
create function has_permission_for_company(uuid,text,uuid) returns boolean language sql as 'select true';
create function puo_modificare_commessa(uuid) returns boolean language sql as 'select true';
create table profiles as select auth.uid() id,auth.uid() company_id;
create table orders as select md5(x)::uuid id,x label, auth.uid() customer_id,auth.uid() company_id,null::uuid appalto_contratto_id,null::date deleted_at from unnest(array['A','B','C']) x;
create table appalto_contratti(id uuid,ritenuta_pct numeric,committente_id uuid);
create table appalto_sal(id uuid default gen_random_uuid(),company_id uuid,committente_id uuid,contratto_id uuid,order_id uuid,periodo_dal date,periodo_al date,numero int,stato text,totale numeric,ritenuta_pct numeric,ritenuta numeric,netto numeric,righe_contate int,note text);
create table appalto_rendiconto_righe(id uuid,label text,order_id uuid,data date,stato text,importo numeric,sal_id uuid,company_id uuid default auth.uid(),rendiconto_giornaliero_id uuid, fase_id uuid,voce_computo_id uuid,rapportino_id uuid,da_rapportino_id uuid,prelievo_stock_id uuid,consumo_id uuid,voce_libera_id uuid,tariffa_id uuid,updated_at timestamp);
      alter table appalto_rendiconto_righe add prezzo_unitario numeric default 10,
        add prezzo_a_mano boolean default false, add quantita numeric default 1,
        add categoria text, add maggiorazione_pct numeric default 0, add descrizione text, add unita_misura text;
      insert into appalto_rendiconto_righe(id,label,order_id,data,stato,importo)
        select md5(x)::uuid,x,md5(left(x,1))::uuid,'2026-12-01', 'confermata',n
        from (values ('A1',100.10),('A2',50.20),('B1',200.40),('C1',900)) v(x,n);
    ` +
        originale.slice(
          originale.indexOf(
            "create or replace function public.appalto_sal_crea(",
          ),
        ),
    );
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`
      create function get_effective_company_id() returns uuid language sql as 'select auth.uid()';
      alter table orders add order_code text;
      update orders set order_code=label;
      alter table appalto_contratti add company_id uuid default auth.uid();
      create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql as 'select false';
      create function private.commercial_rpc_assert_legacy(uuid,uuid[]) returns void language plpgsql as 'begin return; end';
    `);
    const nuova = await readFile(
      "supabase/migrations/20291224220000_bozze_per_contratto.sql",
      "utf8",
    );
    await db.exec(nuova);
    await db.exec(nuova);
    const periodo = "date '2026-12-01',date '2026-12-31'";
    const anteprima = async (ordine = "null") =>
      (
        await db.query<{ v: string; n: number }>(
          `select a->>'versione' v,(a->>'senzaPrezzo')::int n from public.appalto_sal_anteprima(auth.uid(),${ordine},${periodo}) a`,
        )
      ).rows[0];
    const crea = (v: string, ordine = "null") =>
      db.query(
        `select public.appalto_sal_crea_verificato(auth.uid(),${periodo},${ordine},null,$1)`,
        [v],
      );
    const multiple = (v: string) =>
      db.query(
        `select appalto_sal_crea_per_contratto(auth.uid(),${periodo},null,$1)`,
        [v],
      );
    const iniziale = await anteprima();
    await expect(multiple(iniziale.v)).rejects.toThrow(/cambiate/);
    await db.exec(`
      insert into appalto_contratti(id,committente_id,ritenuta_pct) values(md5('contratto')::uuid,auth.uid(),5);
      update orders set appalto_contratto_id=md5('contratto')::uuid where label in ('A','B');
    `);
    const mista = await anteprima();
    const firma = "appalto_sal_crea_per_contratto(uuid,date,date,text,text)";
    for (const schema of ["public","private"]) {
      expect((await db.query(`select has_function_privilege('anon','${schema}.${firma}','execute') anonimo,
        has_function_privilege('authenticated','${schema}.${firma}','execute') abilitato`)).rows)
        .toEqual([{anonimo:false, abilitato:true}]);
    }
    await db.exec("create or replace function get_effective_company_id() returns uuid language sql as 'select null::uuid'");
    await expect(multiple(mista.v)).rejects.toThrow(/Permessi/);
    await db.exec("create or replace function get_effective_company_id() returns uuid language sql as 'select auth.uid()'");
    await db.exec("update appalto_rendiconto_righe set prezzo_unitario=0 where label='C1'");
    await expect(multiple((await anteprima()).v)).rejects.toThrow(/prezzi/);
    await db.exec("update appalto_rendiconto_righe set prezzo_unitario=10 where label='C1'");
    await expect(multiple(iniziale.v)).rejects.toThrow(/cambiate/);
    await db.exec(
      `create or replace function utente_sola_lettura(uuid) returns boolean language sql as 'select true'`,
    );
    await expect(multiple(mista.v)).rejects.toThrow(/Permessi/);
    await db.exec(
      `create or replace function utente_sola_lettura(uuid) returns boolean language sql as 'select false'`,
    );
    await db.exec(`create function cambia_secondo() returns trigger language plpgsql as $$
      begin if new.label='C1' then new.importo:=1; end if; return new; end $$;
      create trigger cambia_secondo before update of sal_id on appalto_rendiconto_righe for each row execute function cambia_secondo();`);
    await expect(multiple(mista.v)).rejects.toThrow(/cambiate/);
    expect((await db.query("select id from appalto_sal")).rows).toHaveLength(0);
    await db.exec("drop trigger cambia_secondo on appalto_rendiconto_righe");
    await db.exec("begin");
    await multiple(mista.v);
    expect(
      (
        await db.query(
          "select numero,totale,netto,righe_contate from appalto_sal order by numero",
        )
      ).rows,
    ).toEqual([
      { numero: 1, totale: "350.70", netto: "333.16", righe_contate: 3 },
      { numero: 2, totale: "900.00", netto: "900.00", righe_contate: 1 },
    ]);
    await db.exec("rollback");
    await db.exec("update orders set appalto_contratto_id=null");
    const A = "md5('A')::uuid";
    const singola = await anteprima(A);
    await expect(crea(singola.v)).rejects.toThrow(/cambiate/);
    await db.exec(
      "update appalto_rendiconto_righe set quantita=2 where label='A1'",
    );
    await expect(crea(iniziale.v)).rejects.toThrow(/cambiate/);
    await db.exec(
      "update appalto_rendiconto_righe set prezzo_unitario=0,importo=0 where label in ('B1','C1')",
    );
    expect((await anteprima()).n).toBe(2);
    await expect(crea((await anteprima()).v)).rejects.toThrow(/prezzi/);
    await expect(
      db.exec(`select appalto_sal_crea(auth.uid(),${periodo})`),
    ).rejects.toThrow(/prezzi/);
    await db.exec(
      "update appalto_rendiconto_righe set prezzo_a_mano=true where prezzo_unitario=0",
    );
    expect((await anteprima()).n).toBe(0);
    // Simula un cambiamento tra la selezione della RPC e il suo UPDATE.
    await db.exec(`
      create function cambia() returns trigger language plpgsql as $$
      begin new.importo:=new.importo+1; return new; end $$;
      create trigger cambia before update of sal_id on appalto_rendiconto_righe for each row execute function cambia();
    `);
    await expect(crea((await anteprima()).v)).rejects.toThrow(/cambiate/);
    expect((await db.query("select id from appalto_sal")).rows).toHaveLength(0);
    expect(
      (
        await db.query(
          "select id from appalto_rendiconto_righe where sal_id is not null",
        )
      ).rows,
    ).toHaveLength(0);
    await db.exec("drop trigger cambia on appalto_rendiconto_righe");
    const versione = (await anteprima(A)).v;
    await crea(versione, A);
    await expect(crea(versione, A)).rejects.toThrow(/cambiate/);
    await crea((await anteprima()).v);
    expect(
      (
        await db.query(
          "select numero,totale,righe_contate from appalto_sal order by numero",
        )
      ).rows,
    ).toEqual([
      { numero: 1, totale: "150.30", righe_contate: 2 },
      { numero: 2, totale: "0.00", righe_contate: 2 },
    ]);
  } finally {
    await db.close();
  }
}, 30000);
