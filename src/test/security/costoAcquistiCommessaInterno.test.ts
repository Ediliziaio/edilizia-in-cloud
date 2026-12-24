/**
 * Il costo degli ordini d'acquisto di una commessa resta un conto interno (24/12/2026).
 *
 * `marginalita_costo_oda(uuid)` serve al database per i margini, il conto economico e il piano generale. Chi mostra quei
 * numeri controlla da sé il permesso sui costi; la funzione no, e nessuna pagina la chiama. 20300125150000 toglie il
 * permesso di chiamarla a chi è collegato, senza toccare la formula.
 *
 * Qui si tengono ferme tre cose:
 *  - chi è collegato non la chiama più, né dall'ingresso né dal controllo commerciale che le sta davanti;
 *  - il servizio e le funzioni che calcolano i margini hanno le stesse righe di prima;
 *  - nessuna migrazione successiva la riapre.
 */
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Postgres dentro il test: su una macchina carica i 5 secondi predefiniti non bastano.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CARTELLA = "supabase/migrations";
const MIGRAZIONE = "20300125150000_costo_acquisti_commessa_solo_interno.sql";
const migrazione = readFileSync(`${CARTELLA}/${MIGRAZIONE}`, "utf8");
const COMMESSA = "10000000-0000-4000-a000-000000000001";
const ALTRA = "10000000-0000-4000-a000-000000000002";
const UTENTE = "90000000-0000-4000-a000-000000000001";
/** Un numero qualunque: in ogni database è diverso, e la migrazione lo legge dal testo dell'ingresso. */
const N = "4321";

const BASE = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema private;
  grant usage on schema auth, private to authenticated, service_role;
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.utente', true), '')::uuid $$;
  create table public.orders(id uuid primary key);
  create table public.purchase_orders(id int primary key, order_id uuid, subtotal numeric);
  create table public.margini(order_id uuid primary key, costo numeric);
  insert into public.orders values ('${COMMESSA}'), ('${ALTRA}');
  insert into public.purchase_orders values (1, '${COMMESSA}', 100), (2, '${COMMESSA}', 50.5), (3, '${ALTRA}', 7);
  alter table public.purchase_orders enable row level security;
  create policy scrive on public.purchase_orders for insert to authenticated with check (true);
  grant insert on public.purchase_orders to authenticated;`;

const righe = "select po.order_id, po.subtotal from public.purchase_orders po where po.order_id = p_order_id";
const firma = "(p_order_id uuid) returns table(order_id uuid, importo numeric)";

/** I quattro pezzi del controllo commerciale, con gli stessi permessi che hanno in produzione. */
const CONTROLLO_COMMERCIALE = `
  create function private.commercial_rpc_restricted(uuid) returns boolean language sql stable
    as $$ select coalesce(current_setting('t.regole', true), '') = 'si' $$;
  create function private.commercial_raw_rpc_${N}${firma} language sql stable security definer set search_path to '' as $$ ${righe} $$;
  create function private.commercial_rls_rpc_${N}${firma} language sql stable set search_path to '' as $$ ${righe} $$;
  create function public.commercial_guard_rpc_${N}${firma} language plpgsql stable security definer set search_path to '' as $$
    begin
      if private.commercial_rpc_restricted($1) then raise exception 'riservata' using errcode = '42501'; end if;
      return query select * from private.commercial_raw_rpc_${N}($1);
    end $$;
  create function public.marginalita_costo_oda${firma} language plpgsql stable set search_path to '' as $$
    begin
      if private.commercial_rpc_restricted($1) then
        if current_user <> 'authenticated' or auth.uid() is null then raise exception 'riservata' using errcode = '42501'; end if;
        return query select * from private.commercial_raw_rpc_${N}($1);
      else
        return query select * from public.commercial_guard_rpc_${N}($1);
      end if;
    end $$;
  revoke all on function private.commercial_raw_rpc_${N}(uuid), private.commercial_rls_rpc_${N}(uuid),
    public.commercial_guard_rpc_${N}(uuid), public.marginalita_costo_oda(uuid) from public;
  grant execute on function private.commercial_raw_rpc_${N}(uuid) to authenticated;
  grant execute on function private.commercial_rls_rpc_${N}(uuid), public.commercial_guard_rpc_${N}(uuid),
    public.marginalita_costo_oda(uuid) to authenticated, service_role;`;

/**
 * Chi la usa davvero: una vista che nessuno legge da sé, la lettura dei margini che controlla il permesso, la proiezione
 * che chiama la copia interna, e il trigger che rivaluta il margine quando chi è collegato registra un ordine.
 */
const CHI_LA_USA = `
  create view private.economia as select o.id, (select sum(c.importo) from public.marginalita_costo_oda(o.id) c) as costo from public.orders o;
  revoke all on private.economia from public;
  create function public.margini_commesse() returns table(id uuid, costo numeric) language plpgsql stable security definer set search_path to '' as $$
    begin
      if coalesce(current_setting('t.costi', true), '') <> 'si' then return; end if;
      return query select e.id, e.costo from private.economia e order by e.id;
    end $$;
  create function private.proiezione() returns table(id uuid, costo numeric) language sql stable security definer set search_path to '' as $$
    select o.id, (select sum(c.importo) from private.commercial_raw_rpc_${N}(o.id) c) from public.orders o order by o.id $$;
  create function public.rivaluta() returns trigger language plpgsql security definer set search_path to '' as $$
    begin
      insert into public.margini select new.order_id, sum(c.importo) from private.commercial_raw_rpc_${N}(new.order_id) c
        on conflict (order_id) do update set costo = excluded.costo;
      return null;
    end $$;
  create trigger rivaluta after insert on public.purchase_orders for each row execute function public.rivaluta();
  grant execute on function public.margini_commesse(), private.proiezione() to authenticated, service_role;`;

const INGRESSO = `select * from public.marginalita_costo_oda('${COMMESSA}')`;
const CONTROLLO = `select * from public.commercial_guard_rpc_${N}('${COMMESSA}')`;
const COPIA = `select * from private.commercial_raw_rpc_${N}('${COMMESSA}')`;
const MARGINI = "select * from public.margini_commesse()";
const PROIEZIONE = "select * from private.proiezione()";

let db: PGlite;

/** Le righe che il ruolo ottiene, o il codice dell'errore. Ogni lettura sta in una transazione annullata. */
async function legge(ruolo: string, lettura: string, impostazioni: Record<string, string> = {}, su = db) {
  await su.exec("begin");
  try {
    for (const [nome, v] of Object.entries(impostazioni)) await su.query("select set_config($1, $2, true)", [`t.${nome}`, v]);
    if (ruolo !== "interno") await su.exec(`set local role ${ruolo}`);
    return (await su.query(lettura)).rows;
  } catch (errore) {
    return (errore as { code?: string }).code;
  } finally {
    await su.exec("rollback");
  }
}
const permessi = async (su = db) =>
  (await su.query<{ riga: string }>(`select p.oid::regprocedure || ' ' || md5(p.prosrc) || ' ' || coalesce(p.proacl::text, 'predefiniti') as riga
     from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') order by 1`)).rows.map((r) => r.riga);
