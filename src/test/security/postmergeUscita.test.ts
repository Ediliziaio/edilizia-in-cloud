import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import assert from "node:assert/strict";
it(
  "blocca il ripristino di valori superati e permette un annullamento invariato",
  async () => {
    const db = new PGlite();
    const id = (n: number) =>
      "00000000-0000-4000-8000-" + String(n).padStart(12, "0");
    const q = async (s: string) => (await db.query<Record<string, unknown>>(s)).rows[0];
    await db.exec(
      `create role anon;create role authenticated;create role service_role;
create schema private;create schema auth;
create function auth.uid() returns uuid language sql as $$select '${
        id(9)
      }'::uuid$$;
create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
create function public.puo_modificare_costo(uuid) returns boolean language sql as $$select true$$;
create table company_costs(id uuid primary key,company_id uuid,amount numeric,vat_rate numeric,senza_fattura boolean,annullato_il date,supplier_id uuid,documento_riferimento text,documento_data date,order_id uuid,notes text,allocations jsonb,purchase_order_id uuid,updated_at timestamptz);
create table fatture_ricevute(id uuid primary key,company_id uuid,stato text,tipo_documento text,purchase_order_id uuid,company_cost_id uuid,totale_documento numeric,numero_fattura text,data_fattura date,fornitore_id uuid,updated_at timestamptz);
insert into company_costs(id,company_id,amount,vat_rate,senza_fattura,notes) values('${
        id(1)
      }','${id(3)}',100,22,true,'prima');
insert into fatture_ricevute(id,company_id,stato,totale_documento) values('${
        id(2)
      }','${id(3)}','letta',122);`,
    );
    const m = readFileSync(
      "supabase/migrations/20290901900000_uscita_collega_fattura.sql",
      "utf8",
    );
    await db.exec(m);
    await db.exec(m);
    const fix = readFileSync(
      "supabase/migrations/20291213201000_tutela_scollegamento_uscita.sql",
      "utf8",
    );
    await db.exec(fix);
    await db.exec(fix);
    const link = () =>
      q(`select uscita_collega_fattura('${id(1)}','${id(2)}') v`);
    const unlink = () => q(`select uscita_scollega_fattura('${id(1)}') v`);
    await db.exec("update fatture_ricevute set totale_documento=205");
    await assert.rejects(link(), /IMPORTO_DIVERSO/);
    await db.exec("update fatture_ricevute set totale_documento=122");
    assert.equal(((await link()).v as Record<string, boolean>).collegata, true);
    assert.equal(
      ((await link()).v as Record<string, boolean>).gia_collegata,
      true,
    );
    assert.equal(
      ((await unlink()).v as { scollegata: boolean }).scollegata,
      true,
    );
    await link();
    await db.exec(
      `update company_costs set notes='dopo',order_id='${
        id(7)
      }';update fatture_ricevute set stato='successivo'`,
    );
    await expect(unlink()).rejects.toThrow(/modificati/);
    const a = await q(
      "select notes,order_id,stato from company_costs cross join fatture_ricevute",
    );
    assert.deepEqual(a, {
      notes: "dopo",
      order_id: id(7),
      stato: "successivo",
    });
    await db.close();
  },
  60000,
);
