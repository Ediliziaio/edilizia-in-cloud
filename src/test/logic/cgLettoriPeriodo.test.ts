// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");
const migration = read("supabase/migrations/20291215170101_cg_costi_periodo_unica_lettura.sql");
const setup = `
create schema private;
create function public._cg_assert_lettura(uuid) returns void language sql as $$select$$;
create function private._cg_assert_lettura(uuid) returns void language sql as $$select$$;
create function private.fattura_collisioni_verifica_periodo(uuid,date,date) returns void language sql as $$select$$;
create function private.fattura_collisioni_verifica_lettura(uuid,text,date,date) returns void language sql as $$select$$;
create function private.cg_variazione_lavori_progressiva(uuid,int,int) returns numeric language sql as $$select 0$$;
create function private.cg_variazione_magazzino(uuid,date,date) returns numeric language sql as $$select 0$$;
create function private.cg_righe_da_contabilita(uuid,int,int,int) returns table(codice text,importo numeric) language sql as $$select '05'::text,2.50::numeric$$;
create function private.cg_cespite_ammortamento(numeric,numeric,int,date,numeric,int,date,date,date) returns numeric language sql as $$select 0$$;
alter table cespiti add column fondo_iniziale numeric, add column fondo_iniziale_anno int;
alter table invoices add column id uuid, add column invoice_number text,add column document_type text,add column total numeric,add column tax_amount numeric,add column paid_amount numeric,add column client_id uuid,add column client_company_name text,add column order_id uuid,add column deleted_at date;
create table documenti_fiscali(id uuid,company_id uuid,numero text,tipo text,stato text,sdi_stato text,data_emissione date,deleted_at date,imponibile_totale numeric,iva_totale numeric,totale_da_pagare numeric,totale_documento numeric,importo_pagato numeric,cliente_snapshot jsonb,ordine_id uuid);
create view private.cg_ricavi_classificati_fonti as select * from v_cg_ricavi_classificati;
alter table patrimonio_netto add column fondo_tfr numeric;
alter table cedolini add column employee_id uuid;
create table cg_tfr_movimenti(company_id uuid, importo numeric, annullato_il date,data date);
create table cg_tfr_destinazioni(company_id uuid,employee_id uuid,destinazione text,dal date);
create function private.cg_tfr_coefficiente_anno(int) returns table(coefficiente_pct numeric,stimato boolean) language sql as $$select 2.5::numeric,true$$;
insert into patrimonio_netto(company_id,esercizio,fondo_tfr) values(get_my_company_id(),2026,12345.21);
insert into v_cg_ricavi_classificati values(get_my_company_id(),2026,1,100000);
insert into invoices(company_id,issue_date,status,total) values(get_my_company_id(),'2026-01-03','sent',100000);
insert into cedolini(company_id,anno,mese,lordo,stato,contributi_datore) select get_my_company_id(),2026,i,1750.45,case when i=7 then 'bozza' else 'pagato' end,112.11 from generate_series(1,12) i;
insert into cg_classificazione_voci values(get_my_company_id(),'rettifica','costo_personale',true);
insert into ce_riclassificato_overrides values(get_my_company_id(),2026,null,'rettifica',-100.55);
insert into v_cg_costi_classificati values (md5('altra')::uuid,2026,1,'costo_personale',9000000),
 (get_my_company_id(),2025,3,null,10.05);
insert into v_cg_costi_classificati
 select get_my_company_id(),2026,1+i%12,(array['acquisti_materie','costo_personale',null,'costi_produttivi','costi_extra'])[1+i%5],(i%19-4)*0.111
 from generate_series(1,12000) i;
analyze v_cg_costi_classificati;
`;

it("mantiene tutte le voci CE per periodo e per lettore, anche con cedolini e rettifiche", async () => {
  const db = new PGlite();
  try {
    await db.exec(read("src/test/fixtures/cgReconciliation.sql") + setup);
    await db.exec(read("src/test/fixtures/cgLettoriPeriodo.sql"));
    const snapshot = async () => {
      const results = [];
      for (const kind of ["raw", "rls"]) {
        const fn = "private.commercial_" + kind + "_rpc_95023";
        await expect(db.query("select " + fn + "(md5('altra')::uuid,2026)")).rejects.toThrow(/negato/);
        for (const period of ["2026,1,12","2026,1,3","2026,3,7","2026,12,12","2025,1,12","2024,1,12"]) {
          const sql = "select " + fn + "(get_my_company_id()," + period + ") #- '{meta,generato_il}' as ce";
          const { rows } = await db.query<{ ce: { voci: unknown[] } }>(sql);
          expect(rows[0].ce.voci.length).toBeGreaterThan(10);
          results.push(rows[0].ce);
        }
      }
      const monthly = await db.query<{ mesi: unknown[] }>(
        "select private.commercial_raw_rpc_95177(get_my_company_id(),2026)->'mesi' as mesi",
      );
      expect(monthly.rows[0].mesi).toHaveLength(12);
      return { results, mesi: monthly.rows[0].mesi };
    };
    const start = performance.now();
    const before = await snapshot();
    const elapsed = performance.now()-start;
    await db.exec("begin;"+migration+migration+"commit;");
    const after = performance.now();
    expect(await snapshot()).toEqual(before);
    if (process.env.BENCH_CE) process.stdout.write("CE ms " + Math.round(elapsed) + " / " + Math.round(performance.now()-after) + "\n");
  } finally { await db.close(); }
}, 60000);
