/** Pagamenti doppi e costi senza conto, provati su PostgreSQL vero (PGlite). */
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [az, admin] = [id(1), id(3)];
const file = (nome: string) => readFile(`supabase/migrations/${nome}`, "utf8");

describe("contabilità: pagamenti doppi e costi", () => {
  const db = new PGlite();
  const f = "src/test/fixtures/bancaQuote/";
  const [fattura, costo, movimento] = [10, 11, 12].map(id);
  const q = async <T,>(sql: string) => (await db.query<T>(sql)).rows;
  const genera = async () => {
    const [r] = await q<{ v: { errori: string[] } }>(`select contabilita_genera_da_documenti('${az}',2026,null) v`);
    expect(r.v.errori).toEqual([]);
  };
  const vive = () => q<{ origine: string }>(`select origine from contabilita_scritture s where storno_di is null and origine in ('pagamento','prima_nota')
     and not exists(select 1 from contabilita_scritture t where t.storno_di=s.id) order by 1`);
  /** Pagamento e movimento già registrati, poi il movimento si collega al costo della fattura: due uscite vive. */
  const doppio = async (importo: number) => {
    await db.exec(`truncate companies, bank_reconciliations, fatture_ricevute, company_costs, prima_nota_entries, contabilita_scritture, contabilita_righe, contabilita_conti cascade;
      select set_config('test.company','${az}',false), set_config('test.user','${admin}',false), set_config('test.readonly','false',false), set_config('test.role','authenticated',false);
      insert into companies(id) values('${az}');
      insert into fatture_ricevute(id,company_id,numero_fattura,data_fattura,totale_documento,netto_a_pagare,ritenuta_importo,tipo_documento,stato,pagata_il,cedente_ragione_sociale)
        values('${fattura}','${az}','F-1','2026-01-01',100,100,0,'TD01','contabilizzata','2026-02-01','Fornitore');`);
    for (const [i, c] of ["05.01", "20.01", "13.10", "05.10", "13.04", "06.01", "30.01", "13.12", "30.40"].entries())
      await db.exec(`insert into contabilita_conti(id,company_id,codice,codice_standard,descrizione,natura,movimentabile,attivo) values('${id(100 + i)}','${az}','${c}','${c}','${c}','${c === "06.01" ? "attivo" : c.startsWith("30") ? "costo" : "passivo"}',true,true)`);
    await db.exec(`select contabilita_inserisci_scrittura('${az}','2026-01-01','Fattura ricevuta','Fornitore','F-1','2026-01-01',
      '[{"conto_id":"${id(106)}","dare":100},{"conto_id":"${id(104)}","avere":100}]','fattura_ricevuta','${fattura}',null)`);
    await genera();
    await db.exec(`insert into prima_nota_entries(id,company_id,direction,amount,entry_date,category) values('${movimento}','${az}','uscita',${importo},'2026-02-01','fornitore')`);
    await genera();
    expect(await vive()).toHaveLength(2);
    await db.exec(`insert into company_costs(id,company_id) values('${costo}','${az}'); update fatture_ricevute set company_cost_id='${costo}'; update prima_nota_entries set cost_id='${costo}'`);
  };
  beforeAll(async () => {
    for (const n of ["schema", "support", "commercial_raw_rpc_1129314", "commercial_raw_rpc_1186187", "commercial_raw_rpc_1159044", "fornitore_registra_quota_banca", "fornitore_scollega_quota_banca", "tes_classifica"]) await db.exec(await readFile(`${f}${n}.sql`, "utf8"));
    await db.exec(await readFile("supabase/migrations/20290810100000_banca_prove_multiple_e_quote_contabili.sql", "utf8"));
    await db.exec(await readFile("supabase/migrations/20290901230000_contabilita_conto_da_categoria_parole_intere.sql", "utf8"));
    // In produzione il corpo sta in due copie e un involucro lo chiama: qui si riproduce.
    await db.exec(`do $x$ declare d text := pg_get_functiondef('public.contabilita_genera_da_documenti(uuid,integer,uuid)'::regprocedure); begin
        execute replace(d,'public.contabilita_genera_da_documenti(','private.commercial_raw_rpc_1159044(');
        execute replace(d,'public.contabilita_genera_da_documenti(','private.commercial_rls_rpc_1159044(');
        create table if not exists private.commercial_rpc_versions(signature text primary key, implementation text, original_definition text);
        insert into private.commercial_rpc_versions values('contabilita_genera_da_documenti(uuid,integer,uuid)','conditional_invoker',d); end $x$;
      create or replace function public.contabilita_genera_da_documenti(p_company uuid, p_anno integer, p_solo uuid default null) returns jsonb language sql as $$ select private.commercial_raw_rpc_1159044(p_company,p_anno,p_solo) $$;`);
  }, 60000);
  afterAll(() => db.close());

  it("prima della correzione il pagamento resta due volte", async () => {
    await doppio(100);
    await genera();
    expect(await vive()).toEqual([{ origine: "pagamento" }, { origine: "prima_nota" }]);
  });
  it("i doppioni già presenti restano, e si stornano solo svuotando l'elenco", async () => {
    await db.exec(await file("20291230120100_contabilita_pagamenti_doppi_nuovi.sql"));
    await db.exec(await file("20291230120100_contabilita_pagamenti_doppi_nuovi.sql")); // si può rilanciare
    await genera();
    expect(await vive()).toHaveLength(2);
    await db.exec("delete from private.contabilita_doppi_sospesi");
    await genera();
    expect(await vive()).toEqual([{ origine: "prima_nota" }]);
  });
  it("un doppione nuovo si corregge da solo, una volta sola", async () => {
    await db.exec("truncate private.contabilita_doppi_sospesi");
    await doppio(100);
    await genera();
    expect(await vive()).toEqual([{ origine: "prima_nota" }]);
    const prima = await q("select count(*)::int n from contabilita_scritture");
    await genera();
    expect(await q("select count(*)::int n from contabilita_scritture")).toEqual(prima);
    expect(await q("select sum(dare)=sum(avere) ok from contabilita_righe")).toEqual([{ ok: true }]);
  });
  it("un importo diverso non si tocca", async () => {
    await doppio(40);
    await genera();
    expect(await vive()).toHaveLength(2);
  });
  it("le tre copie della funzione restano uguali", async () => {
    const [r] = await q<{ n: number }>(`select count(*)::int n from (select prosrc t from pg_proc where proname in ('commercial_raw_rpc_1159044','commercial_rls_rpc_1159044')
      union all select original_definition from private.commercial_rpc_versions) x where t like '%contabilita_doppi_sospesi%'`);
    expect(r.n).toBe(3);
  });

  it("elenca i costi senza conto per fornitore, e solo quelli", async () => {
    await db.exec(`truncate companies, fatture_ricevute, company_costs, contabilita_scritture, contabilita_righe, contabilita_conti cascade;
      alter table fatture_ricevute add column if not exists conto_generale_id uuid;
      create or replace function contabilita_puo_leggere(uuid) returns boolean language sql stable as $$select coalesce(current_setting('test.legge',true),'si')='si'$$;`);
    await db.exec(await file("20291230120200_contabilita_costi_senza_conto.sql"));
    for (const [i, c] of ["30.01", "13.04", "30.06"].entries())
      await db.exec(`insert into contabilita_conti(id,company_id,codice,codice_standard,descrizione,natura,movimentabile,attivo) values('${id(100 + i)}','${az}','${c}','${c}','${c}','costo',true,true)`);
    const riga = async (n: number, nome: string, categoria: string | null, importo: number, conto = 100, scelto = false, segno = 1) => {
      await db.exec(`insert into fatture_ricevute(id,company_id,data_fattura,cedente_ragione_sociale,cedente_piva,categoria_ai,conto_generale_id)
          values('${id(n)}','${az}','2026-01-${n}','${nome}','${nome}',${categoria ? `'${categoria}'` : "null"},${scelto ? `'${id(100)}'` : "null"});
        insert into contabilita_scritture(id,company_id,esercizio,numero,data_registrazione,causale,origine,origine_id) values('${id(n + 200)}','${az}',2026,${n},'2026-01-${n}','x','fattura_ricevuta','${id(n)}');
        insert into contabilita_righe(id,company_id,scrittura_id,riga,conto_id,dare,avere) values(gen_random_uuid(),'${az}','${id(n + 200)}',1,'${id(conto)}',${segno > 0 ? importo : 0},${segno > 0 ? 0 : importo}),
            (gen_random_uuid(),'${az}','${id(n + 200)}',2,'${id(101)}',${segno > 0 ? 0 : importo},${segno > 0 ? importo : 0});`);
    };
    await riga(10, "Alfa", null, 100);
    await riga(11, "Alfa", null, 30, 100, false, -1); // nota di credito
    await riga(12, "Beta", "mezzi", 500);
    await riga(13, "Gamma", "materiali_edili", 900); // categoria giusta per 30.01
    await riga(14, "Delta", null, 700, 100, true); // conto scelto da una persona
    await riga(15, "Epsilon", "noleggio", 800, 102);
    const [r] = await q<{ v: { fatture: number; importo: number; fornitori: Array<{ nome: string; fatture: number; importo: number; fattura_id: string; categorie: string[] }> } }>(`select contabilita_costi_senza_conto('${az}',2026) v`);
    expect(r.v).toMatchObject({ fatture: 3, importo: 570 });
    expect(r.v.fornitori).toEqual([
      { nome: "Beta", fatture: 1, importo: 500, fattura_id: id(12), categorie: ["mezzi"], collegato: false },
      { nome: "Alfa", fatture: 2, importo: 70, fattura_id: id(11), categorie: [], collegato: false },
    ]);
    await db.exec("select set_config('test.legge','no',false)");
    await expect(q(`select contabilita_costi_senza_conto('${az}',2026)`)).rejects.toThrow(/Accesso negato/);
  });
});
