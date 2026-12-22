// @vitest-environment node
import { PGlite } from "@electric-sql/pglite";
import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { leggiDistinta, verificaDistinta } from "@/lib/paghe/distintaStipendi";
import type { Movimento } from "@/lib/paghe/controlloStipendi";
const csv =
  "Beneficiario;Importo;Periodo\nMario Rossi;1200,00;2026-09\nAnna Bianchi;899,99;2026-09";
it("periodo, importo e identità devono corrispondere", () => {
  const rows = leggiDistinta(csv, "2026-09");
  expect(() => leggiDistinta(csv, "2026-10")).toThrow();
  expect(() =>
    leggiDistinta(csv.replace("899,99", "899,991"), "2026-09"),
  ).toThrow();
  const candidati = rows.map(({ nome, cent }, i) => ({
    nome,
    disponibile: true,
    h: {
      id: String(i),
      employee_id: String(i),
      netto: cent / 100,
      stato: "emesso",
      scadenza_id: String(i),
      lordo: null as number | null,
      contributi_datore: null as number | null,
      ore_lavorate: null as number | null,
    },
  }));
  const m = [{ amount: -2099.99 } as Movimento];
  expect(verificaDistinta(rows, candidati, m).pronta).toBe(true);
  expect(verificaDistinta(rows, candidati, []).pronta).toBe(false);
  expect(verificaDistinta(rows, [...candidati, candidati[0]], m).pronta).toBe(
    false,
  );
  expect(
    verificaDistinta(rows, candidati, [{ amount: -2100 } as Movimento]).pronta,
  ).toBe(false);
  candidati[0].disponibile = false;
  expect(verificaDistinta(rows, candidati, m).pronta).toBe(false);
});
it("distinte atomiche da 30, 40, 50 persone, conflitti, permessi e nessun pagamento", async () => {
  const db = new PGlite();
  try {
    await db.exec(`
create schema auth;create schema private;create role anon;create role authenticated;
create function auth.uid() returns uuid language sql as $$select md5('azienda')::uuid$$;
create function public.utente_bloccato() returns boolean language sql as $$select false$$;
create function public.e_amministratore_di(uuid) returns boolean language sql as $$select $1=auth.uid()$$;
create function public.contabilita_puo_scrivere(uuid) returns boolean language sql as $$select true$$;
create function private.commercial_rpc_restricted(uuid,uuid[]) returns boolean language sql as $$select false$$;
create function private.bank_operativa_access(uuid,boolean) returns boolean language sql as $$select true$$;
create table bank_transactions(id uuid,company_id uuid,status text,reconciliation_status text,currency text,amount numeric,booking_date date,linked_scadenza_id uuid,linked_invoice_id uuid,linked_cost_id uuid,linked_installment_id uuid,reconciled_invoice_id uuid,chiuso_senza_documento text,operativita_revision int default 0,cassa_voce_id uuid,proposta_rifiutata_at date);
create table bank_transaction_contexts(company_id uuid,transaction_id uuid,kind text,target_id uuid,amount numeric,note text,created_by uuid,removed_at date);
create table bank_reconciliations(transaction_id uuid,unmatched_at date);
create table prima_nota_entries(company_id uuid,bank_transaction_id uuid,cedolino_id uuid,scadenza_id uuid);
create table hr_cedolini(id uuid,company_id uuid,employee_id uuid,anno int,mese int,netto numeric,stato text,scadenza_id uuid);
create table scadenze(id uuid,company_id uuid,amount numeric,paid_amount numeric,status text,due_date date);
`);
    for (const f of [
      "20291218080000_paghe_riscontri",
      "20291224135024_paghe_distinta_cumulativa",
    ])
      await db.exec(readFileSync("supabase/migrations/" + f + ".sql", "utf8"));
    for (const n of [30, 40, 50]) {
      await db.exec(`truncate hr_cedolini,scadenze,bank_transaction_contexts,bank_transactions;
insert into hr_cedolini select md5(i::text)::uuid,auth.uid(),md5(i::text)::uuid,2026,9,1200,'emesso',md5(i::text)::uuid from generate_series(1,${n}) i;
insert into scadenze select id,company_id,netto,0,'da_pagare','2026-10-10' from hr_cedolini;
insert into bank_transactions(id,company_id,status,reconciliation_status,currency,amount,booking_date) select md5(i::text)::uuid,auth.uid(),'booked','pending','EUR',-1200*${n},'2026-10-12' from generate_series(1,2) i;`);
      const sql = `select paghe_collega_distinta(auth.uid(),2026,9,md5('1')::uuid,jsonb_agg(jsonb_build_object('id',id,'persona',employee_id,'cent',120000))) n from hr_cedolini`;
      await expect(
        db.query(sql.replace("auth.uid()", "md5('altra')::uuid")),
      ).rejects.toThrow("Accesso negato");
      await expect(db.query(sql.replace("120000", "120001"))).rejects.toThrow();
      await db.exec(
        "update scadenze set paid_amount=1 where id=md5('1')::uuid",
      );
      await expect(db.query(sql)).rejects.toThrow();
      await db.exec("update scadenze set paid_amount=0");
      expect((await db.query(sql)).rows).toEqual([{ n }]);
      await expect(db.query(sql)).rejects.toThrow();
      await expect(db.query(sql.replace("'1'", "'2'"))).rejects.toThrow();
      expect(
        (
          await db.query(
            "select count(*)::int n,(select sum(paid_amount)::int from scadenze) pagato,(select count(*)::int from prima_nota_entries) scritture from bank_transaction_contexts",
          )
        ).rows,
      ).toEqual([{ n, pagato: 0, scritture: 0 }]);
    }
  } finally {
    await db.close();
  }
}, 45000);
