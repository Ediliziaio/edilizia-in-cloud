// Rimanenze a una data, data di competenza, conta di un magazzino intero e lotti su una tabella sola
// (migrazioni 20300210…), provate sui corpi veri delle funzioni di inventario.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const C = id(1), U = id(2), W1 = id(3), W2 = id(4), Z1 = id(5), FAM = id(6), A = id(11), B = id(12), M = id(13);
const leggi = (f: string) => readFileSync(`supabase/migrations/${f}.sql`, "utf8");
const MIGRAZIONI = ["20300210090000_magazzino_valore_unico_alla_data", "20300210100000_magazzino_data_competenza", "20300210110000_magazzino_conta_deposito", "20300210120000_magazzino_lotti_tabella_unica"].map(leggi);
const corpi = readFileSync("src/test/fixtures/magazzino-inventario-native.sql", "utf8");

const schema = `
create role anon; create role authenticated; create role service_role; create schema auth; create schema private;
create type public.app_role as enum('super_admin','company_admin','company_staff');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
create function auth.role() returns text language sql stable as $$select 'authenticated'::text$$;
create table public.test_permessi(user_id uuid,permesso text);
create function public.get_my_company_id() returns uuid language sql stable as $$select '${C}'::uuid$$;
create function public.get_user_company_id(uuid) returns uuid language sql stable as $$select '${C}'::uuid$$;
create function public.has_role(uuid,public.app_role) returns boolean language sql stable as $$select false$$;
create function public.e_super_admin_dentro(uuid) returns boolean language sql stable as $$select false$$;
create function public.can_accountant_access_company(uuid,uuid) returns boolean language sql stable as $$select false$$;
create function public.has_permission_for_company(u uuid,p text,c uuid) returns boolean language sql stable as $$select c='${C}' and exists(select 1 from public.test_permessi t where t.user_id=u and t.permesso=p)$$;
create function public.contabilita_puo_leggere(c uuid) returns boolean language sql stable as $$select public.has_permission_for_company(auth.uid(),'can_view_prima_nota',c)$$;
create function private.vede_totali(c uuid,cosa text) returns boolean language sql stable as $$select public.has_permission_for_company(auth.uid(),'can_view_costs',c)$$;
create function private.authorization_magazzino_assert(uuid,text) returns void language sql as $$select$$;
create function private.authorization_magazzino_comando(text) returns void language sql as $$select$$;
create table public.companies(id uuid primary key);
create table public.warehouses(id uuid primary key,company_id uuid,name text,is_active boolean default true);
create table public.warehouse_assignments(warehouse_id uuid,user_id uuid,active boolean default true);
create table public.multi_company_access(user_id uuid,company_id uuid,status text,expires_at timestamptz,access_role text);
create table public.warehouse_sections(id uuid primary key,company_id uuid,warehouse_id uuid,name text);
create table public.article_families(id uuid primary key,company_id uuid,nome text);
create table public.suppliers(id uuid primary key,name text);
create table public.contabilita_esercizi(company_id uuid,anno int,chiuso_il timestamptz,stampato_fino_al date);
create table public.warehouse_stock(id uuid primary key default gen_random_uuid(),company_id uuid,warehouse_id uuid,name text,internal_code text,barcode text,quantity numeric,quantity_reserved numeric default 0,unit_cost numeric,unita_misura text default 'pz',tracking_mode text default 'quantity',section_id uuid,article_family_id uuid,prezzo_da_definire boolean default false,created_at timestamptz default now(),updated_at timestamptz);
create table public.stock_units(id uuid primary key default gen_random_uuid(),company_id uuid,stock_item_id uuid,serial_number text,status text default 'available',warehouse_id uuid,lotto_id uuid,purchase_price numeric,purchase_date date,updated_at timestamptz);
create table public.warehouse_movements(id uuid primary key default gen_random_uuid(),stock_item_id uuid references public.warehouse_stock(id) on delete cascade,movement_type text,quantity numeric,notes text,performed_by uuid,created_at timestamptz not null default now(),lot_number text,unit_cost numeric,company_id uuid,warehouse_id uuid,valorizza_medio boolean not null default true,medio_prima numeric);
create table public.warehouse_operation_requests(company_id uuid,request_id uuid,actor_id uuid,operation text,payload jsonb,response jsonb,primary key(company_id,request_id));
create table public.warehouse_inventory_counts_v3(id uuid primary key,company_id uuid,stock_item_id uuid,expected_quantity numeric,counted_quantity numeric,difference numeric generated always as (counted_quantity-expected_quantity) stored,snapshot jsonb,serial_numbers jsonb,adjustment_applied boolean default false,performed_by uuid,notes text,created_at timestamptz default now(),applied_at timestamptz);
create table public.ddt_ricezione(id uuid primary key,data_ricezione date);
create table public.ddt_consegne(id uuid primary key default gen_random_uuid(),ddt_id uuid,tipo text,movimento_id uuid);
create table public.warehouse_oda_scan_receipts_v3(id uuid primary key default gen_random_uuid(),receipt_date date,movimento_id uuid);
create table public.stock_lotti(id uuid primary key default gen_random_uuid(),company_id uuid,codice_lotto text not null,descrizione text not null,quantita numeric not null default 0,unita_misura text,data_scadenza date,fornitore text,note text,created_at timestamptz not null default now(),articolo text,stock_item_id uuid,supplier_id uuid,warehouse_id uuid);
create table public.warehouse_lot_batches(id uuid primary key default gen_random_uuid(),company_id uuid,stock_item_id uuid,lot_number text,quantity int,received_date date,expiry_date date,supplier_id uuid,unit_cost numeric,notes text);
create function private.cg_rimanenze_al(p_company uuid,p_rif date) returns numeric language sql as $$select 0::numeric$$;
create function private.cg_variazione_magazzino(p_company uuid,p_dal date,p_al date) returns numeric language sql as $$select 0::numeric$$;
${["warehouse_access_v2(c uuid,p text) returns void|public.warehouse_access_v2(c,p)", "warehouse_location_access_v3(c uuid,w uuid) returns void|public.warehouse_location_access_v3(c,w)"].map((x) => { const [f, g] = x.split("|"); return `create function private.${f} language plpgsql as $$begin perform ${g}; end$$;`; }).join("\n")}
create function private.warehouse_claim_v2(c uuid,r uuid,o text,p jsonb) returns jsonb language plpgsql as $$begin return public.warehouse_claim_v2(c,r,o,p); end$$;
create function private.warehouse_inventory_state_v3(s uuid) returns jsonb language plpgsql as $$begin return public.warehouse_inventory_state_v3(s); end$$;
set check_function_bodies=off;
`;

