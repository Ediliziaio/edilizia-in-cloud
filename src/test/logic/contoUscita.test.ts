// @vitest-environment node
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { expect, it } from "vitest";
import { risolviConto } from "@/lib/costi/contoUscita";

const conto = { id: "1", codice: "99", codice_standard: "40.02", descrizione: "Oneri" };
it("risolve un ruolo personalizzato senza inventare abbinamenti", () => {
  const altro = { ...conto, id: "2" };
  expect(risolviConto([conto], "spese_bancarie")).toBe(conto);
  expect(risolviConto([conto, altro], "commissioni bancarie")).toBeUndefined();
  expect(risolviConto([conto, altro], "Oneri")).toBeUndefined();
  expect(risolviConto([conto], "commissioni commerciali")).toBeUndefined();
  expect(risolviConto([conto], "spese bancarie", "disattivato")).toBeUndefined();
  expect(risolviConto([conto, altro], "Oneri", "2")).toBe(altro);
});

it("mantiene lo storico, valida il tenant e usa il conto scelto nella nuova scrittura", async () => {
  const db = new PGlite();
  const sql = readFileSync("supabase/migrations/20291214170500_uscite_conto_generale.sql", "utf8");
  const a = "00000000-0000-0000-0000-000000000001";
  const b = "00000000-0000-0000-0000-000000000002";
  try {
    await db.exec(`
      create schema private;
      create role anon;
      create role authenticated;
      create table companies(id uuid primary key, contabilita_generale_attiva boolean);
      create table contabilita_conti(id uuid primary key, company_id uuid, codice text, codice_standard text,
        descrizione text, attivo boolean, movimentabile boolean, natura text);
      create table company_costs(id int primary key, company_id uuid, senza_fattura boolean, category text, name text);
      insert into companies values ('${a}',true), ('${b}',true);
      insert into contabilita_conti values ('${a}','${a}','98','40.02','Oneri',true,true,'costo'),
        ('${b}','${b}','30.02',null,'Altro',true,true,'costo');
      insert into company_costs values(1,'${a}',true,'spese bancarie','A');
      create function contabilita_riga(text,text,numeric,text) returns text language sql as 'select $1';
      create function private.fattura_conto_generale_genera(p_company uuid,p_anno integer,p_solo uuid)
      returns text language plpgsql as $$
      declare r record; v_contro text; v_cedolini boolean:=false; k jsonb:='{"bank":"X"}';
        v_banca text:='bank'; v_righe text; tot numeric:=1;
      begin
        select c.category AS costo_categoria, c.name AS costo_nome, c.category, c.id cost_id,
          'uscita'::text direction, c.name description into r from company_costs c where c.id=2;
        if false then return null;
        ELSE
          v_contro := coalesce(r.costo_nome, r.description);
        end if;
        return v_righe;
      end $$;`);
    await db.exec(sql);
    await db.exec(sql);
    await db.exec(`insert into company_costs(id,company_id,senza_fattura,category) values
      (2,'${a}',true,'commissioni_bancarie'),(3,'${a}',false,'spese bancarie'),(4,'${a}',true,'commissioni commerciali')`);
    expect((await db.query("select conto_generale_id from company_costs order by id")).rows)
      .toEqual([null,a,null,null].map(conto_generale_id => ({ conto_generale_id })));
    await expect(db.exec(`update company_costs set conto_generale_id='${b}' where id=2`)).rejects.toThrow(/Conto di costo/);
    await db.exec(`update company_costs set conto_generale_id='${a}' where id=4`);
    expect((await db.query("select category from company_costs where id=4")).rows).toEqual([{category:"Oneri"}]);
    expect((await db.query(`select private.fattura_conto_generale_genera('${a}',2026,null) as r`)).rows).toEqual([{r:a+"X"}]);
    await db.exec("update contabilita_conti set attivo=false");
    await expect(db.exec(`update company_costs set conto_generale_id='${a}' where id=1`)).rejects.toThrow(/Conto di costo/);
  } finally { await db.close(); }
}, 60000);
