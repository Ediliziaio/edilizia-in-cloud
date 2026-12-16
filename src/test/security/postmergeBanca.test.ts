import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";

const id = (n: number) =>
  "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
const company = id(1), tx = id(20);
const fixture = "src/test/fixtures/bancaQuote/";
type Voce = { key: string; titolo: string; cursore: unknown[] };
it.each([false, true])(
  "dispatcher %s, riprende la distinta oltre cento risultati senza cambiare permessi o perdere le parità",
  async (dispatcher) => {
    const db = new PGlite();
    try {
      for (const s of ["schema", "support", "commercial_raw_rpc_1186187"]) {
        await db.exec(await readFile(fixture + s + ".sql", "utf8"));
      }
      await db.exec(
        `select set_config('test.company','${company}',false),set_config('test.user','${
          id(3)
        }',false);
 insert into bank_transactions(id,company_id,amount,booking_date,transaction_type,status,currency)
 values('${tx}','${company}',-94198,'2026-11-02','debit','booked','EUR')`,
      );
      await db.exec(
        `insert into company_costs(id,company_id,name,amount) values('${
          id(30)
        }','${company}','Distinta',94198),('${
          id(31)
        }','${company}','Estranee',2000);
 insert into rate_fornitori(company_id,company_cost_id,numero,scadenza,importo,stato)
 select '${company}','${
          id(30)
        }',i,'2026-11-02',case when i<=8 then 2000 when i=86 then 1198 else 1000 end,'aperta' from generate_series(1,86)i;
 insert into rate_fornitori(company_id,company_cost_id,numero,scadenza,importo,stato)
 select '${company}','${
          id(31)
        }',i,'2026-10-01',1500,'aperta' from generate_series(1,100)i;`,
      );

      const prima = async () =>
        (await db.query<{ v: Voce[] }>(
          "select public.bank_candidati_movimento($1,$2,'',false) v",
          [company, tx],
        )).rows[0].v;
      const rate = (v: Voce[]) =>
        v.filter((c) => c.titolo.includes("Distinta")).length;
      expect(rate(await prima())).toBe(8);
      await db.exec(
        await readFile(
          "supabase/migrations/20290901700000_candidati_movimento_per_data.sql",
          "utf8",
        ),
      );
      if (dispatcher) {
        const { rows } = await db.query<{ def: string }>(
          "select pg_get_functiondef('public.bank_candidati_movimento(uuid,uuid,text,boolean)'::regprocedure) def",
        );
        const base = rows[0].def;
        for (const tipo of ["raw", "rls"]) {
          const corpo = base.replace("public.bank_candidati_movimento(", `private.commercial_${tipo}_rpc_987654(`);
          await db.exec(tipo === "raw" ? corpo : corpo.replace("SECURITY DEFINER", "SECURITY INVOKER"));
        }
        await db.exec(`create or replace function public.bank_candidati_movimento(
          p_company uuid, p_tx uuid, p_search text default '', p_existing boolean default false
        ) returns jsonb language plpgsql stable security invoker as $body$
        begin
          -- commercial_guard_rpc_987654 simulato
          if p_existing then
            return private.commercial_raw_rpc_987654(p_company,p_tx,p_search,p_existing);
          end if;
          return private.commercial_rls_rpc_987654(p_company,p_tx,p_search,p_existing);
        end $body$`);
      }
      const patch = await readFile(
        "supabase/migrations/20291213202000_candidati_banca_pagine.sql",
        "utf8",
      );
      await db.exec(patch);
      await db.exec(patch);
      const workspace = await readFile("supabase/migrations/20290316140000_bank_movimenti_workspace_ripartizioni.sql","utf8");
      const start = workspace.indexOf("CREATE OR REPLACE FUNCTION public.bank_movimenti_elenco(");
      await db.exec(workspace.slice(start, workspace.indexOf("END $$;", start) + 7));
      const ricerca = await readFile("supabase/migrations/20291216093000_banca_ricerca_importi.sql", "utf8");
      await db.exec(ricerca);
      await db.exec(ricerca);
      expect(rate(await prima())).toBe(86);
      await db.exec("update rate_fornitori set scadenza='2026-11-02'");
      const a = await prima();
      const pagina = async (c: string, after: unknown[], existing = false) =>
        (await db.query<{ v: Voce[] }>(
          "select public.bank_candidati_pagina($1,$2,'',$3,$4) v",
          [c, tx, existing, JSON.stringify(after)],
        )).rows[0].v;
      // Due letture nella stessa transazione non devono condividere il cursore.
      await db.exec("begin");
      const b = await pagina(company, a[99].cursore);
      expect(await prima()).toEqual(a);
      await db.exec("commit");
      expect(a).toHaveLength(100);
      expect(b).toHaveLength(86);
      expect(new Set([...a, ...b].map((x) => x.key)).size).toBe(186);
      expect(rate([...a, ...b])).toBe(86);
      expect(await prima()).toEqual(a);
      await expect(pagina(company, [])).rejects.toThrow(/Cursore/);
      await expect(pagina(id(2), a[99].cursore)).rejects.toThrow();
      await db.exec(
        `insert into prima_nota_entries(company_id,amount,direction,entry_date,description) select '${company}',1,'uscita','2026-10-01','Test' from generate_series(1,105)`,
      );
      const pagati = (await db.query<{ v: Voce[] }>(
        "select bank_candidati_movimento($1,$2,'',true) v",
        [company, tx],
      )).rows[0].v;
      expect(pagati).toHaveLength(100);
      expect(await pagina(company, pagati[99].cursore, true)).toHaveLength(5);
      await db.exec(`update rate_fornitori set importo=1234.50 where importo=1198;
        insert into prima_nota_entries(company_id,amount,direction,entry_date,description)
        values('${company}',1234.5,'uscita','2026-10-01','Saldo');`);
      const cerca = async (term: string, existing: boolean) => (await db.query<{v: Voce[]}>(
        "select bank_candidati_movimento($1,$2,$3,$4) v",[company,tx,term,existing])).rows[0].v;
      for (const existing of [false,true]) {
        for (const q of ["1.234,50","1234.50","1234,5","123450","€ 1 234,50","-1.234,50"]) {
          expect(await cerca(q,existing), q).toHaveLength(1);
        }
        expect(await cerca("1234,51",existing)).toHaveLength(0);
      }
      expect(await cerca("1.500",false)).toHaveLength(100);
      expect(await cerca("Saldo",true)).toHaveLength(1);
      expect(await cerca("Estranee",false)).toHaveLength(100);
    } finally {
      await db.close();
    }
  },
  60000,
);