let base: PGlite, db: PGlite; // la base si prepara una volta, ogni prova lavora su una copia
const uno = async <T = unknown>(sql: string, p: unknown[] = []) => Object.values((await db.query(sql, p)).rows[0] as object)[0] as T;
const codice = async (run: () => Promise<unknown>) => { try { await run(); return "ok"; } catch (e) { return (e as { code?: string }).code ?? String(e); } };
const oggi = () => uno<string>("select (now() at time zone 'Europe/Rome')::date::text");
let D: string; // il «31 dicembre»: venti giorni fa, così la prova non dipende dal calendario
let n = 1000;
const richiesta = () => id(++n);
const ts = (g: number) => `(now() - interval '${g} days')`;
const articolo = (i: string, q: number, costo: number | null, extra = "") => db.exec(`insert into public.warehouse_stock(id,company_id,warehouse_id,name,internal_code,quantity,unit_cost,created_at${extra ? "," + extra.split("|")[0] : ""}) values('${i}','${C}','${W1}','Articolo ${i.slice(-2)}','A${i.slice(-2)}',${q},${costo},${ts(100)}${extra ? "," + extra.split("|")[1] : ""})`);
/** Un movimento come lo fanno i flussi veri: il trigger sposta il medio, poi cambia la giacenza. */
const muovi = async (i: string, tipo: "carico" | "scarico", q: number, giorniFa: number, costo: number | null = null, altro: Record<string, string> = {}) => {
  const k = Object.keys(altro);
  const m = await uno<string>(`insert into public.warehouse_movements(stock_item_id,company_id,warehouse_id,movement_type,quantity,unit_cost,created_at${k.map((x) => "," + x).join("")}) values('${i}','${C}','${W1}','${tipo}',${q},${costo},${ts(giorniFa)}${k.map((x) => `,'${altro[x]}'`).join("")}) returning id`);
  await db.exec(`update public.warehouse_stock set quantity=quantity+(${tipo === "carico" ? q : -q}) where id='${i}'`);
  return m;
};
const totali = async (data: string) => {
  const r = await uno<{ valore: number; righe: { id: string; quantita: number; costo: number; valore: number }[] }>("select public.magazzino_rimanenze_al($1,$2)", [C, data]);
  return {
    contabilita: Number((await uno<{ valore: number }>("select public.magazzino_valore_al($1,$2)", [C, data])).valore),
    gestione: Number(await uno("select private.cg_rimanenze_al($1,$2)", [C, data])),
    stampa: Number(r.valore), somma: Math.round(r.righe.reduce((s, x) => s + Number(x.valore), 0) * 100) / 100, righe: r.righe,
  };
};
const apri = (extra: Partial<Record<"section" | "family" | "data", string>> & { nascondi?: boolean } = {}) =>
  uno<{ id: string; ripresa: boolean }>("select public.magazzino_conta_apri($1,$2,$3,$4,$5,$6,false,$7)", [C, W1, extra.section ?? null, extra.family ?? null, extra.data ?? null, extra.nascondi ?? false, richiesta()]);
