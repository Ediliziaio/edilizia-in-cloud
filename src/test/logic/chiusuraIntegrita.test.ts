import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { pagatoInPrimaNota } from "@/lib/contabilita/registroF24";

it("saldi alla data, copertura, esclusione dei pendenti e storno indipendente dalle note", async () => {
  const db = new PGlite(), c = "'11111111-1111-4111-8111-111111111111'";
  const f = readFileSync("supabase/migrations/20300115094000_f24_acconto_iva_e_correzioni.sql", "utf8");
  const patch = readFileSync("scripts/chiusura-mese/integrita.sql", "utf8");
  try {
    await db.exec(
      `create schema private;create schema auth;create role anon;create role authenticated;create role service_role;
create function auth.uid() returns uuid language sql as $$select ${c}::uuid$$;
create function auth.role() returns text language sql as $$select 'authenticated'::text$$;
create function public.contabilita_puo_leggere(uuid) returns boolean language sql as $$select true$$;
create function private.contabilita_anno_partenza(uuid,date) returns int language sql as $$select 2025$$;
create table contabilita_righe(dare numeric,avere numeric,conto_id int,scrittura_id int);
create table contabilita_conti(id int,natura text,voce_cee text);
create table contabilita_scritture(id int,company_id uuid,data_registrazione date,esercizio int);
create table bank_accounts(id uuid,company_id uuid,display_name text,account_name text,iban text,is_manual boolean,opening_balance numeric,current_balance numeric,is_active boolean,created_at timestamptz,balance_updated_at timestamptz,currency text);
create table bank_transactions(company_id uuid,account_id uuid,booking_date date,amount numeric,status text,reconciliation_status text,chiuso_senza_documento text);
insert into contabilita_righe values(10000,0,1,1);
insert into contabilita_conti values(1,'attivo','C.IV.1');
insert into contabilita_scritture values(1,${c},'2025-03-01',2025);
insert into bank_accounts values(${c},${c},'Lab',null,null,false,10000,12000,true,'2025-01-01','2025-04-02','EUR');
insert into bank_transactions values(${c},${c},'2025-04-01',2000,'booked','reconciled',null);
create table f24_entries(id uuid primary key,company_id uuid,stato text,note text,data_pagamento date,updated_at timestamptz);
create table prima_nota_entries(id uuid primary key,company_id uuid,direction text,entry_date date,f24_id uuid,reversal_of uuid);
${f.slice(f.indexOf("CREATE OR REPLACE FUNCTION private.f24_pagato_in_prima_nota"), f.indexOf("DO $permessi$"))}
${f.slice(f.indexOf("DROP TRIGGER IF EXISTS f24_segue_prima_nota_scritta"))}
${patch}
${patch}`,
    );
    const saldo = async () =>
      (await db.query<{ saldo: unknown }>(
        `select public.contabilita_quadratura_banca(${c},'2025-03-31') as saldo`,
      )).rows[0].saldo;
    expect(await saldo()).toMatchObject({ banca: null, differenza: null, completa: false });
    await db.exec(
      `insert into private.saldi_documentati values(${c},${c},'2025-03-31','EUR',10000,'estratto',${c});update bank_accounts set is_active=false`,
    );
    expect(await saldo()).toMatchObject({ banca: 10000, differenza: 0 });
    await db.exec(
      `truncate private.saldi_documentati;update bank_accounts set is_active=true,is_manual=true;insert into bank_transactions values (${c},${c},'2025-03-29',300,'pending','pending',null)`,
    );
    expect(await saldo()).toMatchObject({ banca: 10000, differenza: 0 });
    await db.exec(`insert into f24_entries(id,company_id,stato) values(${c},${c},'da_pagare');
insert into prima_nota_entries values(${c},${c},'uscita','2025-01-16',${c},null);
update f24_entries set note='testo modificato';`);
    const stato = async () => (await db.query("select * from f24_entries")).rows[0];
    expect(await stato()).toMatchObject({ stato: "pagato", origine_prima_nota: c.slice(1, -1) });
    expect(pagatoInPrimaNota({ stato: "pagato", origine_prima_nota: c, note: "testo modificato" })).toBe(true);
    await db.exec(
      `insert into prima_nota_entries values(gen_random_uuid(),${c},'entrata','2025-01-17',null,${c});`,
    );
    expect(await stato()).toMatchObject({
      stato: "da_pagare",
      origine_prima_nota: null,
      note: expect.stringContaining("testo modificato"),
    });
    await db.exec(`truncate prima_nota_entries;update f24_entries set stato='pagato',note='quietanza';
insert into prima_nota_entries values(${c},${c},'uscita','2025-01-16',${c},null);delete from prima_nota_entries;`);
    expect(await stato()).toMatchObject({ stato: "pagato", note: "quietanza" });
  } finally {
    await db.close();
  }
}, 90000);
