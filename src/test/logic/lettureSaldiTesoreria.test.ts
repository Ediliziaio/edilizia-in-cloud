// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (file: string) => readFileSync(file, "utf8");
const fixture = (file: string) => read("src/test/fixtures/bancaQuote/" + file + ".sql");
const patch = read("supabase/migrations/20291215230200_letture_saldi_tesoreria.sql");
const segnati = read("supabase/migrations/20291215170102_pagamenti_lettura_coperture.sql");
const setup = `
  create function puo_vedere_costi(uuid,uuid) returns boolean language sql as $$select true$$;
  create function private.bank_target(uuid,text,uuid) returns jsonb language sql as $$select null::jsonb$$;
  create table private.fattura_ledger_eventi(id uuid,company_id uuid,fattura_id uuid,sorgente text,tipo text,storna_evento_id uuid);
  create table private.fattura_ledger_quote(evento_id uuid,ordine_id uuid);
  create table private.fattura_commessa_ripartizioni(company_id uuid,fattura_id uuid);
  create table private.bank_adjustment_payments(prima_nota_id uuid,company_id uuid);
  create table public.fattura_ordine(fattura_id uuid,company_id uuid,ordine_id uuid);
  create table bank_transaction_contexts(transaction_id uuid,company_id uuid,removed_at timestamptz,created_at timestamptz,id uuid,kind text,target_id uuid,amount numeric,note text);
  create view bank_transactions_operativi as select * from bank_transactions;
  create view bank_accounts_operativi as select * from bank_accounts;
  create function private.tes_nome_conto(uuid,uuid) returns text language sql as $$select 'Conto'$$;
  create function utente_bloccato() returns boolean language sql as $$select false$$;
  create function utente_e_cliente_esterno() returns boolean language sql as $$select false$$;
  create function get_my_company_id() returns uuid language sql as $$select current_setting('test.company')::uuid$$;
  create function puo_vedere_documenti_fornitore() returns boolean language sql as $$select true$$;
  create function user_can_read_accountant_company(uuid) returns boolean language sql as $$select false$$;
  create function e_super_admin_dentro(uuid) returns boolean language sql as $$select false$$;
  create function public.anticipi_compensazioni_costo(uuid,uuid,date) returns table(data date,importo numeric) language sql as $$select null::date,0::numeric where false$$;
  select set_config('test.company',md5('azienda'),false),set_config('test.user',md5('utente'),false);
  insert into company_costs(id,company_id,name,amount,is_paid)
    select md5('c'||i)::uuid,get_my_company_id(),'Costo '||i,150,true from generate_series(1,36) i;
  insert into fatture_ricevute(id,company_id,company_cost_id,numero_fattura,data_fattura,totale_documento,netto_a_pagare,tipo_documento,stato)
    select md5('f'||i)::uuid,get_my_company_id(),md5('c'||i)::uuid,'Test '||i,date '2026-03-01',150,150,'TD01','verificata' from generate_series(1,36) i;
  insert into rate_fornitori(id,company_id,company_cost_id,fattura_ricevuta_id,numero,importo,scadenza,stato)
    select md5('r'||i||'-'||j)::uuid,get_my_company_id(),md5('c'||i)::uuid,md5('f'||i)::uuid,j,50,current_date+j,
      case when i%3=0 or j=1 then 'pagata' else 'da_pagare' end from generate_series(1,35) i cross join generate_series(1,3) j;
  insert into prima_nota_entries(company_id,cost_id,amount,direction,entry_date)
    select get_my_company_id(),md5('c'||i)::uuid,i*5,'uscita',current_date from generate_series(1,36) i;
  insert into bank_transactions(id,company_id,amount,currency,transaction_type,status,booking_date,description,reconciliation_status)
    select md5('b'||i)::uuid,get_my_company_id(),-100,'EUR','debit','booked',current_date-i,'Test '||i,'pending' from generate_series(1,80) i;
  insert into bank_reconciliations(id,company_id,transaction_id,matched_amount,rata_fornitore_id,fattura_ricevuta_id,payment_source,unmatched_at)
    select gen_random_uuid(),get_my_company_id(),md5('b'||i)::uuid,25,
      case when i%2=0 then md5('r'||i||'-1')::uuid end,md5('f'||i)::uuid,'{"tipo":"quota_fornitore"}',
      case when i%4=0 then now() end from generate_series(1,10) i;
  update bank_transactions set linked_cost_id=md5('c1')::uuid where id=md5('b15')::uuid;
`;