type Riga = { id: string; stock_item_id: string; impronta: string; stato: string; attesa: number | null; differenza: number | null; matricole_attese: string[] | null; data_applicabile: boolean | null; valore: number | null };
const lista = async (conta: string, riepilogo = false) => (await uno<{ righe: Riga[] }>("select public.magazzino_conta_leggi($1,$2)", [conta, riepilogo])).righe;
const conta = async (c: string, art: string, q: number, matricole: string[] | null = null) => {
  const r = (await lista(c)).find((x) => x.stock_item_id === art)!;
  return db.query("select public.magazzino_conta_salva($1,$2,$3,null,$4,$5)", [r.id, q, matricole ? JSON.stringify(matricole) : null, r.impronta, richiesta()]);
};
const applica = (c: string, parziale = false, req = richiesta()) => uno<{ rettifiche: number; contate: number }>("select public.magazzino_conta_applica($1,$2,$3)", [c, parziale, req]);
const giacenza = async (i: string) => Number(await uno("select quantity from public.warehouse_stock where id=$1", [i]));

beforeAll(async () => {
  base = db = new PGlite(); await db.waitReady;
  await db.exec(schema); await db.exec(corpi);
  await db.exec(`create trigger medio before insert on public.warehouse_movements for each row execute function public.magazzino_valorizza_medio();
   create function public.warehouse_inventory_apply_v3(p_audit_id uuid,p_request_id uuid) returns jsonb language plpgsql as $$begin
    if current_setting('test.path',true)='rls' then return private.commercial_rls_rpc_1242302($1,$2); end if; return private.commercial_raw_rpc_1242302($1,$2); end$$;`);
  // In produzione il numero dei gemelli è l'oid dello smistatore: qui lo si riproduce.
  await db.exec(`do $$declare o oid:=to_regprocedure('public.warehouse_inventory_apply_v3(uuid,uuid)'); k text; begin
    foreach k in array array['raw','rls'] loop execute format('alter function private.commercial_%s_rpc_1242302(uuid,uuid) rename to commercial_%s_rpc_%s',k,k,o); end loop;
    execute replace(pg_get_functiondef(o),'1242302',o::text); end$$;`);
  for (const m of MIGRAZIONI) await db.exec(m);
  await db.exec(`insert into public.companies values('${C}');
   insert into public.warehouses(id,company_id,name) values('${W1}','${C}','Sede'),('${W2}','${C}','Secondo');
   insert into public.warehouse_sections values('${Z1}','${C}','${W1}','Scaffale A');
   insert into public.article_families values('${FAM}','${C}','Viti');
   insert into public.test_permessi values('${U}','can_view_warehouse'),('${U}','can_edit_warehouse'),('${U}','can_view_costs'),('${U}','can_view_prima_nota');
   select set_config('test.uid','${U}',false);`);
  D = await uno<string>("select ((now() at time zone 'Europe/Rome')::date-20)::text");
}, 60_000);
beforeEach(async () => { db = await base.clone() as PGlite; await db.query("select set_config('test.uid',$1,false)", [U]); }, 60_000);
afterEach(async () => { await db.close(); });
afterAll(async () => { await base.close(); });

