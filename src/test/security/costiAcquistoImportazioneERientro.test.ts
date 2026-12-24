/**
 * Gli ultimi due punti da cui un costo d'acquisto arrivava a chi non ha «Costi» o «Acquisti» (20300126153700).
 *
 *  - `vede_costi_acquisto` dice alle funzioni fuori dal database se chi chiama vede i costi: la usa l'importazione dei
 *    documenti di trasporto (il resto della prova sta in `documentAiLinkerTenant`).
 *  - Il rientro dei materiali risponde col costo unitario solo a chi lo vede. Il movimento si scrive come prima.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLA = "supabase/migrations";
const MIGRAZIONE = "20300126153700_costi_acquisto_importazione_e_rientro.sql";
const migrazione = readFileSync(`${CARTELLA}/${MIGRAZIONE}`, "utf8");

const AZIENDA = "a0000000-0000-4000-a000-000000000001";
const RIGA = "20000000-0000-4000-a000-000000000001";
const UTENTE = "90000000-0000-4000-a000-000000000001";
const ARGOMENTI = "(uuid,numeric,uuid,numeric)";
const FIRMA = "p_riga uuid, p_quantita numeric, p_magazzino uuid, p_gia_rientrati numeric";
const UFFICIALE = `private.commercial_raw_rpc_7003${ARGOMENTI}`;

const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema private;
  grant usage on schema auth, private to authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.utente', true), '')::uuid $$;
  create table public.orders(id uuid primary key, company_id uuid);
  create table public.order_items(id uuid primary key, order_id uuid, purchase_price numeric);
  create table public.movimenti(riga uuid, quantita numeric, costo numeric);
  insert into public.orders values ('${AZIENDA}', '${AZIENDA}');
  insert into public.order_items values ('${RIGA}', '${AZIENDA}', 12.34567);
  grant select on public.orders, public.order_items to authenticated;
  grant insert on public.movimenti to authenticated;
  -- Senza accesso all'azienda la risposta vera è vuota, non falsa.
  create function private.office_diritti_commessa_visibile(p_azienda uuid) returns jsonb language sql stable security definer set search_path to '' as $$
    select case when p_azienda <> '${AZIENDA}' then null
      when current_setting('t.costi', true) = 'si' then '{"costs": true}'::jsonb when current_setting('t.costi', true) = 'no' then '{"costs": false}'::jsonb end $$;
  create function private.commercial_rpc_restricted() returns boolean language sql stable as $$ select current_setting('t.regole', true) = 'si' $$;
  create table private.commercial_rpc_versions(signature text primary key, original_definition text);`;

/** Il pezzo che conta del rientro: il movimento al costo vero e la risposta. Le righe col costo sono quelle di produzione. */
const corpo = (costo: string) => `
declare
  r public.order_items;
  o public.orders;
  v_costo_uscita numeric;
begin
  select * into r from public.order_items where id = p_riga;
  select * into o from public.orders where id = r.order_id;
  if auth.uid() is null then raise exception 'Non puoi modificare i materiali di questa commessa.' using errcode = '42501'; end if;
  v_costo_uscita := r.purchase_price;
  insert into public.movimenti values (r.id, p_quantita, round(v_costo_uscita, 4));
  return jsonb_build_object('quantita', p_quantita,
                            ${costo}
end
`;
const APERTO = "'costo_unitario', round(v_costo_uscita, 4));";
const CHIUSO = "'costo_unitario', case when coalesce((private.office_diritti_commessa_visibile(o.company_id)->>'costs')::boolean,false) then round(v_costo_uscita,4) else null end);";
const crea = (nome: string, chi: string, testo: string) =>
  `create function ${nome}(${FIRMA}) returns jsonb language plpgsql security ${chi} set search_path to 'public' as $function$${testo}$function$;`;
/** Le quattro parti del controllo commerciale. Nel registro c'è un testo più vecchio della copia viva, come in produzione. */
const SMISTATORE = `
  ${crea("private.commercial_raw_rpc_7003", "definer", corpo(APERTO))}
  ${crea("private.commercial_rls_rpc_7003", "invoker", corpo(CHIUSO))}
  create function public.commercial_guard_rpc_7003(${FIRMA}) returns jsonb language plpgsql security definer set search_path to '' as $$
    begin return private.commercial_raw_rpc_7003($1, $2, $3, $4); end $$;
  create function public.materiale_rientro_magazzino(${FIRMA}) returns jsonb language plpgsql set search_path to '' as $$
    begin
      if private.commercial_rpc_restricted() then return private.commercial_rls_rpc_7003($1, $2, $3, $4); end if;
      return public.commercial_guard_rpc_7003($1, $2, $3, $4);
    end $$;
  revoke all on function ${UFFICIALE}, private.commercial_rls_rpc_7003${ARGOMENTI}, public.commercial_guard_rpc_7003${ARGOMENTI},
    public.materiale_rientro_magazzino${ARGOMENTI} from public;
  grant execute on function private.commercial_rls_rpc_7003${ARGOMENTI}, public.commercial_guard_rpc_7003${ARGOMENTI},
    public.materiale_rientro_magazzino${ARGOMENTI} to authenticated, service_role;
  insert into private.commercial_rpc_versions values ('materiale_rientro_magazzino${ARGOMENTI}',
    replace(replace(pg_get_functiondef('${UFFICIALE}'::regprocedure), 'private.commercial_raw_rpc_7003', 'public.materiale_rientro_magazzino'),
            'v_costo_uscita := r.purchase_price;', 'v_costo_uscita := 0;'));`;