it("conserva saldi, scoperti, candidati, filtri e totali anche fuori pagina", async () => {
  const db = new PGlite();
  try {
    await db.exec(fixture("schema"));
    await db.exec(fixture("support").split("\n").filter(l => !l.includes("function private.fornitore_residuo") && !l.includes("function private.fatture_ricevute_calcola")).join("\n"));
    const benchmark = process.env.BENCH_LETTURE === "1";
    await db.exec(benchmark ? setup.replaceAll("1,36)", "1,401)").replaceAll("1,35)", "1,400)").replace("1,80)", "1,800)") : setup);
    const rate = read("supabase/migrations/20290902092000_rate_prove_reversibili.sql");
    await db.exec(rate.slice(rate.indexOf("create or replace function private.rate_copertura_visibile"),rate.indexOf("revoke all on function private.fornitore_residuo_rata(")));
    await db.exec(read("supabase/migrations/20261215174025_eic_indici_copertura_rate.sql"));
    await db.exec(fixture("lettoriPrimaOttimizzazione"));
    if (!process.env.SENZA_STATISTICHE) await db.exec("analyze");
    await db.exec(fixture("lettoreSegnati"));
    const snapshot = async () => {
      const reads = [
        "select * from private.commercial_raw_rpc_1436620(get_my_company_id(),2026) order by id",
        ...["{}",'{"sort":"amount"}','{"search":"Test"}','{"linked":"yes"}','{"state":"work"}'].map(filter =>
          "select private.commercial_raw_rpc_1186180(get_my_company_id(),'"+filter+"',3,5) as pagina"),
        ...["","Test 2","25"].map(term =>
          "select private.commercial_raw_rpc_1186187(get_my_company_id(),md5('b17')::uuid,'"+term+"',false) as candidati"),
        ...['{"linked":"no"}','{"target":"abc"}','{"search":"100"}'].map(filter =>
          "select private.commercial_raw_rpc_1186180(get_my_company_id(),'"+filter+"',0,50) as pagina"),
        "select * from private.commercial_raw_rpc_1436582(get_my_company_id()) order by rata_id,fattura_id",
      ];
      const result: Record<string, unknown>[][] = [];
      const times: number[] = [];
      for (const sql of reads) {
        const start = performance.now();
        result.push((await db.query<Record<string, unknown>>(sql)).rows);
        times.push(Math.round(performance.now()-start));
      }
      if (benchmark) process.stdout.write("Durate locali in ms " + times.join(", ") + "\n");
      return result;
    };
    const before = await snapshot();
    expect(before[0]).toHaveLength(benchmark ? 401 : 36);
    expect(before[1][0]).toMatchObject({pagina:{count:benchmark ? 800 : 80}});
    expect(before[6][0].candidati).not.toHaveLength(0);
    expect(before[before.length-1].length).toBeGreaterThan(0);
    await db.exec("begin;"+patch+patch+segnati+segnati+"commit;");
    expect(await snapshot()).toEqual(before);
    expect((await db.query("select * from private.commercial_raw_rpc_1436582(md5('altra')::uuid)")).rows).toEqual([]);
    await db.exec("set test.readonly='true'");
    expect((await db.query("select * from private.commercial_raw_rpc_1436582(get_my_company_id())")).rows).toEqual([]);
    await expect(db.query("select * from private.commercial_raw_rpc_1436620(md5('altra')::uuid,2026)")).rejects.toThrow(/consultare/);
  } finally { await db.close(); }
}, 180000);