describe("rimanenze a una data: un calcolo solo", () => {
  it("contabilità, controllo di gestione e stampa coincidono anche con un acquisto più caro dopo la data", async () => {
    await articolo(A, 0, 0); await articolo(B, 0, 0); await articolo(M, 0, 0);
    await muovi(A, "carico", 10, 60, 10); await muovi(A, "carico", 10, 40, 20); await muovi(A, "scarico", 5, 30);
    await muovi(B, "carico", 3, 50, 3.333); await muovi(M, "carico", 4, 50);
    await muovi(A, "carico", 100, 5, 90); // l'acquisto di gennaio
    const t = await totali(D);
    expect(t.righe.map((r) => [r.id, Number(r.quantita), Number(r.costo), Number(r.valore)])).toEqual([[A, 15, 15, 225], [B, 3, 3.333, 10], [M, 4, 0, 0]]);
    expect([t.contabilita, t.gestione, t.stampa, t.somma]).toEqual([235, 235, 235, 235]);
    const o = await totali(await oggi());
    expect(o.contabilita).toBe(o.gestione); expect(o.stampa).toBe(o.gestione);
    expect(Number((await uno<{ kpi: { valore_totale: number } }>("select public.wh_get_valorizzazione($1,'media')", [C])).kpi.valore_totale)).toBe(o.gestione);
    expect(await uno("select (public.magazzino_rimanenze_al($1,$2)->>'senza_costo')::int", [C, D])).toBe(1);
  }, 60_000);

  it("un carico senza prezzo o che non fa media non sposta il costo di allora", async () => {
    await articolo(A, 0, 0);
    await muovi(A, "carico", 10, 60, 10); await muovi(A, "carico", 5, 50, 0); await muovi(A, "carico", 5, 45, 99, { valorizza_medio: "false" }); await muovi(A, "scarico", 1, 2);
    expect((await totali(D)).gestione).toBe(200);
  }, 60_000);

  it("chi non vede i costi li riceve vuoti; chi ha un solo deposito vede solo quello; senza permesso 42501", async () => {
    await articolo(A, 5, 10);
    await db.exec(`insert into public.warehouse_stock(company_id,warehouse_id,name,quantity,unit_cost) values('${C}','${W2}','Altro',1,7);
      delete from public.test_permessi where permesso in ('can_view_costs','can_view_prima_nota'); insert into public.warehouse_assignments values('${W1}','${U}',true);`);
    const r = await uno<Record<string, unknown>>("select public.magazzino_rimanenze_al($1,$2)", [C, await oggi()]);
    expect(r).toMatchObject({ articoli: 1, valore: null, senza_costo: null, costi_visibili: false, parziale: true });
    expect((r.righe as Record<string, unknown>[])[0]).toMatchObject({ id: A, costo: null, valore: null, senza_costo: null });
    expect(await codice(() => db.query("select public.magazzino_valore_al($1,$2)", [C, D]))).toBe("42501");
    await db.exec("delete from public.test_permessi");
    expect(await codice(() => db.query("select public.magazzino_rimanenze_al($1,$2)", [C, D]))).toBe("42501");
  }, 60_000);

  it("le funzioni nuove non sono aperte ad anon e il calcolo non è chiamabile dal browser", async () => {
    expect((await db.query(`select p.proname from pg_proc p join pg_namespace s on s.oid=p.pronamespace where (p.proname like 'magazzino_conta%' or p.proname like 'magazzino_conte%' or p.proname in ('magazzino_rimanenze_al','magazzino_valore_al','magazzino_giacenza_al','warehouse_inventory_count_v4','magazzino_lotti_residui','magazzino_data_rettifica')) and has_function_privilege('anon',p.oid,'execute')`)).rows).toEqual([]);
    expect(await uno("select has_function_privilege('authenticated','private.magazzino_giacenza_al(uuid,date)','execute')")).toBe(false);
    for (const t of ["magazzino_conte", "magazzino_conte_righe"]) expect(await uno(`select has_table_privilege('authenticated','public.${t}','select')`)).toBe(false);
  }, 60_000);

  it("rieseguire le migrazioni non cambia niente", async () => {
    await articolo(A, 5, 10);
    for (const m of MIGRAZIONI) await db.exec(m);
    expect((await totali(await oggi())).gestione).toBe(50);
  }, 120_000);
});

