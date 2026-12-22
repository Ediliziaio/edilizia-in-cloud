/**
 * Il venduto delle fasi non supera contratto e varianti approvate (22/12/2026).
 * Le due migrazioni girano davvero, su uno schema ridotto all'osso. Le prove con lo schema intero,
 * RLS comprese, sono in docs/prove/limite-venduto-fasi.sql.
 */
import { readFileSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

const UTENTE = "00000000-0000-4000-a000-0000000000aa";
const AZIENDA = "00000000-0000-4000-a000-0000000000a1";
const O = "00000000-0000-4000-a000-000000000001";
const migrazione = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");

let pg: PGlite;
beforeAll(async () => {
  pg = new PGlite();
  await pg.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth; create schema private;
    create function auth.uid() returns uuid language sql stable as $$ select '${UTENTE}'::uuid $$;
    create table public.companies(id uuid primary key);
    create table public.profiles(id uuid primary key, first_name text, last_name text);
    create table public.permessi_negati(permesso text);
    create table public.orders(id uuid primary key, company_id uuid references companies, total_amount numeric, created_at timestamptz default now(),
      deleted_at timestamptz, assigned_to uuid, destination_warehouse_id uuid);
    create table public.ordini_variazione(id uuid primary key default gen_random_uuid(), order_id uuid, impatto_economico numeric, status text);
    create table public.order_work_phases(id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid references orders, name text,
      position integer default 0, status text, importo_venduto numeric check (importo_venduto >= 0), updated_at timestamptz);
    create table public.order_work_subphases(id uuid primary key default gen_random_uuid(), phase_id uuid references order_work_phases on delete cascade, name text, position integer, peso integer);
    create table public.order_work_phase_voci(id uuid primary key default gen_random_uuid(), company_id uuid, order_id uuid, phase_id uuid references order_work_phases on delete cascade,
      subphase_id uuid references order_work_subphases, position integer, descrizione text, unita text, quantita numeric, importo numeric,
      origine text, origine_id uuid, origine_codice text, created_at timestamptz default now());
    create table public.commessa_bozze(id uuid);
    create function public.utente_bloccato() returns boolean language sql stable as $$ select false $$;
    create function public.has_permission_for_company(uuid, text, uuid) returns boolean language sql stable as $$ select not exists (select 1 from public.permessi_negati where permesso = $2) $$;
    create function public._order_visible_under_rls(uuid, boolean) returns boolean language sql stable as $$ select true $$;
    create function public.commercial_ancestor_access(uuid, jsonb) returns boolean language sql stable as $$ select true $$;
    create function public.get_order_company_id(uuid) returns uuid language sql stable as $$ select company_id from public.orders where id = $1 $$;
    create function public.can_see_order(uuid, uuid, uuid) returns boolean language sql stable as $$ select true $$;
    create function private.fase_importo_venduto(uuid) returns numeric language sql stable as $$ select importo_venduto from public.order_work_phases where id = $1 $$;
  `);
  // Le funzioni che la migrazione corregge: qui solo le righe su cui lavora, le vere sono provate nel laboratorio.
  await pg.exec(`
    create function public.variante_crea_lavori(p_id uuid) returns uuid language plpgsql as $f$ declare v public.ordini_variazione; v_fase uuid; v_pos_sotto integer; begin
      select * into v from public.ordini_variazione where id = p_id;
      insert into public.order_work_phases(order_id, name, importo_venduto) values (v.order_id, 'Lavoro extra', v.impatto_economico) returning id into v_fase;
      select coalesce(max(position), -1) + 1 into v_pos_sotto from public.order_work_subphases where phase_id = v_fase;
      return v_fase; end $f$;
    create function public._silvio_aggiungi(b public.commessa_bozze, p_order uuid) returns void language plpgsql as $f$ declare v_totale numeric; v_somma numeric; v_fasi_con_voci uuid[]; begin
      if coalesce(v_totale, 0) = 0 or v_somma <= v_totale + 1 then
        update public.order_work_phases f set importo_venduto = x.somma from (select null::uuid as phase_id, 0::numeric as somma) x
         where f.id = x.phase_id and f.importo_venduto is null and x.somma >= 0;
      end if; end $f$;
    create function public.commessa_lavorazioni_dal_computo(p_order_id uuid, p_computo_id uuid, p_fasi jsonb) returns jsonb language plpgsql as $f$ declare v_fase uuid; v_fasi integer := 1;
      v_con_costo integer := 0; begin
      insert into public.order_work_phases(order_id, name) values (p_order_id, 'Dal computo') returning id into v_fase;
      update public.order_work_phases set importo_venduto = 900
       where id = v_fase and importo_venduto is null;
      return jsonb_build_object('fasi', v_fasi, 'x', 1); end $f$;
    create function public.commessa_importa_fasi(p_order_id uuid, p_fasi jsonb, p_origine text default 'computo', p_codice text default null) returns jsonb language sql as $f$ select '{}'::jsonb $f$;
  `);
  // Due volte: devono essere idempotenti.
  for (let i = 0; i < 2; i++) {
    for (const f of ["20291230090200_limite_venduto_fasi", "20291230090300_importa_fasi_origine_e_detrazioni"]) await pg.exec(`begin;\n${migrazione(f)}\ncommit;`);
  }
  await pg.exec(`insert into companies values ('${AZIENDA}'); insert into profiles values ('${UTENTE}', 'Anna', 'Prova')`);
}, 60_000);
afterAll(() => pg.close());

beforeEach(async () => {
  await pg.exec(`truncate permessi_negati, ordini_variazione; delete from order_work_phases; delete from orders;
    insert into orders(id, company_id, total_amount, created_at) values ('${O}', '${AZIENDA}', 20396, now() - interval '1 day')`);
});

type Voce = { descrizione: string; quantita?: number; importo: number; riga?: string; documento?: string };
const importa = async (fasi: Array<{ nome: string; voci: Voce[] }>, codice = "C") =>
  (await pg.query<{ r: Record<string, number | boolean> }>("select commessa_importa_fasi($1, $2, 'computo', $3) r", [O, JSON.stringify(fasi), codice])).rows[0].r;
const venduto = async () => Number((await pg.query<{ s: string }>("select coalesce(sum(importo_venduto), 0) s from order_work_phases")).rows[0].s);
const fase = async (importo: number | null) =>
  (await pg.query<{ id: string }>("insert into order_work_phases(company_id, order_id, name, importo_venduto) values ($1, $2, 'Fase ' || gen_random_uuid(), $3) returning id", [AZIENDA, O, importo])).rows[0].id;
const contratto = (n: number) => pg.query("update orders set total_amount = $1", [n]);

describe("Il limite", () => {
  it("161.563,93 su 20.396: respinto per intero, con le cifre", async () => {
    await expect(importa([{ nome: "A", voci: [{ descrizione: "x", importo: 161563.93 }] }])).rejects.toMatchObject({
      code: "EC001", message: expect.stringContaining("161.563,93 €"), detail: expect.stringContaining('"eccedenza": 141167.93'),
    });
    expect(await venduto()).toBe(0);
  });
  it("fino al centesimo passa, due centesimi no; la variante approvata alza il limite", async () => {
    await fase(20396.01);
    await expect(fase(0.01)).rejects.toMatchObject({ code: "EC001" });
    await pg.query("insert into ordini_variazione(order_id, impatto_economico, status) values ($1, 500, 'approvato'), ($1, 900, 'in_attesa')", [O]);
    await fase(500);
    await expect(fase(1)).rejects.toMatchObject({ code: "EC001" });
  });
  it("contratto a zero: nessun importo entra", async () => {
    await contratto(0);
    await expect(fase(10)).rejects.toMatchObject({ code: "EC001" });
    await fase(null);
  });
  it("chi è già oltre rinomina, riduce e sposta fra le fasi; non aumenta", async () => {
    const a = await fase(10000); const b = await fase(10000);
    await contratto(5000);
    await pg.query("update order_work_phases set name = 'Altro' where id = $1", [a]);
    await pg.query("update order_work_phases set importo_venduto = 9000 where id = $1", [a]);
    await pg.query("update order_work_phases set importo_venduto = case when id = $1 then 9500 else 9500 end", [a]);
    await expect(pg.query("update order_work_phases set importo_venduto = 9501 where id = $1", [b])).rejects.toMatchObject({ code: "EC001" });
    expect(await venduto()).toBe(19000);
  });
  it("variante approvata su una commessa già oltre: il lavoro extra nasce lo stesso", async () => {
    await fase(20000); await contratto(5000);
    const id = (await pg.query<{ id: string }>("insert into ordini_variazione(order_id, impatto_economico, status) values ($1, 500, 'approvato') returning id", [O])).rows[0].id;
    await pg.query("select variante_crea_lavori($1)", [id]);
    expect(await venduto()).toBe(20500);
  });
  it("chi non vede gli importi riceve il rifiuto senza cifre", async () => {
    await pg.exec("insert into permessi_negati values ('can_view_order_amounts')");
    await expect(fase(99999)).rejects.toMatchObject({ code: "EC001", message: expect.not.stringMatching(/\d/) });
  });
});

describe("Oltre il limite, a mano", () => {
  it("solo con un motivo, e resta chi, quanto e perché", async () => {
    const id = await fase(100);
    await expect(pg.query("select fase_venduto_oltre_contratto($1, 30000, '  ')", [id])).rejects.toThrow("Scrivi il motivo");
    await pg.query("select fase_venduto_oltre_contratto($1, 30000, 'Ordinati a voce')", [id]);
    expect(await venduto()).toBe(30000);
    const { rows } = await pg.query("select tipo, importo_prima::float, importo_dopo::float, eccedenza::float, motivo, autore, autore_nome from order_venduto_eccezioni where phase_id = $1", [id]);
    expect(rows).toEqual([{ tipo: "conferma", importo_prima: 100, importo_dopo: 30000, eccedenza: 9604, motivo: "Ordinati a voce", autore: UTENTE, autore_nome: "Anna Prova" }]);
    // La conferma vale per quella modifica, non per la prossima.
    await expect(fase(1)).rejects.toMatchObject({ code: "EC001" });
  });
});

describe("Creazione", () => {
  it("commessa e fasi nella stessa transazione: nasce, col venduto da ripartire", async () => {
    await pg.exec(`begin; insert into orders(id, company_id, total_amount) values ('00000000-0000-4000-a000-000000000002', '${AZIENDA}', 100);
      insert into order_work_phases(company_id, order_id, name, importo_venduto) values ('${AZIENDA}', '00000000-0000-4000-a000-000000000002', 'Una', 300); commit;`);
    expect((await pg.query("select importo_venduto from order_work_phases")).rows).toEqual([{ importo_venduto: null }]);
  });
  it("prime lavorazioni dal computo: dentro il contratto col venduto, oltre senza", async () => {
    await pg.query("select commessa_lavorazioni_dal_computo($1, null, '{}')", [O]);
    expect(await venduto()).toBe(900);
    await pg.exec("delete from order_work_phases"); await contratto(500);
    await pg.query("select commessa_lavorazioni_dal_computo($1, null, '{}')", [O]);
    expect((await pg.query("select importo_venduto from order_work_phases")).rows).toEqual([{ importo_venduto: null }]);
  });
});

describe("Importazione", () => {
  it("+500.000 e -100.000 fanno 400.000; un capitolo di soli sconti si rifiuta col motivo", async () => {
    await contratto(400000);
    await importa([{ nome: "Opere", voci: [{ descrizione: "lavori", importo: 500000 }, { descrizione: "sconto", importo: -100000 }] }]);
    expect(await venduto()).toBe(400000);
    expect((await pg.query("select sum(importo)::float s, count(subphase_id)::int n from order_work_phase_voci")).rows).toEqual([{ s: 400000, n: 1 }]);
    await expect(importa([{ nome: "Sconti", voci: [{ descrizione: "sconto 2", importo: -1 }] }])).rejects.toThrow("le detrazioni superano i lavori");
  });
  it("stesso computo con le fasi rinominate: zero righe nuove, anche se la riga è stata ritoccata", async () => {
    const v = (descrizione: string, riga: string) => ({ descrizione, importo: 10, riga, documento: "computo:1" });
    await importa([{ nome: "Prima", voci: [v("muro", "r1"), v("muro", "r2")] }]);
    expect(await importa([{ nome: "Seconda", voci: [v("muro", "r1"), v("muro bis", "r2")] }], "altro titolo")).toMatchObject({ aggiunte: 0, voci: 0, righe_presenti: 2 });
    expect(await importa([{ nome: "Terza", voci: [v("muro", "r1"), v("tetto", "r3")] }])).toMatchObject({ aggiunte: 1, voci: 1, righe_presenti: 1 });
  });
  it("senza chiave conta il contenuto; due righe uguali in capitoli diversi restano due", async () => {
    const r = { descrizione: "pulizia", quantita: 1, importo: 10 };
    await importa([{ nome: "Terra", voci: [r] }]);
    expect(await importa([{ nome: "Terra", voci: [r] }, { nome: "Primo", voci: [r] }])).toMatchObject({ aggiunte: 1, voci: 1, saltate: 1 });
    expect(await importa([{ nome: "X", voci: [r] }, { nome: "Y", voci: [r] }])).toMatchObject({ aggiunte: 0, righe_presenti: 2 });
  });
  it("tolta la fase, le sue righe si possono importare di nuovo", async () => {
    const f = [{ nome: "A", voci: [{ descrizione: "x", importo: 10, riga: "r", documento: "d" }] }];
    await importa(f); await pg.exec("delete from order_work_phases");
    expect(await importa(f)).toMatchObject({ aggiunte: 1, voci: 1 });
  });
  it("senza «Venduto e importi» entrano le quantità e l'esito lo dice", async () => {
    await pg.exec("insert into permessi_negati values ('can_view_order_amounts')");
    expect(await importa([{ nome: "A", voci: [{ descrizione: "x", quantita: 3, importo: 10 }] }])).toMatchObject({ con_importi: false, importi_omessi: true });
    expect((await pg.query("select quantita::float q, importo from order_work_phase_voci")).rows).toEqual([{ q: 3, importo: null }]);
  });
});

describe("Chi le può chiamare", () => {
  it("le funzioni nuove sono chiuse ad anon; il registro si legge ma non si scrive", async () => {
    const { rows } = await pg.query(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where (p.proname like 'venduto_fasi%' or p.proname like 'fasi_import%' or p.proname in ('commessa_limite_venduto', 'fase_venduto_oltre_contratto', 'commessa_importa_fasi', 'importo_italiano'))
        and has_function_privilege('anon', p.oid, 'execute')`);
    expect(rows).toEqual([]);
    expect((await pg.query(`select has_table_privilege('authenticated', 'order_venduto_eccezioni', 'select') l, has_table_privilege('authenticated', 'order_venduto_eccezioni', 'insert') s,
      has_table_privilege('authenticated', 'order_fasi_import_righe', 'select') r`)).rows).toEqual([{ l: true, s: false, r: false }]);
  });
});

