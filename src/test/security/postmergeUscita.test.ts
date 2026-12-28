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
create table company_costs(id uuid primary key,company_id uuid,amount numeric,vat_rate numeric,senza_fattura boolean,annullato_il date,supplier_id uuid,documento_riferimento text,documento_data date,order_id uuid,notes text,allocations jsonb,purchase_order_id uuid,updated_at timestamptz,name text,is_paid boolean,paid_date date,due_date date,quota_magazzino numeric,annullato_dati jsonb);
create table fatture_ricevute(id uuid primary key,company_id uuid,stato text,tipo_documento text,purchase_order_id uuid,company_cost_id uuid,totale_documento numeric,numero_fattura text,data_fattura date,fornitore_id uuid,updated_at timestamptz,imponibile_totale numeric,iva_totale numeric,netto_a_pagare numeric,pagata_il date,pagamento_segnato_da uuid,pagamento_segnato_at timestamptz,cedente_ragione_sociale text);
create table rate_fornitori(id uuid primary key,company_cost_id uuid,stato text,pagata_il date);create table note_credito_storni(fattura_id uuid);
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

    // Pagata al netto della ritenuta: 12.000 + 2.640 di IVA − 1.380 = 13.260. Il costo è l'imponibile, non il bonifico.
    const nuova = readFileSync("supabase/migrations/20300131200000_uscita_prende_imponibile_fattura.sql", "utf8");
    await db.exec(nuova);
    await db.exec(nuova);
    await db.exec(`insert into company_costs(id,company_id,amount,vat_rate,senza_fattura,is_paid,paid_date) values('${id(11)}','${id(3)}',13260,0,true,true,'2026-12-10');
insert into fatture_ricevute(id,company_id,stato,numero_fattura,totale_documento,imponibile_totale,iva_totale,netto_a_pagare) values('${id(12)}','${id(3)}','letta','7',14640,12000,2640,13260),('${id(13)}','${id(3)}','letta','8',14640,12000,2640,14640);`);
    const stato = () => q(`select c.amount::float8 amount,c.vat_rate::float8 iva,c.is_paid,c.senza_fattura,f.stato,f.pagata_il::text from company_costs c, fatture_ricevute f where c.id='${id(11)}' and f.id='${id(12)}'`);
    const prima = await stato();
    await q(`select uscita_collega_fattura('${id(11)}','${id(12)}') v`);
    assert.deepEqual(await stato(), { amount: 12000, iva: 22, is_paid: true, senza_fattura: false, stato: "contabilizzata", pagata_il: "2026-12-10" });
    await q(`select uscita_scollega_fattura('${id(11)}') v`);
    assert.deepEqual(await stato(), prima);
    // Importi davvero diversi: serve la conferma, e l'importo dell'uscita non si tocca.
    await assert.rejects(q(`select uscita_collega_fattura('${id(11)}','${id(13)}') v`), /IMPORTO_DIVERSO/);
    await q(`select uscita_collega_fattura('${id(11)}','${id(13)}',true) v`);
    assert.equal((await stato()).amount, 13260);
    await db.close();
  },
  60000,
);