describe("data di competenza", () => {
  it("la bolla vale dal giorno di arrivo, senza toccare quelle vecchie; mai in un periodo chiuso, mai futura", async () => {
    await articolo(A, 0, 0);
    await db.exec(`insert into public.ddt_ricezione values('${id(50)}','${D}'),('${id(51)}','2001-01-01')`);
    const m = await muovi(A, "carico", 10, 0, 10);
    expect((await totali(D)).gestione).toBe(0);
    await db.exec(`insert into public.ddt_consegne(ddt_id,tipo,movimento_id) values('${id(50)}','ingresso','${m}')`);
    expect((await totali(D)).gestione).toBe(100);
    const vecchia = await muovi(A, "carico", 1, 0, 10);
    await db.exec(`insert into public.ddt_consegne(ddt_id,tipo,movimento_id) values('${id(51)}','ingresso','${vecchia}')`);
    expect(await uno("select data_competenza from public.warehouse_movements where id=$1", [vecchia])).toBeNull();
    const ordine = await muovi(A, "carico", 2, 0, 10);
    await db.exec(`insert into public.warehouse_oda_scan_receipts_v3(receipt_date,movimento_id) values('${D}','${ordine}')`);
    expect((await totali(D)).gestione).toBe(120);
    await db.exec(`insert into public.contabilita_esercizi values('${C}',extract(year from '${D}'::date)::int,null,'${D}')`);
    const dopo = await muovi(A, "carico", 4, 0, 10);
    await db.exec(`insert into public.ddt_consegne(ddt_id,tipo,movimento_id) values('${id(50)}','ingresso','${dopo}')`);
    expect((await totali(D)).gestione).toBe(120);
    expect(await codice(() => db.query("update public.warehouse_movements set data_competenza=$1 where id=$2", [D, dopo]))).toBe("42501");
    expect(await codice(() => db.query("update public.warehouse_movements set data_competenza=null where id=$1", [m]))).toBe("42501");
    expect(await codice(() => db.query("update public.warehouse_movements set data_competenza=current_date+5 where id=$1", [dopo]))).toBe("22023");
  }, 60_000);

  it.each(["raw", "rls"])("una conta di oggi corregge la data scelta, col costo di allora (corpo %s)", async (corpo) => {
    await db.exec(`select set_config('test.path','${corpo}',false)`);
    await articolo(A, 0, 0); await muovi(A, "carico", 10, 60, 10); await muovi(A, "carico", 10, 5, 30); // oggi: 20 a 20 €
    const c = await apri({ data: D }); await conta(c.id, A, 23);
    expect((await lista(c.id, true))[0]).toMatchObject({ differenza: 3, data_applicabile: true });
    await applica(c.id);
    expect((await totali(D)).righe.map((r) => [Number(r.quantita), Number(r.costo)])).toEqual([[13, 10]]);
    const t = await totali(D); expect([t.contabilita, t.gestione, t.stampa]).toEqual([130, 130, 130]);
    expect(await giacenza(A)).toBe(23);
    expect(Number(await uno("select unit_cost from public.warehouse_stock where id=$1", [A]))).toBe(20);
  }, 60_000);

  it("se a quella data la merce non c'era, la rettifica vale da oggi e il riepilogo lo dice", async () => {
    await articolo(A, 0, 0); await muovi(A, "carico", 2, 60, 10); await muovi(A, "carico", 10, 5, 10);
    const c = await apri({ data: D }); await conta(c.id, A, 7);
    expect((await lista(c.id, true))[0]).toMatchObject({ differenza: -5, data_applicabile: false });
    await applica(c.id);
    expect((await totali(D)).gestione).toBe(20); expect((await totali(await oggi())).gestione).toBe(70);
  }, 60_000);

  it("la conta di un solo articolo accetta la data; un esercizio chiuso la rifiuta", async () => {
    await articolo(A, 0, 0); await muovi(A, "carico", 10, 60, 10);
    const stato = await uno("select public.warehouse_inventory_state_v3($1)", [A]);
    const r = await uno<{ id: string; data_competenza: string; data_applicabile: boolean }>("select public.warehouse_inventory_count_v4($1,8,$2,null,null,$3,$4)", [A, JSON.stringify(stato), richiesta(), D]);
    expect(r).toMatchObject({ data_competenza: D, data_applicabile: true });
    await db.query("select public.warehouse_inventory_apply_v3($1,$2)", [r.id, richiesta()]);
    expect((await totali(D)).gestione).toBe(80);
    await db.exec(`insert into public.contabilita_esercizi values('${C}',extract(year from '${D}'::date)::int,now(),null)`);
    expect(await codice(() => apri({ data: D }))).toBe("42501");
  }, 60_000);
});

