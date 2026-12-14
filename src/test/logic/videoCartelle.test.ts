import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { CARTELLA_SG, nellaCartella, trovaProtocollo } from "@/lib/fatturazione/cartellaRicevute";

it("distingue protocollo esatto, nome cantiere e fatture senza cartella", () => {
  expect(trovaProtocollo("sg 1", "SG1", "SG · Spese generali")).toBe(true);
  expect(trovaProtocollo("SG1", "SG10", "SG · Spese generali")).toBe(false);
  expect(trovaProtocollo("roMa", "Rm7", "Via Roma")).toBe(true);
  expect(trovaProtocollo("id:3", "Rm7", "id:3")).toBe(false);
  expect(nellaCartella({}, CARTELLA_SG)).toBe(false);
  expect(nellaCartella({ protocollo_spese_generali: true }, CARTELLA_SG)).toBe(true);
  expect(nellaCartella({ protocollo_commessa_id: "c" }, "c")).toBe(true);
});

it("filtra oltre 150 ripartizioni, figli, SG e fatture prima e dopo la registrazione senza doppioni", async () => {
  const db = new PGlite();
  const a = "a0000000-0000-4000-a000-000000000001";
  const b = "b0000000-0000-4000-a000-000000000002";
  const c = "c0000000-0000-4000-a000-000000000003";
  const d = "d0000000-0000-4000-a000-000000000004";
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create table orders(id uuid, company_id uuid, commessa_generale_id uuid, deleted_at timestamp);
      create table company_costs(id int,company_id uuid,order_id uuid,senza_fattura boolean,allocations jsonb);
      create table fatture_ricevute(id int,company_id uuid,company_cost_id int,protocollo_spese_generali boolean,protocollo_commessa_id uuid);
      create table scadenze(id int,company_id uuid,order_id uuid,cost_id int,fattura_ricevuta_id int);
      create function assert_company_access(uuid) returns void language plpgsql as $$
        begin if $1 <> '${a}' then raise insufficient_privilege; end if; end $$;
      create function scadenzario_fonti(uuid) returns setof scadenze language sql as $$select * from public.scadenze$$;
      insert into orders values ('${c}','${a}',null,null),('${d}','${a}','${c}',null);
      insert into company_costs select i,'${a}',null,true,'[{"order_id":"${d}"},{"order_id":"${c}"}]' from generate_series(1,151) i;
      insert into scadenze select i,'${a}',null,i,null from generate_series(1,151) i;
      insert into company_costs values (201,'${a}',null,true,'[]'),(202,'${a}',null,false,null),(203,'${a}',null,false,'{}'),(208,'${a}','${c}',false,null);
      insert into fatture_ricevute values (1,'${a}',202,true,null),(2,'${a}',null,true,null),(3,'${a}',null,false,'${c}'),(4,'${b}',203,true,null);
      insert into scadenze values (201,'${a}',null,201,null),(202,'${a}',null,202,1),(203,'${a}',null,203,null),
        (204,'${a}',null,null,2),(205,'${a}',null,null,3),(206,'${a}','${d}',null,null),(207,'${b}','${c}',null,2),(208,'${a}','${d}',208,null);
      grant select on all tables in schema public to authenticated;
    `);
    await db.exec(readFileSync("supabase/migrations/20291214010000_scadenzario_fonti_cartella.sql", "utf8"));
    const ids = async (azienda: string, cartella: string) =>
      (await db.query<{ id:number }>("select id from scadenzario_fonti_cartella($1,$2) order by id", [azienda, cartella])).rows.map(r => r.id);
    await db.exec("set role authenticated");
    expect(await ids(a, c)).toEqual([...Array.from({ length: 151 }, (_, i) => i + 1), 205, 206, 208]);
    expect(await ids(a, d)).not.toContain(208);
    expect(await ids(a, CARTELLA_SG)).toEqual([201, 202, 204]);
    await expect(ids(b, c)).rejects.toMatchObject({ code: "42501" });
    await db.exec("reset role; set role anon");
    await expect(ids(a, c)).rejects.toMatchObject({ code: "42501" });
  } finally { await db.close(); }
}, 30000);