describe("Il contratto sotto il venduto delle fasi (20291230090800)", () => {
  beforeAll(async () => {
    await pg.exec(`create table public.unita_immobiliari(order_id uuid); create table public.generale_computo(figlia_id uuid);
      create function public.commessa_salva(p_commessa uuid, p_campi jsonb, p_rate jsonb, p_bonus jsonb, p_voci jsonb, p_venditore jsonb, p_versione integer) returns jsonb language sql as
        $f$ update public.orders set total_amount = (p_campi->>'total_amount')::numeric where id = p_commessa; select '{"ok":true}'::jsonb $f$;`);
    for (let i = 0; i < 2; i++) await pg.exec(`begin;\n${migrazione("20291230090800_contratto_sotto_venduto_fasi")}\ncommit;`);
  });
  beforeEach(() => pg.exec("truncate unita_immobiliari, generale_computo"));
  const contrattoOra = async () => Number((await pg.query<{ t: string }>("select total_amount t from orders")).rows[0].t);
  const registro = async () => (await pg.query("select tipo, importo_prima::float, importo_dopo::float, eccedenza::float, motivo, autore_nome from order_venduto_eccezioni")).rows;
  const salva = (importo: number, motivo: string) => pg.query("select commessa_salva_sotto_fasi($1, $2, $3)", [motivo, O, JSON.stringify({ total_amount: importo })]);

  it("ridotto sotto le fasi: respinto con le cifre, e il contratto resta quello di prima", async () => {
    await fase(20000);
    await expect(contratto(1000)).rejects.toMatchObject({ code: "EC001", message: expect.stringContaining("19.000,00 €"), detail: expect.stringContaining('"eccedenza": 19000') });
    expect(await contrattoOra()).toBe(20396);
  });
  it("fino al venduto delle fasi passa; insieme alle fasi anche; un aumento sempre", async () => {
    const id = await fase(20000);
    await contratto(20000);
    await pg.exec(`begin; update orders set total_amount = 1000; update order_work_phases set importo_venduto = 1000 where id = '${id}'; commit;`);
    await contratto(1500);
    expect(await contrattoOra()).toBe(1500);
  });
  it("col motivo passa e resta nel registro; vale solo per quella riduzione", async () => {
    await fase(20000);
    await expect(salva(5000, " ")).rejects.toThrow("Scrivi il motivo");
    await salva(5000, "Sconto concordato");
    expect(await contrattoOra()).toBe(5000);
    expect(await registro()).toEqual([{ tipo: "contratto", importo_prima: 20396, importo_dopo: 5000, eccedenza: 15000, motivo: "Sconto concordato", autore_nome: "Anna Prova" }]);
    await expect(contratto(4000)).rejects.toMatchObject({ code: "EC001" });
    await contratto(6000);
  });
  it("senza permesso sugli importi non si conferma e non si leggono cifre", async () => {
    await fase(20000);
    await pg.exec("insert into permessi_negati values ('can_view_order_amounts')");
    await expect(salva(5000, "Prova")).rejects.toMatchObject({ code: "42501" });
    await expect(contratto(5000)).rejects.toMatchObject({ code: "EC001", message: expect.not.stringMatching(/\d/) });
  });
  it("il prezzo che arriva dall'unità o dall'elenco prezzi non si ferma, ma si registra", async () => {
    await fase(20000);
    await pg.query("insert into unita_immobiliari values ($1)", [O]);
    await contratto(5000);
    expect(await registro()).toMatchObject([{ tipo: "contratto", importo_prima: 20396, eccedenza: 15000 }]);
  });
});
