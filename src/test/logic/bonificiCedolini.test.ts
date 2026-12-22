// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const migration = (name:string) => readFileSync("supabase/migrations/"+name+".sql","utf8");
const banca = migration("20281028060040_riconciliazione_uscite_atomica");
const modifica = migration("20291214173501_pagamenti_cedolini_mastrini");
const azienda = "'20000000-0000-4000-8000-000000000001'";
const netti = [1100,1200,1300,1400,1500,1600,1700,1800];

it("bonifici sullo stesso debito del cedolino, con acconto, tentativi duplicati e verifica del conto", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema auth; create schema private; create role authenticated; create role anon;
      create function auth.uid() returns uuid language sql as $$select ${azienda}::uuid$$;
      create function auth.jwt() returns jsonb language sql as $$select '{"role":"authenticated"}'::jsonb$$;
      create function user_can_access_company(uuid) returns boolean language sql as $$select $1=${azienda}$$;
      create function puo_gestire_scadenze(uuid) returns boolean language sql as $$select public.user_can_access_company($1)$$;
      create function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
      create function assert_company_access(uuid) returns void language plpgsql as $$begin if not user_can_access_company($1) then raise exception 'negato'; end if; end$$;
      create table employees(id uuid,first_name text,last_name text);
      create table hr_cedolini(id uuid primary key default gen_random_uuid(),company_id uuid,employee_id uuid,
        stato text,netto numeric,data_pagamento date,anno int,mese int);
      create table scadenze(id uuid primary key default gen_random_uuid(),company_id uuid,tipo text,description text,
        amount numeric,due_date date,status text,is_auto_generated boolean,auto_source text,notes text,paid_amount numeric default 0,
        paid_date date,direction text default 'uscita',supplier_id uuid,invoice_id uuid,order_id uuid,order_item_id uuid,
        cost_id uuid,payment_method text,prima_nota_entry_id uuid,updated_at timestamptz);
      create table bank_transactions(id uuid primary key default gen_random_uuid(),company_id uuid,amount numeric,booking_date date default current_date,
        transaction_type text default 'debit',currency text default 'EUR',linked_invoice_id uuid,linked_cost_id uuid,linked_scadenza_id uuid,
        linked_installment_id uuid,reconciliation_status text,reconciled_at timestamptz);
      create table bank_reconciliations(company_id uuid,transaction_id uuid,scadenza_id uuid,matched_amount numeric,match_type text,
        match_score int,matched_by uuid,notes text,unmatched_at timestamptz);
      create table prima_nota_entries(id uuid primary key default gen_random_uuid(),company_id uuid,direction text,category text,description text,
        amount numeric,entry_date date,payment_method text,supplier_id uuid,invoice_id uuid,order_id uuid,scadenza_id uuid,order_item_id uuid,
        account_label text,is_auto boolean,auto_source text,notes text,created_by uuid,cost_id uuid,payment_request_id uuid,payment_payload jsonb,
        bank_transaction_id uuid,unique(company_id,payment_request_id));
      create function giorno_lavorativo_successivo(date) returns date language sql as $$select $1$$;
      ${migration("20290901150000_stipendi_scadenza_per_cedolino")}
      ${migration("20291213101000_hr_stipendi_acconti")}
      ${banca.slice(banca.indexOf("create or replace function public.riconcilia_uscita_scadenza"),banca.indexOf("create or replace function public.scollega_uscita_scadenza"))}
      ${banca.slice(banca.indexOf("CREATE OR REPLACE FUNCTION public.mark_scadenza_paid_con_richiesta"))}
      insert into hr_cedolini(company_id,employee_id,stato,netto,anno,mese)
        select ${azienda},gen_random_uuid(),'emesso',n,2026,9 from unnest(array[${netti}]) n;
    `);
    const invia = async (netto:number, importo:number) => {
      const {rows:[{id}]} = await db.query<{id:string}>(`insert into bank_transactions(company_id,amount) values (${azienda},$1) returning id`,[-importo]);
      const conferma = () => db.query("select riconcilia_uscita_scadenza($1,(select id from scadenze where amount=$2)) esito",[id,netto]);
      await conferma();
      expect((await conferma()).rows).toEqual([{esito:{gia_registrato:true}}]);
    };
    await invia(netti[0],300);
    expect((await db.query("select stato from hr_cedolini where netto=$1",[netti[0]])).rows[0]).toEqual({stato:"emesso"});
    await expect(invia(netti[0],netti[0])).rejects.toThrow(/superiore/);
    await invia(netti[0],netti[0]-300);
    for(const n of netti.slice(1)) await invia(n,n);
    expect((await db.query("select count(*)::int n from hr_cedolini where stato='pagato'")).rows[0]).toEqual({n:8});
    expect((await db.query("select count(*)::int n,sum(amount)::int totale from prima_nota_entries where category='costo'")).rows[0])
      .toEqual({n:9,totale:netti.reduce((s,n)=>s+n)});
    // Esegue il ramo originale di selezione del conto prima e dopo la migrazione.
    const ramo = readFileSync("src/test/fixtures/bancaQuote/commercial_raw_rpc_1159044.sql","utf8")
      .split("\n").find(x=>x.includes("WHEN v_cedolini AND lower(coalesce(r.category"))!;
    const firme = ["public.contabilita_genera_da_documenti"];
    const crea = (firma:string) => db.exec(`create function ${firma}(p_company uuid,p_anno int,p_solo uuid) returns text language plpgsql as $$
      declare r record; k jsonb := '{"13.30":"conto"}'; v_cedolini boolean:=true;
      begin select pn.* into r from prima_nota_entries pn where id=p_solo;
      return case ${ramo} else 'generico' end; end$$;`);
    await crea(firme[0]);
    // Le copie private portano nel nome l'OID della pubblica, che cambia da database a database.
    const {oid} = (await db.query<{oid:number}>("select 'public.contabilita_genera_da_documenti(uuid,int,uuid)'::regprocedure::oid::int oid")).rows[0];
    firme.push(`private.commercial_raw_rpc_${oid}`,`private.commercial_rls_rpc_${oid}`,"private.fattura_conto_generale_genera");
    for(const firma of firme.slice(1)) await crea(firma);
    const conti = async (firma:string) => (await db.query(`select ${firma}(${azienda},2026,id) conto, count(*)::int n from prima_nota_entries group by 1`)).rows;
    expect(await conti(firme[0])).toEqual([{conto:"generico",n:9}]);
    await db.exec(modifica);
    await db.exec(modifica);
    for(const firma of firme) expect(await conti(firma)).toEqual([{conto:"13.30",n:9}]);
    await db.exec("update hr_cedolini set company_id=gen_random_uuid()");
    expect(await conti(firme[0])).toEqual([{conto:"generico",n:9}]);
  } finally { await db.close(); }
},30000);

it("applica la migrazione alla funzione contabile completa e conserva gli altri rami", async () => {
  const db = new PGlite();
  try {
    const originale = readFileSync("src/test/fixtures/bancaQuote/commercial_raw_rpc_1159044.sql","utf8");
    await db.exec("create table contabilita_scritture(id uuid);");
    await db.exec(originale);
    await db.exec(modifica);
    await db.exec(modifica);
    const { rows } = await db.query<{prosrc:string}>("select prosrc from pg_proc where proname='contabilita_genera_da_documenti'");
    const ramo = modifica.split("$new$")[1];
    expect(rows[0].prosrc.split(ramo)).toHaveLength(2);
    expect(rows[0].prosrc.replace(ramo,"")).toEqual(originale.split("$function$")[1]);
  } finally { await db.close(); }
},30000);