type Impostazioni = Record<string, string>;
const COI_COSTI: Impostazioni = { utente: UTENTE, costi: "si" }, SENZA_COSTI: Impostazioni = { utente: UTENTE, costi: "no" };
const SENZA_ACCESSO: Impostazioni = { utente: UTENTE };

/** Esegue `query` col ruolo dato e rende righe e movimenti scritti, o codice e testo dell'errore. Non lascia niente dietro. */
async function chiama(su: PGlite, ruolo: string, query: string, impostazioni: Impostazioni = {}) {
  await su.exec("begin");
  try {
    for (const [nome, v] of Object.entries(impostazioni)) await su.query("select set_config($1, $2, true)", [`t.${nome}`, v]);
    await su.exec(`set local role ${ruolo}`);
    const { v } = (await su.query<{ v: unknown }>(query)).rows[0];
    await su.exec("reset role");
    return { v, movimenti: (await su.query("select riga, quantita, costo from public.movimenti")).rows };
  } catch (errore) {
    return `${(errore as { code?: string }).code} ${(errore as Error).message}`;
  } finally {
    await su.exec("rollback");
  }
}
const rientra = (su: PGlite, impostazioni: Impostazioni) =>
  chiama(su, "authenticated", `select public.materiale_rientro_magazzino('${RIGA}', 2, null, 0) as v`, impostazioni);
const vede = (su: PGlite, ruolo: string, impostazioni: Impostazioni = {}, azienda = AZIENDA) =>
  chiama(su, ruolo, `select public.vede_costi_acquisto(p_company_id => '${azienda}') as v`, impostazioni);
const MOVIMENTO = [{ riga: RIGA, quantita: "2", costo: "12.3457" }];

/** Testo, proprietario, permessi e modo di girare di ogni funzione. */
const impronte = async (su: PGlite) => (await su.query<{ riga: string }>(`select p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || p.proowner || ' '
    || p.prosecdef || ' ' || p.provolatile::text || ' ' || coalesce(p.proconfig::text, '') || ' ' || coalesce((select string_agg(x::text, ',' order by x::text) from unnest(p.proacl) x), '-') as riga
  from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace) order by 1`)).rows.map((r) => r.riga);
const registro = async (su: PGlite) => (await su.query("select signature, original_definition from private.commercial_rpc_versions")).rows;
/** La migrazione dentro una transazione, come la applica il server. */
async function applica(su: PGlite, testo = migrazione) {
  await su.exec("begin");
  try { await su.exec(testo); await su.exec("commit"); } catch (errore) { await su.exec("rollback"); throw errore; }
}
async function nuovo(funzioni = SMISTATORE) {
  const su = new PGlite();
  await su.exec(BASE + funzioni);
  // Come su Supabase: una funzione nuova nasce aperta anche a chi non è entrato, finché la migrazione non la chiude.
  await su.exec("alter default privileges in schema public grant execute on functions to anon;");
  return su;
}

let db: PGlite, primaCoiCosti: unknown, primaSenzaCosti: unknown, improntePrima: string[];
beforeAll(async () => {
  db = await nuovo();
  [primaCoiCosti, primaSenzaCosti, improntePrima] = [await rientra(db, COI_COSTI), await rientra(db, SENZA_COSTI), await impronte(db)];
  await applica(db);
});
afterAll(() => db?.close());

describe("Il rientro dei materiali", () => {
  it("risponde senza costo a chi non lo vede e scrive lo stesso movimento", async () => {
    // Prima il costo arrivava davvero: senza, la prova non dimostrerebbe niente.
    expect(primaSenzaCosti).toEqual({ v: { quantita: 2, costo_unitario: 12.3457 }, movimenti: MOVIMENTO });
    for (const chi of [SENZA_COSTI, SENZA_ACCESSO]) {
      expect(await rientra(db, chi)).toEqual({ v: { quantita: 2, costo_unitario: null }, movimenti: MOVIMENTO });
    }
  });

  it("a chi vede i costi risponde come prima, e con le regole commerciali accese non cambia niente", async () => {
    expect(await rientra(db, COI_COSTI)).toEqual(primaCoiCosti);
    for (const chi of [COI_COSTI, SENZA_COSTI]) {
      expect(await rientra(db, { ...chi, regole: "si" })).toEqual(await rientra(db, chi));
    }
  });
});