describe("conta di un magazzino intero", () => {
  beforeEach(async () => {
    await articolo(A, 10, 5, `section_id|'${Z1}'`); await articolo(B, 4, 2, `article_family_id|'${FAM}'`);
    await articolo(M, 2, 100, "tracking_mode|'serialized'");
    await db.exec(`insert into public.stock_units(company_id,stock_item_id,serial_number,warehouse_id) values('${C}','${M}','SN1','${W1}'),('${C}','${M}','SN2','${W1}')`);
  });

  it("si riprende, si applica una volta sola e la stessa richiesta non rettifica due volte", async () => {
    const c = await apri(); await conta(c.id, A, 8);
    const ripresa = await apri(); expect(ripresa).toEqual({ id: c.id, ripresa: true });
    expect((await lista(c.id)).map((r) => r.stato).sort()).toEqual(["contata", "da_contare", "da_contare"]);
    expect(await codice(() => applica(c.id))).toBe("PT409"); // mancano due articoli
    await conta(c.id, B, 4); await conta(c.id, M, 1, ["SN1"]);
    const req = richiesta();
    expect(await applica(c.id, false, req)).toMatchObject({ contate: 3, rettifiche: 2 });
    expect(await applica(c.id, false, req)).toMatchObject({ contate: 3, rettifiche: 2 });
    expect(await codice(() => applica(c.id))).toBe("PT409");
    expect([await giacenza(A), await giacenza(B), await giacenza(M)]).toEqual([8, 4, 1]);
    expect(await uno("select count(*)::int from public.warehouse_movements")).toBe(2);
    expect(await uno("select status from public.stock_units where serial_number='SN2'")).toBe("inventory_missing");
    expect((await apri()).ripresa).toBe(false); // chiusa: se ne può fare un'altra
  }, 60_000);

  it("se un articolo cambia dopo la conta non si muove niente finché non lo si riconta", async () => {
    const c = await apri(); await conta(c.id, A, 8); await conta(c.id, B, 3); await conta(c.id, M, 2, ["SN1", "SN2"]);
    await db.exec(`update public.warehouse_stock set quantity=quantity-1,updated_at=now() where id='${B}'`);
    expect(await codice(() => applica(c.id))).toBe("PT409");
    expect([await giacenza(A), await giacenza(B)]).toEqual([10, 3]);
    expect((await lista(c.id)).find((r) => r.stock_item_id === B)!.stato).toBe("da_ricontare");
    await conta(c.id, B, 3); await applica(c.id);
    expect([await giacenza(A), await giacenza(B)]).toEqual([8, 3]);
    expect(await uno("select count(*)::int from public.warehouse_inventory_counts_v3 where not adjustment_applied")).toBe(0);
  }, 60_000);

  it("chi salva con una giacenza vista prima di un movimento viene fermato", async () => {
    const c = await apri(); const r = (await lista(c.id)).find((x) => x.stock_item_id === A)!;
    await db.exec(`update public.warehouse_stock set quantity=9,updated_at=now() where id='${A}'`);
    expect(await codice(() => db.query("select public.magazzino_conta_salva($1,10,null,null,$2,$3)", [r.id, r.impronta, richiesta()]))).toBe("PT409");
  }, 60_000);

  it("per zona o categoria entrano solo i loro articoli; quelli arrivati dopo si aggiungono", async () => {
    const z = await apri({ section: Z1 }); expect((await lista(z.id)).map((r) => r.stock_item_id)).toEqual([A]);
    const f = await apri({ family: FAM }); expect((await lista(f.id)).map((r) => r.stock_item_id)).toEqual([B]);
    await articolo(id(14), 1, 1, `section_id|'${Z1}'`);
    expect(await lista(z.id)).toHaveLength(2);
    expect(await codice(() => apri({ section: id(77) }))).toBe("22023");
  }, 60_000);

  it("al buio la quantità attesa non parte dal server; il riepilogo la mostra, i valori solo a chi vede i costi", async () => {
    const c = await apri({ nascondi: true }); await conta(c.id, A, 7);
    const testo = JSON.stringify(await uno("select public.magazzino_conta_leggi($1)", [c.id]));
    for (const r of await lista(c.id)) expect([r.attesa, r.differenza, r.matricole_attese]).toEqual([null, null, null]);
    expect(testo).not.toContain("SN1");
    expect((await lista(c.id, true)).find((r) => r.stock_item_id === A)).toMatchObject({ attesa: 10, differenza: -3, valore: -15 });
    await db.exec("delete from public.test_permessi where permesso='can_view_costs'");
    expect((await lista(c.id, true)).find((r) => r.stock_item_id === A)).toMatchObject({ differenza: -3, valore: null });
  }, 60_000);

  it("la conta parziale lascia com'erano gli articoli non contati; annullarla non tocca niente", async () => {
    const c = await apri(); await conta(c.id, A, 12); await applica(c.id, true);
    expect([await giacenza(A), await giacenza(B)]).toEqual([12, 4]);
    const d = await apri(); await conta(d.id, B, 1); await db.query("select public.magazzino_conta_annulla($1)", [d.id]);
    expect(await giacenza(B)).toBe(4); expect(await codice(() => applica(d.id))).toBe("PT409");
    expect(await uno("select count(*)::int from public.warehouse_inventory_counts_v3 where not adjustment_applied")).toBe(0);
  }, 60_000);

  it("senza permesso, o con un altro deposito assegnato, non si apre e non si legge", async () => {
    const c = await apri();
    await db.exec(`insert into public.warehouse_assignments values('${W2}','${U}',true)`);
    expect(await codice(() => lista(c.id))).toBe("42501"); expect(await codice(() => apri())).toBe("42501");
    expect(await uno("select public.magazzino_conte_elenco($1)", [C])).toEqual([]);
    await db.exec("delete from public.warehouse_assignments; delete from public.test_permessi where permesso='can_edit_warehouse'");
    expect(await codice(() => applica(c.id))).toBe("42501"); expect(await lista(c.id)).toHaveLength(3);
  }, 60_000);
});