/** La migrazione dentro una transazione, come la applica il server. */
const applica = async (su = db) => {
  await su.exec("begin");
  await su.exec(migrazione);
  await su.exec("commit");
};

const LETTURE: [string, string, Record<string, string>][] = [
  ["service_role", INGRESSO, {}],
  ["service_role", CONTROLLO, {}],
  ["interno", INGRESSO, {}],
  ["interno", COPIA, {}],
  ["interno", "select * from private.economia order by id", {}],
  ["authenticated", MARGINI, { utente: UTENTE, costi: "si" }],
  ["authenticated", MARGINI, { utente: UTENTE }],
  ["authenticated", PROIEZIONE, { utente: UTENTE }],
  ["service_role", MARGINI, { costi: "si" }],
];
const tutte = async () => {
  const esiti: unknown[] = [];
  for (const [ruolo, lettura, impostazioni] of LETTURE) esiti.push([ruolo, lettura, await legge(ruolo, lettura, impostazioni)]);
  return esiti;
};

let letturePrima: unknown[];
let permessiPrima: string[];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(CONTROLLO_COMMERCIALE);
  await db.exec(CHI_LA_USA);
  letturePrima = await tutte();
  permessiPrima = await permessi();
  await applica();
});
afterAll(() => db?.close());

describe("Il costo degli acquisti di una commessa è un conto interno", () => {
  it("chi è collegato non lo chiama da sé, neanche passando dal controllo commerciale", async () => {
    for (const impostazioni of [{ utente: UTENTE }, { utente: UTENTE, costi: "si" }, { utente: UTENTE, regole: "si" }]) {
      for (const lettura of [INGRESSO, CONTROLLO, COPIA]) {
        expect(await legge("authenticated", lettura, impostazioni), lettura).toBe("42501");
      }
    }
    for (const lettura of [INGRESSO, CONTROLLO, COPIA]) expect(await legge("anon", lettura), lettura).toBe("42501");
  });

  it("servizio, conti interni e letture col permesso hanno le stesse righe di prima", async () => {
    expect(await tutte()).toEqual(letturePrima);
    // Le letture di prima sono piene: due liste vuote sarebbero uguali senza dimostrare niente.
    expect(await legge("service_role", INGRESSO)).toHaveLength(2);
    expect(await legge("authenticated", MARGINI, { utente: UTENTE, costi: "si" }))
      .toEqual([{ id: COMMESSA, costo: "150.5" }, { id: ALTRA, costo: "7" }]);
  });

  it("registrare un ordine da collegati rivaluta ancora il margine", async () => {
    await db.exec("begin");
    try {
      await db.query("select set_config('t.utente', $1, true)", [UTENTE]);
      await db.exec("set local role authenticated");
      await db.exec(`insert into public.purchase_orders values (4, '${COMMESSA}', 9.5)`);
      await db.exec("reset role");
      expect((await db.query("select costo from public.margini")).rows).toEqual([{ costo: "160.0" }]);
    } finally {
      await db.exec("rollback");
    }
  });

  it("cambia solo quei tre permessi, e applicata due volte non cambia altro", async () => {
    const dopo = await permessi();
    const cambiate = permessiPrima.filter((riga) => !dopo.includes(riga)).map((riga) => riga.split("(")[0]);
    expect(cambiate.sort()).toEqual([`commercial_guard_rpc_${N}`, "marginalita_costo_oda", `private.commercial_raw_rpc_${N}`]);
    // Il testo è lo stesso: è cambiato solo l'elenco di chi può eseguirla.
    const testi = (elenco: string[]) => elenco.map((riga) => riga.replace(/ [^ ]*$/, ""));
    expect(testi(dopo)).toEqual(testi(permessiPrima));
    await applica();
    expect(await permessi()).toEqual(dopo);
  });

  it("il numero delle copie si legge dal database, e senza controllo commerciale davanti si chiude lo stesso", async () => {
    expect(migrazione).not.toMatch(/rpc_\d/);
    const semplice = new PGlite();
    try {
      await semplice.exec(BASE);
      await semplice.exec(`create function public.marginalita_costo_oda${firma} language sql stable security definer set search_path to '' as $$ ${righe} $$;`);
      expect(await legge("authenticated", INGRESSO, { utente: UTENTE }, semplice)).toHaveLength(2);
      await applica(semplice);
      expect(await legge("authenticated", INGRESSO, { utente: UTENTE }, semplice)).toBe("42501");
      expect(await legge("anon", INGRESSO, {}, semplice)).toBe("42501");
      expect(await legge("service_role", INGRESSO, {}, semplice)).toHaveLength(2);
    } finally {
      await semplice.close();
    }
  });
});

