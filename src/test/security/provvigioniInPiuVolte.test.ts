import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { existsSync, readFileSync } from "node:fs";

// Prima di essere applicata una migrazione sta in migrations-pending, poi passa in migrations.
const leggi = (f: string) => readFileSync(["supabase/migrations", "supabase/migrations-pending"].map((c) => `${c}/${f}`).find(existsSync)!, "utf8");
const blocco = leggi("20300218090000_provvigione_pagata_non_si_cancella.sql");
const regole = leggi("20300218090200_provvigioni_quando_e_in_piu_volte.sql");
const id = (n: number) => `cc000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZIENDA, COMMESSA, VENDITORE, RIGA, ADMIN, ALTRA, ESTRANEO, VISTO] = [1, 2, 3, 4, 5, 6, 7, 8].map(id);

let db: PGlite;
const n = async (sql: string) => Number((await db.query<{ v: string }>(`select (${sql}) v`)).rows[0].v);
const come = async (utente: string, sql: string) => {
  await db.exec(`begin; set local eic.utente = '${utente}'; set local role authenticated`);
  try { const r = await db.query<Record<string, unknown>>(sql); await db.exec("commit"); return r.rows; }
  catch (e) { await db.exec("rollback"); throw e; }
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`create role authenticated; create role anon; create role service_role; create schema private; create schema auth;
    grant usage on schema private, auth to authenticated; create type public.app_role as enum ('company_admin','super_admin');
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('eic.utente', true), '')::uuid $$;
    create table public.utenti(id uuid, company_id uuid, ruolo text);
    create function public.get_user_company_id(u uuid) returns uuid language sql stable security definer as $$ select company_id from public.utenti where id = u $$;
    create function public.has_role(u uuid, r public.app_role) returns boolean language sql stable security definer as $$ select exists(select 1 from public.utenti where id = u and ruolo = r::text) $$;
    create function public.utente_e_cliente_esterno() returns boolean language sql as 'select false';
    create function public.commercial_ancestor_access(a uuid, r jsonb, x text) returns boolean language sql as 'select true';
    create function public.utente_bloccato() returns boolean language sql as 'select false';
    create function public.blocca_scrittura_sola_lettura() returns trigger language plpgsql as $$ begin if tg_op = 'DELETE' then return old; end if; return new; end $$;
    create function public.registra_azione_utente() returns trigger language plpgsql as $$ begin return null; end $$;
    create table public.companies(id uuid primary key);
    create table public.orders(id uuid primary key, company_id uuid references public.companies(id) on delete cascade, deleted_at timestamptz,
      current_status_id uuid, status text, fulfillment_status text, total_amount numeric, vat_rate numeric, financing_cost numeric);
    create table public.salespeople(id uuid primary key, company_id uuid references public.companies(id) on delete cascade);
    create table public.order_salespeople(id uuid primary key, order_id uuid references public.orders(id) on delete cascade,
      salesperson_id uuid references public.salespeople(id) on delete cascade, commission_type text default 'percentage_sold', commission_value numeric default 5,
      commission_amount numeric, deduction_amount numeric default 0, is_paid boolean default false, paid_date date, payment_expected_date date);
    alter table public.order_salespeople enable row level security;
    create policy tutto on public.order_salespeople for all to authenticated using (exists (select 1 from public.orders o where o.id = order_id and o.company_id = public.get_user_company_id(auth.uid())));
    create table public.incassi(order_id uuid, installment_id uuid, data date, importo numeric, tipo text);
    create function public.rate_incassi(p uuid) returns table(order_id uuid, installment_id uuid, data date, importo numeric) language sql security definer as $$ select order_id, installment_id, data, importo from public.incassi $$;
    create function public.rate_importi(p uuid) returns table(installment_id uuid, type text) language sql security definer as $$ select installment_id, tipo from public.incassi $$;
    create function public.commessa_varianti_approvate(p uuid) returns numeric language sql as 'select 0::numeric';
    create function public.commessa_aperta(a uuid, b uuid, c text, d text) returns boolean language sql as $$ select c not in ('completato', 'annullato') $$;
    create view public.v_ordine_esposizione with (security_invoker = true) as select o.id, (select sum(greatest(os.commission_amount - os.deduction_amount, 0))
      from public.order_salespeople os where os.order_id = o.id and os.is_paid) as uscite from public.orders o;
    create function private.office_visible_order(p uuid) returns boolean language sql as 'select true';
    create function private.office_order_rights(p uuid) returns jsonb language sql as $$ select '{"costs":true}'::jsonb $$;
    create table public.company_costs(id uuid, company_id uuid, order_id uuid, allocations jsonb);
    create table public.scadenze(id uuid, cost_id uuid);
    create table public.prima_nota_entries(company_id uuid, cost_id uuid, scadenza_id uuid, sal_sub_id uuid, entry_date date, direction text, amount numeric);
    create table public.sal_subappaltatori(id uuid, company_id uuid, order_id uuid, contratto_id uuid, subappaltatore_id uuid, data_pagamento date, stato text, pagato_registrato numeric, importo_netto numeric);
    create table public.order_employees(order_id uuid, is_paid boolean, paid_date date, total_cost numeric);
    ${leggi("20291223110000_commessa_date_pagamenti.sql")}
    create function private.generale_piano_pagamenti(p uuid) returns table(riga text, importo numeric) language sql security definer set search_path to '' as $$
      select 'provvigione:' || osp.id::text, osp.commission_amount - osp.deduction_amount
      from public.order_salespeople osp
     where osp.order_id = p and osp.is_paid $$;
    create function private.cestino_123(p uuid) returns boolean language plpgsql security definer as $$ declare o record; begin select * into o from public.orders where id = p;
      return exists(select 1 from public.order_salespeople where order_id=o.id and is_paid); end $$;
    create function private.previsione_456(p uuid) returns numeric language plpgsql as $$ declare a numeric; begin
      SELECT SUM(os.commission_amount) into a FROM order_salespeople os
      JOIN public.orders o ON o.id = os.order_id WHERE o.id = p and os.is_paid = false;
      return a + coalesce((SELECT SUM(os2.commission_amount) FROM order_salespeople os2 JOIN public.orders o3 ON o3.id = os2.order_id where false), 0); end $$;
    grant select, insert, update, delete on all tables in schema public to authenticated; grant execute on all functions in schema public, private to authenticated;
    insert into public.companies values ('${AZIENDA}'), ('${ALTRA}');
    insert into public.utenti values ('${ADMIN}', '${AZIENDA}', 'company_admin'), ('${VISTO}', '${AZIENDA}', 'staff'), ('${ESTRANEO}', '${ALTRA}', 'company_admin');`);
  for (let giro = 0; giro < 2; giro++) await db.exec(`begin; ${blocco} ${regole} commit;`);
}, 60_000);
afterAll(() => db?.close());
beforeEach(async () => {
  await db.exec(`delete from public.regole_provvigioni; delete from public.incassi; update public.orders set deleted_at = now(); delete from public.orders; delete from public.salespeople;
    insert into public.orders values ('${COMMESSA}', '${AZIENDA}', null, null, 'in_corso', null, 10000, 22, 0);
    insert into public.salespeople(id, company_id) values ('${VENDITORE}', '${AZIENDA}');`);
});
const assegna = (regola: string | null = null, resto = "") => db.exec(`insert into public.order_salespeople(id, order_id, salesperson_id, commission_amount, quando_si_paga)
  values ('${RIGA}', '${COMMESSA}', '${VENDITORE}', 500, ${regola ? `'${regola}'` : "null"}); ${resto}`);
const riga = async () => (await db.query<{ is_paid: boolean; g: string | null; q: string }>("select is_paid, paid_date::text g, quando_si_paga q from public.order_salespeople")).rows[0];
const paga = (importo: number, data = "2026-12-10", chi = ADMIN) =>
  come(chi, `insert into public.provvigioni_pagamenti(company_id, order_salesperson_id, importo, data) values ('${chi === ESTRANEO ? ALTRA : AZIENDA}', '${RIGA}', ${importo}, '${data}') returning id`);
const quota = async () => Number((await come(ADMIN, `select quota from public.provvigioni_maturate('${AZIENDA}', '${COMMESSA}')`))[0].quota);

describe("la regola", () => {
  it("senza scelte è quella di oggi; poi vale l'azienda, e sopra il venditore", async () => {
    await assegna(); expect((await riga()).q).toBe("contratto");
    await db.exec(`delete from public.order_salespeople; insert into public.regole_provvigioni values ('${AZIENDA}', 'incassi')`);
    await assegna(); expect((await riga()).q).toBe("incassi");
    await db.exec("delete from public.order_salespeople; update public.salespeople set quando_si_paga = 'fine_lavori'");
    await assegna(); expect((await riga()).q).toBe("fine_lavori");
  });
  it("cambiarla dopo non tocca le provvigioni già assegnate", async () => {
    await assegna(); await db.exec(`insert into public.regole_provvigioni values ('${AZIENDA}', 'saldo')`);
    expect((await riga()).q).toBe("contratto");
  });
  it("la scrive solo l'amministratore della sua azienda", async () => {
    const scrivi = (chi: string) => come(chi, `insert into public.regole_provvigioni values ('${AZIENDA}', 'saldo') returning company_id`);
    await expect(scrivi(VISTO)).rejects.toThrow(/row-level/); await expect(scrivi(ESTRANEO)).rejects.toThrow(/row-level/);
    await expect(scrivi(ADMIN)).resolves.toHaveLength(1);
    expect(await come(ESTRANEO, "select 1 from public.regole_provvigioni")).toHaveLength(0);
  });
});

describe("pagare in più volte", () => {
  it("si salda quando le quote coprono il netto, con la data dell'ultima", async () => {
    await assegna(); await paga(200);
    expect(await riga()).toMatchObject({ is_paid: false, g: null });
    await expect(paga(301)).rejects.toThrow(/supera quanto resta/);
    await paga(300, "2026-12-20");
    expect(await riga()).toMatchObject({ is_paid: true, g: "2026-12-20" });
    await expect(paga(1)).rejects.toThrow(/già pagata tutta/);
  });
  it("tolta una quota torna da pagare, e le altre restano", async () => {
    await assegna(); await paga(200); await paga(300);
    await come(ADMIN, "delete from public.provvigioni_pagamenti where importo = 300");
    expect((await riga()).is_paid).toBe(false); expect(await n("select sum(importo) from public.provvigioni_pagamenti")).toBe(200);
  });
  it("segnarla pagata tutta scrive il resto; annullare toglie tutto", async () => {
    await assegna(); await paga(200);
    await come(ADMIN, "update public.order_salespeople set is_paid = true, paid_date = '2026-12-22'");
    expect(await n("select sum(importo) from public.provvigioni_pagamenti")).toBe(500);
    await come(ADMIN, "update public.order_salespeople set is_paid = false, paid_date = null");
    expect(await n("select count(*) from public.provvigioni_pagamenti")).toBe(0);
  });
  it("la percentuale sull'incassato resta aperta finché il cliente non ha saldato", async () => {
    await assegna(null, "update public.order_salespeople set commission_type = 'percentage_collected'"); await paga(500);
    expect((await riga()).is_paid).toBe(false);
    await db.exec(`update public.order_salespeople set commission_amount = 610; insert into public.incassi values ('${COMMESSA}', gen_random_uuid(), '2026-12-01', 12200, 'saldo')`);
    await paga(110); expect((await riga()).is_paid).toBe(true);
  });
  it("corretta la data di una pagata in un colpo, la segue anche il pagamento", async () => {
    await assegna(); await paga(500); await come(ADMIN, "update public.order_salespeople set paid_date = '2026-11-30'");
    expect((await db.query<{ d: string }>("select data::text d from public.provvigioni_pagamenti")).rows[0].d).toBe("2026-11-30");
  });
  it("non paga chi non è amministratore, chi è di un'altra azienda, né nel futuro", async () => {
    await assegna();
    await expect(paga(10, "2026-12-10", VISTO)).rejects.toThrow(/row-level/);
    await expect(paga(10, "2026-12-10", ESTRANEO)).rejects.toThrow(/row-level/);
    await expect(paga(10, "2099-01-01")).rejects.toThrow(/futuro/);
    await paga(10); expect(await come(ESTRANEO, "select 1 from public.provvigioni_pagamenti")).toHaveLength(0);
  });
  it("con una quota versata non si cancella; il cestino sì", async () => {
    await assegna(); await paga(10);
    await expect(db.exec("delete from public.order_salespeople")).rejects.toThrow(/già stata pagata/);
    await db.exec("update public.orders set deleted_at = now(); delete from public.orders");
    expect(await n("select count(*) from public.provvigioni_pagamenti")).toBe(0);
  });
});

describe("la cassa conta quanto è uscito e quanto resta", () => {
  it("una quota alla sua data, il resto da pagare", async () => {
    await assegna(); await paga(200, "2026-11-10"); await paga(100, "2026-12-15");
    expect(await n("select uscite from public.v_ordine_esposizione")).toBe(300);
    expect((await come(ADMIN, "select uscite::int u from public.v_ordine_esposizione"))[0].u).toBe(300);
    expect(await n(`select count(distinct riga) from private.generale_piano_pagamenti('${COMMESSA}')`)).toBe(2);
    expect((await db.query<{ v: unknown }>(`select public.commessa_date_pagamenti('${COMMESSA}') v`)).rows[0].v).toEqual([
      { origine_tipo: "provvigione", origine_id: null, data: "2026-11-01", importo: 200 }, { origine_tipo: "provvigione", origine_id: null, data: "2026-12-01", importo: 100 }]);
    expect(await n(`private.previsione_456('${COMMESSA}')`)).toBe(200);
    expect(await n(`private.cestino_123('${COMMESSA}')::int`)).toBe(1);
  });
  it("una pagata prima di questa modifica vale intera alla sua data", async () => {
    await db.exec(`insert into public.order_salespeople(id, order_id, salesperson_id, commission_amount, deduction_amount, is_paid, paid_date) values ('${RIGA}', '${COMMESSA}', '${VENDITORE}', 500, 50, true, '2026-01-05')`);
    expect(await n("select uscite from public.v_ordine_esposizione")).toBe(450);
  });
});

describe("quanto è maturato", () => {
  const incassa = (lordo: number, tipo = "acconto") => db.exec(`insert into public.incassi values ('${COMMESSA}', gen_random_uuid(), '2026-12-01', ${lordo}, '${tipo}')`);
  it("in proporzione agli incassi, mai oltre il totale", async () => {
    await assegna("incassi"); expect(await quota()).toBe(0);
    await incassa(3660); expect(await quota()).toBeCloseTo(0.3);
    await incassa(20000); expect(await quota()).toBe(1);
  });
  it("la percentuale sull'incassato non si riduce due volte", async () => {
    await assegna("incassi", "update public.order_salespeople set commission_type = 'percentage_collected'");
    expect(await quota()).toBe(1);
  });
  it("a saldo solo quando il cliente ha pagato tutto, finanziaria compresa", async () => {
    await assegna("saldo"); await incassa(6100); expect(await quota()).toBe(0);
    await db.exec("update public.orders set financing_cost = 100"); await incassa(6000, "financing"); expect(await quota()).toBe(1);
  });
  it("a fine lavori quando la commessa è finita, non se è annullata", async () => {
    await assegna("fine_lavori"); expect(await quota()).toBe(0);
    await db.exec("update public.orders set status = 'annullato'"); expect(await quota()).toBe(0);
    await db.exec("update public.orders set status = 'completato'"); expect(await quota()).toBe(1);
  });
  it("un'altra azienda non riceve niente", async () => {
    await assegna("incassi");
    expect(await come(ESTRANEO, `select * from public.provvigioni_maturate('${AZIENDA}')`)).toHaveLength(0);
  });
});