describe("lotti su una tabella sola", () => {
  it("un lotto della schermata fa partire l'avviso di scadenza, con quello che resta davvero", async () => {
    await articolo(A, 3, 5);
    await db.exec(`insert into public.stock_lotti(company_id,codice_lotto,descrizione,quantita,data_scadenza,stock_item_id) values('${C}','L1','Silicone',10,current_date+3,'${A}'),('${C}','L2','Sciolto',2,current_date-1,null),('${C}','L3','Lontano',2,current_date+90,null)`);
    const r = await uno<{ kpi: Record<string, number>; lotti: { lot_number: string; quantity: number; valore: number }[] }>("select public.wh_get_lotti_in_scadenza($1)", [C]);
    expect(r.kpi).toMatchObject({ totale: 2, scaduti: 1, urgenti: 1, valore_a_rischio: 15 });
    expect(r.lotti.map((l) => [l.lot_number, Number(l.quantity)])).toEqual([["L2", 2], ["L1", 3]]);
  }, 60_000);

  it("FIFO e LIFO leggono gli stessi lotti: resta il più nuovo o il più vecchio", async () => {
    await articolo(A, 0, 0);
    for (const [l, g, p] of [["V", 60, 10], ["N", 10, 20]] as const) {
      await muovi(A, "carico", 10, g, p, { lot_number: l });
      await db.exec(`insert into public.stock_lotti(company_id,codice_lotto,descrizione,quantita,stock_item_id) values('${C}','${l}','x',10,'${A}')`);
    }
    await muovi(A, "scarico", 8, 1);
    const v = async (m: string) => Number((await uno<{ kpi: { valore_totale: number } }>("select public.wh_get_valorizzazione($1,$2)", [C, m])).kpi.valore_totale);
    expect([await v("media"), await v("fifo"), await v("lifo")]).toEqual([180, 220, 140]);
  }, 60_000);

  it("le righe della tabella vecchia passano in quella nuova e lì non si scrive più", async () => {
    await articolo(A, 3, 5);
    await db.exec(`insert into public.warehouse_lot_batches(company_id,stock_item_id,lot_number,quantity,received_date,expiry_date) values('${C}','${A}','OLD',2,current_date-5,current_date+5)`);
    await db.exec(MIGRAZIONI[3]); await db.exec(MIGRAZIONI[3]);
    expect(await uno("select count(*)::int from public.stock_lotti where codice_lotto='OLD'")).toBe(1);
    expect(await uno("select has_table_privilege('authenticated','public.warehouse_lot_batches','insert')")).toBe(false);
  }, 60_000);
});
