// @vitest-environment node
import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { abbina, costiMese } from "@/lib/paghe/controlloStipendi";
import { mastrino } from "@/lib/contabilita/mastrini";
import { isFinancialQuery } from "@/lib/orders/financialRefresh";
const paga: import("@/lib/paghe/controlloStipendi").Paga = {
  id: "p",
  employee_id: "e",
  netto: 1200,
  lordo: 1800,
  contributi_datore: 200,
  ore_lavorate: 100,
  scadenza_id: null,
  stato: "emesso",
};
const m: import("@/lib/paghe/controlloStipendi").Movimento = {
  id: "m",
  booking_date: "2026-10-10",
  amount: -1200,
  description: "Stipendio settembre 2026",
  reference: null,
  creditor_name: "Mario Rossi",
  counterparty_name: null,
};
const check = (
  mov = [m],
  paghe = [paga],
  occ: string[] = [],
  gest: string[] = [],
) =>
  abbina(
    paghe,
    new Map([["e", "Rossi Mario"]]),
    mov,
    new Set(occ),
    new Set(gest),
    2026,
    9,
  )[0].unico;
it("richiede corrispondenza univoca, scarta riuso e parziali", () => {
  expect(check()).toEqual(m);
  for (const description of [
    "Stipendio ottobre 2026",
    "Stipendio settembre 2025",
    "Acconto stipendio settembre 2026",
    "Rimborso",
  ])
    expect(check([{ ...m, description }])).toBeNull();
  expect(check([{ ...m, amount: -1199 }])).toBeNull();
  expect(check([{ ...m, creditor_name: "Roberto Rossi" }])).toBeNull();
  expect(check([m, { ...m, id: "m2" }])).toBeNull();
  expect(check([m], [paga, { ...paga, id: "p2" }])).toBeNull();
  expect(check([m], [paga], ["m"])).toBeNull();
  expect(check([m], [paga], [], ["p"])).toBeNull();
});
it("controlla le ore su due commesse e non somma due volte il costo", () => {
  const r = {
    order_id: "a",
    data_lavoro: "2026-09-10",
    costo_manodopera: 150,
    presenze_registrate: [{ employee_id: "e", ore: 8 }],
  };
  const rs = [r, { ...r, order_id: "b" }];
  expect(costiMese([paga], rs).lavori[0][1]).toMatchObject({
    registrato: 15000,
    stimato: 16000,
  });
  expect(costiMese([{ ...paga, ore_lavorate: 12 }], rs).eccessi).toBe(1);
  expect(costiMese([{ ...paga, ore_lavorate: null }], rs).senzaOre).toBe(1);
  expect(costiMese([paga], [r, r]).ripetute).toBe(1);
  expect(costiMese([paga], [...rs, ...rs]).impossibili).toBe(1);
});
it("mastrino dopo storno e sostituzione, refresh contabilità e paghe", () => {
  const scritture = [-10459, 10459, -11659].map(
    (n, i): import("@/lib/contabilita/libroGiornale").Scrittura => ({
      id: String(i),
      esercizio: 2026,
      numero: 379 + i,
      data_registrazione: "2026-09-30",
      causale: "Paghe",
      descrizione: null,
      documento_numero: null,
      documento_data: null,
      origine: i === 1 ? "storno" : "cedolini",
      storno_di: i === 1 ? "0" : null,
      contabilita_righe: [
        {
          riga: 1,
          conto_id: "13.30",
          dare: Math.max(n, 0),
          avere: Math.max(-n, 0),
          descrizione: null,
        },
      ],
    }),
  );
  expect(mastrino(scritture, "13.30").saldo).toBe(-11659);
  for (const k of [
    "contabilita-generale",
    "stipendi-mese",
    "order-labor-cedolini",
  ])
    expect(isFinancialQuery([k])).toBe(true);
});
it("riscontri su database isolato con accesso aziendale e pagamento parziale", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema private;create schema auth;create role authenticated;create role anon;
 create function auth.uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000001'::uuid$$;
 create function e_amministratore_di(uuid) returns boolean language sql as $$select $1=auth.uid()$$;
 create function contabilita_puo_scrivere(uuid) returns boolean language sql as $$select true$$;
 create function private.bank_operativa_access(uuid,boolean) returns boolean language sql as $$select true$$;
 create table hr_cedolini(id int,company_id uuid,anno int,mese int,stato text,scadenza_id int);
 create table bank_transactions(id int,company_id uuid,booking_date date,amount numeric,status text,currency text,reconciliation_status text,cassa_voce_id int,proposta_rifiutata_at date,linked_scadenza_id int);
 create table bank_transaction_contexts(transaction_id int,company_id uuid,removed_at date,target_id int,kind text);
 create table prima_nota_entries(bank_transaction_id int,company_id uuid,cedolino_id int,scadenza_id int);
 create table scadenze(id int,company_id uuid,paid_amount numeric,status text);
 insert into hr_cedolini values(1,auth.uid(),2026,9,'emesso',2);
 insert into scadenze values(2,auth.uid(),50,'parziale');
 insert into bank_transactions values(4,auth.uid(),'2026-10-10',-1200,'booked','EUR','pending',null,null,null);
 insert into bank_transaction_contexts values(4,auth.uid(),null,7,'commessa');`);
    await db.exec(
      readFileSync(
        "supabase/migrations/20291218080000_paghe_riscontri.sql",
        "utf8",
      ),
    );
    expect(
      (await db.query("select paghe_riscontri(auth.uid(),2026,9) a")).rows[0],
    ).toEqual({ a: { occupati: [4], gestiti: [1] } });
    await expect(
      db.query("select paghe_riscontri(gen_random_uuid(),2026,9)"),
    ).rejects.toThrow("Accesso negato");
  } finally {
    await db.close();
  }
}, 30000);

it("non propone il mese doppio o il beneficiario in conflitto con la causale", () => {
  expect(
    check([{ ...m, description: "Stipendio agosto e settembre 2026" }]),
  ).toBeNull();
  expect(
    check([
      {
        ...m,
        description: "Stipendio settembre 2026 Mario Rossi",
        creditor_name: "Luigi Verdi",
      },
    ]),
  ).toBeNull();
});
it.each([30, 40, 50, 100, 200])(
  "ripartisce il mese di %i persone fino al centesimo",
  (n) => {
    const paghe = Array.from({ length: n }, (_, i) => ({
      ...paga,
      id: "c" + i,
      employee_id: "e" + i,
      lordo: 2000,
      contributi_datore: 500.09,
      ore_lavorate: 160,
    }));
    const rapporti = paghe.flatMap((p) =>
      Array.from({ length: 20 }, (_, i) => ({
        order_id: "o" + (i % 4),
        data_lavoro: "2026-09-" + (i + 1),
        presenze_registrate: [{ employee_id: p.employee_id, ore: 8 }],
        costo_manodopera: 125,
      })),
    );
    const totale = costiMese(paghe, rapporti);
    expect(totale.lavori.reduce((sum, [, l]) => sum + l.stimato, 0)).toEqual(
      n * 250009,
    );
    expect(costiMese(paghe, rapporti.slice(20)).scoperti).toEqual([
      { id: "e0", ore: 160 },
    ]);
    const duplicato = costiMese(paghe, [...rapporti, rapporti[0]]);
    expect(duplicato.ripetute).toBe(1);
    const isolato = costiMese(paghe, [
      ...rapporti.slice(0, 20),
      rapporti[0],
      { ...rapporti[20], order_id: "altro" },
    ]);
    expect(isolato.lavori.find(([id]) => id === "altro")?.[1].anomalia).toBe(
      false,
    );
  },
);