describe("Resta chiuso", () => {
  /** Il testo senza i commenti: una frase che nomina la funzione non la riapre. */
  const pulito = (sql: string) => sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\n]*/g, " ");
  const successive = readdirSync(CARTELLA)
    .filter((f) => /^\d{14}_.+\.sql$/.test(f) && f > MIGRAZIONE)
    .map((nome) => ({ nome, testo: pulito(readFileSync(join(CARTELLA, nome), "utf8")) }));
  const riapre = (testo: string) =>
    /grant\s[^;]*\bmarginalita_costo_oda\s*\(\s*uuid\s*\)[^;]*\bto\b[^;]*\b(authenticated|anon|public)\b/i.test(testo) ||
    // Rifatta da capo prende i permessi predefiniti: chi lo fa li toglie di nuovo nella stessa migrazione.
    (/drop\s+function\s+(if\s+exists\s+)?(public\.)?marginalita_costo_oda\s*\(\s*(p_order_id\s+)?uuid\s*\)/i.test(testo) &&
      !/revoke\s[^;]*\bmarginalita_costo_oda\s*\(\s*uuid\s*\)[^;]*\bfrom\b[^;]*\bauthenticated\b/i.test(testo));

  it("nessuna migrazione successiva la riapre", () => {
    expect(successive.filter(({ testo }) => riapre(testo)).map(({ nome }) => nome)).toEqual([]);
  });

  it("il controllo riconosce chi la riaprirebbe", () => {
    expect(riapre("grant execute on function public.marginalita_costo_oda(uuid) to authenticated, service_role;")).toBe(true);
    expect(riapre("drop function if exists public.marginalita_costo_oda(uuid); create function public.marginalita_costo_oda(uuid) returns int;")).toBe(true);
    expect(riapre("grant execute on function public.marginalita_costo_oda(uuid) to service_role;")).toBe(false);
    expect(riapre("drop function public.marginalita_costo_oda(uuid); revoke all on function public.marginalita_costo_oda(uuid) from public, anon, authenticated;")).toBe(false);
  });
});