describe("La domanda sul permesso", () => {
  it("dà la risposta della regola ufficiale, e in ogni dubbio è no", async () => {
    expect(await vede(db, "authenticated", COI_COSTI)).toMatchObject({ v: true });
    expect(await vede(db, "authenticated", SENZA_COSTI)).toMatchObject({ v: false });
    expect(await vede(db, "authenticated", SENZA_ACCESSO)).toMatchObject({ v: false });
    expect(await vede(db, "authenticated", COI_COSTI, UTENTE)).toMatchObject({ v: false });
    expect(await vede(db, "service_role", { costi: "si" })).toMatchObject({ v: true });
  });

  it("non è aperta a chi non è entrato", async () => {
    expect(await vede(db, "anon")).toMatch(/^42501 permission denied for function vede_costi_acquisto/);
  });
});

describe("La migrazione", () => {
  it("cambia solo la copia ufficiale e aggiunge la domanda; ripetuta non cambia altro", async () => {
    const dopo = await impronte(db), registroDopo = await registro(db);
    const nome = (riga: string) => riga.split("(")[0];
    expect(dopo.filter((riga) => !improntePrima.includes(riga)).map(nome).sort()).toEqual(["private.commercial_raw_rpc_7003", "vede_costi_acquisto"]);
    // Della copia ufficiale cambia il testo e basta: proprietario, permessi e modo di girare restano.
    const senzaTesto = (righe: string[]) => righe.find((riga) => nome(riga) === "private.commercial_raw_rpc_7003")!.replace(/ [0-9a-f]{32} /, " ");
    expect(senzaTesto(dopo)).toBe(senzaTesto(improntePrima));
    await applica(db);
    expect(await impronte(db)).toEqual(dopo);
    expect(await registro(db)).toEqual(registroDopo);
    expect(migrazione).not.toMatch(/rpc_\d/);
  });

  it("mette nel registro il testo della copia viva: ricostruire la funzione non riporta il difetto", async () => {
    const { rows } = await db.query<{ definizione: string; vivo: string }>(`select v.original_definition as definizione, p.prosrc as vivo
      from private.commercial_rpc_versions v, pg_proc p where p.oid = '${UFFICIALE}'::regprocedure`);
    expect(rows[0].vivo).toContain(CHIUSO);
    expect(rows[0].definizione).toMatch(/^CREATE OR REPLACE FUNCTION public\.materiale_rientro_magazzino\(/);
    expect(rows[0].definizione).toContain(`AS $function$${rows[0].vivo}$function$`);
  });

  it.each([
    ["il punto da correggere non c'è", corpo("'costo_unitario', 0);")],
    ["il punto da correggere c'è due volte", corpo(`${APERTO} return jsonb_build_object('altro', 1, ${APERTO}`)],
  ])("si ferma senza toccare niente se %s", async (_, testo) => {
    const su = await nuovo(SMISTATORE.replace(corpo(APERTO), () => testo));
    try {
      const stato = [await impronte(su), await registro(su)];
      await expect(applica(su)).rejects.toThrow(/Versione inattesa/);
      expect([await impronte(su), await registro(su)]).toEqual(stato);
    } finally {
      await su.close();
    }
  });

  it("vale anche dove il controllo commerciale non è mai stato acceso", async () => {
    const su = await nuovo(crea("public.materiale_rientro_magazzino", "definer", corpo(APERTO)) + "drop table private.commercial_rpc_versions;");
    try {
      await applica(su);
      await applica(su);
      expect(await rientra(su, SENZA_COSTI)).toEqual({ v: { quantita: 2, costo_unitario: null }, movimenti: MOVIMENTO });
      expect(await rientra(su, COI_COSTI)).toEqual(primaCoiCosti);
    } finally {
      await su.close();
    }
  });
});

describe("Resta chiuso", () => {
  const pulito = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  /** Chi riscrive per intero una delle due funzioni deve tenere la regola sui costi. */
  const riapre = (sql: string) => ["materiale_rientro_magazzino", "vede_costi_acquisto"].filter((nome) =>
    new RegExp(`create\\s+(or\\s+replace\\s+)?function\\s+(public\\.)?${nome}\\s*\\(`, "i").test(pulito(sql)) && !pulito(sql).includes("office_diritti_commessa_visibile"));

  it("nessuna migrazione successiva rimette il costo a tutti", () => {
    const successive = readdirSync(CARTELLA).filter((f) => /^\d{14}_.+\.sql$/.test(f) && f > MIGRAZIONE);
    expect(successive.flatMap((f) => riapre(readFileSync(`${CARTELLA}/${f}`, "utf8")).map((nome) => `${f}: ${nome}`))).toEqual([]);
  });

  it("il controllo riconosce chi lo farebbe", () => {
    expect(riapre("create or replace function public.materiale_rientro_magazzino(p_riga uuid) returns jsonb -- office_diritti_commessa_visibile")).toEqual(["materiale_rientro_magazzino"]);
    expect(riapre("create or replace function public.vede_costi_acquisto(p_company_id uuid) returns boolean language sql as $$ select true $$")).toEqual(["vede_costi_acquisto"]);
    expect(riapre(migrazione)).toEqual([]);
  });
});
