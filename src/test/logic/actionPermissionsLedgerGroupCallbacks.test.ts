import { beforeAll, afterAll, describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ledgerTestDatabase, type LedgerTestDatabase } from "../fixtures/authorizationLedgerTestDatabase";
import { authorizationLedgerGroupCallbacksFixture } from "../fixtures/authorizationLedgerGroupCallbacks";
import { AUTH_COMPANY_A as A, AUTH_STAFF as U } from "../fixtures/authorizationDatabase";
let db: LedgerTestDatabase;
const q = (sql: string, args: unknown[] = []) => db.query<Record<string, unknown>>(sql, args);
const value = async (sql: string, args: unknown[] = []) => Object.values((await q(sql, args)).rows[0])[0];
const G = "ff480000-0000-4000-8000-000000000001", P = "ff480000-0000-4000-8000-000000000002", I = "ff480000-0000-4000-8000-000000000003", T = "ff480000-0000-4000-8000-000000000004", R = "ff480000-0000-4000-8000-000000000005";
const actor = async () => {
  await db.exec("RESET ROLE");await q("SELECT set_config('request.jwt.claim.sub',$1,true)", [U]);await db.exec("SET LOCAL ROLE authenticated");
};
const policy = async (legacy = false) => {
  await db.exec("RESET ROLE");
  await q("UPDATE private.authorization_actions SET binding_ready=true,scope_options=ARRAY['legacy','company'] WHERE action_id LIKE 'can_view_prima_nota.%'");
  await q("UPDATE public.staff_permissions SET can_view_prima_nota=$3,action_permissions=$4::jsonb WHERE user_id=$1 AND company_id=$2", [U, A, legacy,
    JSON.stringify({ version: 1, actions: { "can_view_prima_nota.1": { decision: "allow", scope: "company" }, "can_view_prima_nota.2": { decision: "allow", scope: "company" }, "can_view_prima_nota.4": { decision: "allow", scope: "company" }, "can_view_prima_nota.3": { decision: "deny", scope: "company" }, "can_view_prima_nota.5": { decision: "deny", scope: "company" } } })]);
  await actor();
};
const run = (fn: () => Promise<void>) => async () => {
  await db.exec("RESET ROLE;BEGIN");try { await fn(); } finally { await db.exec("ROLLBACK;RESET ROLE"); }
};
const rejected = async (sql: string, args: unknown[] = []) => {
  await db.exec("SAVEPOINT denied");try { await expect(q(sql, args)).rejects.toMatchObject({ code: "42501" }); }
  finally { await db.exec("ROLLBACK TO denied;RELEASE denied"); }
};
const bankGroup = async () => {
  await db.exec(`INSERT INTO public.prima_nota_gruppi(id,company_id,direction,entry_date,importo,descrizione) VALUES('${G}','${A}','entrata','2026-01-03',25,'Bank group');
INSERT INTO public.bank_transactions(id,company_id,amount) VALUES('${T}','${A}',25);
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,direction,entry_date,amount,description,bank_transaction_id) VALUES('${P}','${A}','${G}','entrata','2026-01-03',25,'Bank proof','${T}');
INSERT INTO public.bank_reconciliations(id,company_id,transaction_id,prima_nota_id,matched_amount,ripartita) VALUES('${R}','${A}','${T}','${P}',25,true);`);
};
const capability = async () => await value("SELECT public.authorization_ledger_group_reversal_access($1::uuid[])", [`{${G}}`]) as Record<string, { allowed: boolean; source?: string }>;
beforeAll(async () => { db = await ledgerTestDatabase(authorizationLedgerGroupCallbacksFixture(), "callbacks"); }, 30_000);
afterAll(async () => { await db?.close(); });
describe("PN group reversal keeps source financial callbacks", () => {
  it("loads the canonical deadline seed through native generated direction instead of writing it", run(async () => {
    const chain = readFileSync("scripts/fixtures/action-permissions-ledger-groups-chain.sql", "utf8");
    const start = chain.indexOf("INSERT INTO public.scadenze(");
    await db.exec(chain.slice(start, chain.indexOf(";", start) + 1));
    expect((await q("SELECT tipo,direction FROM public.scadenze WHERE id='af240000-0000-4000-a000-000000000022'")).rows).toEqual([{ tipo: "pagamento_fornitore", direction: "uscita" }]);
  }));
  it("creates and reverses an invoice split with the current invoice-payment bridge and balance triggers", run(async () => {
    await db.exec(`INSERT INTO public.invoices(id,company_id,invoice_number,client_company_name,total,paid_amount,external_provider,status) VALUES('${I}','${A}','XML-1','Synthetic client',100,0,'xml_import','issued');`);
    await policy();
    const receipt = await value("SELECT public.authorization_ledger_split($1,$2,$3,$4)", [A, JSON.stringify({ direction: "entrata", data: "2026-01-03", importo: 25, descrizione: "Invoice split", account_label: "cassa" }), JSON.stringify([{ tipo: "invoice", id: I, importo: 25 }]), G]) as { gruppo_id: string };
    expect(await value("SELECT paid_amount FROM public.invoices WHERE id=$1", [I])).toBe("25.00");
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE invoice_id=$1", [I])).toBe(1);
    expect(await value("SELECT public.authorization_ledger_reverse_group($1,'Invoice payment reversed')", [receipt.gruppo_id])).toBe(1);
    expect(await value("SELECT paid_amount FROM public.invoices WHERE id=$1", [I])).toBe("0");
    expect(await value("SELECT count(*)::int FROM public.invoice_payments WHERE invoice_id=$1", [I])).toBe(0);
  }));
  it("requires native bank authority before unlinking a proof, without partially cancelling its group", run(async () => {
    await bankGroup(); await policy(true);
    expect((await capability())[G]).toEqual({ allowed: false, source: "bank" });
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Bank denied')", [G]);
    expect(await value("SELECT unmatched_at IS NULL FROM public.bank_reconciliations WHERE id=$1", [R])).toBe(true);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE id=$1", [P])).toBe(1);
  }));
  it("unlinks the bank proof through the native bank command before removing every PN quota", run(async () => {
    await bankGroup();
    await q("UPDATE public.staff_permissions SET can_view_tesoreria=true,can_reconcile_bank_transactions=true WHERE user_id=$1 AND company_id=$2", [U, A]);
    await policy(true);
    expect((await capability())[G]).toEqual({ allowed: true });
    expect(await value("SELECT public.authorization_ledger_reverse_group($1,'Bank proof reversed')", [G])).toBe(1);
    expect(await value("SELECT unmatched_at IS NOT NULL FROM public.bank_reconciliations WHERE id=$1", [R])).toBe(true);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE id=$1", [P])).toBe(0);
  }));
  it("rolls back a completed native bank callback if a later source step fails", run(async () => {
    await bankGroup();
    await q("UPDATE public.staff_permissions SET can_view_tesoreria=true,can_reconcile_bank_transactions=true WHERE user_id=$1 AND company_id=$2", [U, A]);
    await db.exec(`CREATE OR REPLACE FUNCTION public.prima_nota_elimina_registrazione(p_id uuid,p_versione timestamptz) RETURNS jsonb LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'Source revoked after bank unlink' USING ERRCODE='42501';END$$;`);
    await policy(true);
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Late callback denial')", [G]);
    expect(await value("SELECT unmatched_at IS NULL FROM public.bank_reconciliations WHERE id=$1", [R])).toBe(true);
    expect(await value("SELECT bank_transaction_id FROM public.prima_nota_entries WHERE id=$1", [P])).toBe(T);
    expect(await value("SELECT annullato_il IS NULL FROM public.prima_nota_gruppi WHERE id=$1", [G])).toBe(true);
  }));
  it("does not present a staff PN grant as payroll write authority", run(async () => {
    await bankGroup();
    await db.exec(`UPDATE public.prima_nota_entries SET bank_transaction_id=NULL,cedolino_id='${I}' WHERE id='${P}';`);
    await policy();
    expect((await capability())[G]).toEqual({ allowed: false, source: "payroll" });
    await rejected("SELECT public.authorization_ledger_reverse_group($1,'Payroll denied')", [G]);
    expect(await value("SELECT count(*)::int FROM public.prima_nota_entries WHERE id=$1", [P])).toBe(1);
  }));
  it("reverses a cost payment with the native cost total/synchronization and reopens its deadline and installment", run(async () => {
    await db.exec(`INSERT INTO public.prima_nota_gruppi(id,company_id,direction,entry_date,importo,descrizione) VALUES('${G}','${A}','uscita','2026-01-03',25,'Cost group');
INSERT INTO public.company_costs(id,company_id,name,amount,vat_rate,is_paid) VALUES('${I}','${A}','Native cost',25,0,true);
INSERT INTO public.prima_nota_entries(id,company_id,gruppo_id,cost_id,direction,entry_date,amount,description,is_auto,auto_source) VALUES('${P}','${A}','${G}','${I}','uscita','2026-01-03',25,'Cost payment',true,'company_cost_payment');
INSERT INTO public.scadenze(id,company_id,cost_id,tipo,amount,paid_amount,status,due_date,paid_date) VALUES('${T}','${A}','${I}','costo_aziendale',25,25,'pagata','2026-01-03','2026-01-03');
INSERT INTO public.rate_fornitori(id,company_id,company_cost_id,stato,importo,pagata_il) VALUES('${R}','${A}','${I}','pagata',25,'2026-01-03');`);
    await q("UPDATE public.staff_permissions SET can_view_costs=true WHERE user_id=$1 AND company_id=$2", [U, A]);
    await policy();
    expect(await value("SELECT public.authorization_ledger_reverse_group($1,'Native cost reversed')", [G])).toBe(1);
    expect((await q("SELECT is_paid,paid_date FROM public.company_costs WHERE id=$1", [I])).rows).toEqual([{ is_paid: false, paid_date: null }]);
    expect((await q("SELECT paid_amount,status,paid_date FROM public.scadenze WHERE id=$1", [T])).rows).toEqual([{ paid_amount: "0", status: "da_pagare", paid_date: null }]);
    expect((await q("SELECT stato,pagata_il FROM public.rate_fornitori WHERE id=$1", [R])).rows).toEqual([{ stato: "da_pagare", pagata_il: null }]);
  }));
});
