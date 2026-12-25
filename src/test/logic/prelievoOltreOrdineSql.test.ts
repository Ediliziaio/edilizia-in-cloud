// Migrazione 20300125090200 su un Postgres vero (PGlite), con il pezzo di formula vero della vista del
// margine: la merce dell'ordine uscita sulla sua riga non copre anche un altro prelievo. Ogni caso si
// prova tre volte nel database (vista e due funzioni) e una nell'app: i numeri devono essere gli stessi.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { economiaFasi, type MovimentoMagazzino, type RigaContrattoFase } from "@/lib/orders/economiaFasi";

const MIGRAZIONE = readFileSync("supabase/migrations/20300125090200_prelievo_oltre_l_ordine_si_paga.sql", "utf8");
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [COMMESSA, GRES, COLLA, SCHEDA, ALTRA] = [1, 2, 3, 4, 5].map(id);
let db: PGlite;

/** La vista com'era in main: copiata da pg_get_viewdef, senza le voci che qui non contano. */
const VISTA = `
  select o.id,
    ( SELECT sum(co.importo) AS sum FROM marginalita_costo_oda(o.id) co(order_id, importo)) AS costo_acquisti,
    ( SELECT GREATEST(sum(x.costo), 0::numeric) AS "greatest"
      FROM ( SELECT u.costo - CASE WHEN u.netto > 0::numeric AND u.da_oda > 0::numeric THEN LEAST(u.da_oda, u.netto) * u.costo / u.netto ELSE 0::numeric END AS costo
        FROM ( SELECT wm.stock_item_id,
            sum(CASE WHEN wm.movement_type = 'scarico'::text THEN wm.quantity * COALESCE(wm.unit_cost, 0::numeric)
              WHEN wm.movement_type = 'carico'::text AND wm.rientro_commessa THEN (- wm.quantity) * COALESCE(wm.unit_cost, 0::numeric) ELSE 0::numeric END) AS costo,
            sum(CASE WHEN wm.movement_type = 'scarico'::text THEN wm.quantity
              WHEN wm.movement_type = 'carico'::text AND wm.rientro_commessa THEN - wm.quantity ELSE 0::numeric END) AS netto,
            sum(CASE WHEN wm.movement_type = 'carico'::text AND NOT COALESCE(wm.rientro_commessa, false) AND wm.order_item_id IS NULL THEN wm.quantity ELSE 0::numeric END) AS da_oda
          FROM warehouse_movements wm
            LEFT JOIN oda_copertura_righe(o.id) cov(order_item_id, order_id, coperta, valore_oda) ON cov.order_item_id = wm.order_item_id AND cov.order_id = wm.order_id
          WHERE wm.order_id = o.id AND (wm.movement_type = ANY (ARRAY['carico'::text, 'scarico'::text])) AND cov.order_item_id IS NULL
          GROUP BY wm.stock_item_id) u) x) AS costo_materiali_magazzino
  from orders o`;

/** Le due funzioni contengono la vista parola per parola, con i lettori privati: come in produzione. */
const FUNZIONI = `do $crea$ declare v text; begin
  perform set_config('search_path','',true);
  v := rtrim(pg_get_viewdef('private.office_order_economics_base'::regclass,true), E' ;\\n\\r\\t');
  v := replace(replace(v,'public.oda_copertura_righe(o.id)','private.commercial_raw_rpc_777(o.id)'),'public.marginalita_costo_oda(o.id)','private.commercial_raw_rpc_778(o.id)');
  execute 'create function private.office_order_economics_projection() returns table(id uuid, costo_acquisti numeric, costo_materiali_magazzino numeric) language sql stable security definer set search_path='''' as $f$ '||v||' $f$';
  execute 'create function public.ordine_margine_valuta(uuid,text) returns numeric language plpgsql security definer set search_path=public as $f$ declare m record; begin select * into m from ('||v||') q where q.id=$1; return m.costo_materiali_magazzino; end $f$';
end $crea$;`;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema private; create role anon; create role authenticated;
    create table orders(id uuid primary key);
    create table warehouse_movements(order_id uuid, order_item_id uuid, stock_item_id uuid, movement_type text, quantity numeric, unit_cost numeric, rientro_commessa boolean, notes text);
    create function private.commercial_raw_rpc_777(uuid) returns table(order_item_id uuid, order_id uuid, coperta numeric, valore_oda numeric) language sql stable as $$ select '${GRES}'::uuid, $1, 30::numeric, 600::numeric $$;
    create function private.commercial_raw_rpc_778(uuid) returns table(order_id uuid, importo numeric) language sql stable as $$ select $1, 600::numeric $$;
    create function public.oda_copertura_righe(uuid) returns table(order_item_id uuid, order_id uuid, coperta numeric, valore_oda numeric) language plpgsql stable as $$ begin return query select * from private.commercial_raw_rpc_777($1); end $$;
    create function public.marginalita_costo_oda(uuid) returns table(order_id uuid, importo numeric) language plpgsql stable as $$ begin return query select * from private.commercial_raw_rpc_778($1); end $$;
    create view private.office_order_economics_base as ${VISTA};
    begin; ${FUNZIONI} commit;
    revoke all on function private.office_order_economics_projection() from public;
    grant execute on function private.office_order_economics_projection() to authenticated;
    insert into orders values ('${COMMESSA}');
  `);
}, 60_000);
afterAll(() => db?.close());
beforeEach(() => db.exec("truncate warehouse_movements"));

const muovi = (movement_type: "carico" | "scarico", quantity: number, altro: Partial<MovimentoMagazzino> = {}): MovimentoMagazzino =>
  ({ order_item_id: null, stock_item_id: SCHEDA, movement_type, quantity, unit_cost: 20, rientro_commessa: false, notes: null, ...altro });
const sulGres = { order_item_id: GRES };
const rientro = { rientro_commessa: true };

/** Quanto costa il magazzino oltre all'ordine: nelle tre letture del database, che devono concordare. */
async function nelDatabase(movimenti: MovimentoMagazzino[]) {
  await db.exec("truncate warehouse_movements");
  for (const m of movimenti) {
    await db.query("insert into warehouse_movements values ($1,$2,$3,$4,$5,$6,$7,$8)",
      [COMMESSA, m.order_item_id, m.stock_item_id, m.movement_type, m.quantity, m.unit_cost, m.rientro_commessa, m.notes]);
  }
  const { rows: [r] } = await db.query<{ vista: string; proiezione: string; valuta: string }>(`select
    (select costo_materiali_magazzino from private.office_order_economics_base) vista,
    (select costo_materiali_magazzino from private.office_order_economics_projection()) proiezione,
    public.ordine_margine_valuta('${COMMESSA}','x') valuta`);
  expect([Number(r.proiezione), Number(r.valuta)]).toEqual([Number(r.vista), Number(r.vista)]);
  return Number(r.vista);
}

/** La stessa cosa nell'app: il totale meno quello che danno le sole righe dell'ordine (ordine e suoi resi). */
function nellApp(movimenti: MovimentoMagazzino[]) {
  const materiali = (scelti: MovimentoMagazzino[]) => {
    const e = economiaFasi({
      fasi: [],
      righe: [GRES, COLLA].map((riga): RigaContrattoFase => ({ id: riga, phase_id: null, quantity: 30, unit_price: null, discount_percent: null, purchase_price: 20, standard_cost: null })),
      assegnazioni: [], acquisti: [{ order_item_id: GRES, quantity: 30, line_total: 600 }], movimenti: scelti,
    });
    return e.totaleFasi.consuntivo.materiali + e.senzaFase.consuntivo.materiali;
  };
  return Math.round((materiali(movimenti) - materiali(movimenti.filter((m) => m.order_item_id === GRES))) * 100) / 100;
}

const CASI: Array<[string, MovimentoMagazzino[], number]> = [
  ["ordine posato sulla sua riga e altri 10 mq presi dalla scorta: i 10 si pagano",
    [muovi("carico", 30), muovi("scarico", 30, sulGres), muovi("scarico", 10)], 200],
  ["metà posata sulla riga, metà presa senza riga: è tutta merce dell'ordine",
    [muovi("carico", 30), muovi("scarico", 15, sulGres), muovi("scarico", 15)], 0],
  ["tornata dal cantiere e ripresa senza riga: il reso ha già ridotto l'ordine, qui si paga",
    [muovi("carico", 30), muovi("scarico", 30, sulGres), muovi("carico", 5, { ...sulGres, ...rientro }), muovi("scarico", 5)], 100],
  ["arrivi registrati in due modi, con e senza riga: coprono tutti e due",
    [muovi("carico", 20, sulGres), muovi("carico", 30), muovi("scarico", 20, sulGres), muovi("scarico", 30)], 0],
  ["quota passata a un'altra riga: è la stessa merce",
    [muovi("carico", 30), muovi("scarico", 10, sulGres),
      muovi("carico", 4, { ...sulGres, ...rientro, notes: "Divisione tra le fasi: bagno" }),
      muovi("scarico", 4, { order_item_id: COLLA, notes: "Divisione tra le fasi: bagno" })], 0],
  ["solo prelievi senza riga: come prima",
    [muovi("carico", 30), muovi("scarico", 35)], 100],
  ["un altro articolo di magazzino non è coperto dal gres",
    [muovi("carico", 30), muovi("scarico", 10, { stock_item_id: ALTRA })], 200],
  ["solo movimenti sulla riga dell'ordine: niente in più",
    [muovi("carico", 30), muovi("scarico", 30, sulGres)], 0],
];

describe("prelievi di magazzino e merce già pagata con l'ordine", () => {
  it("prima della migrazione i 10 mq della scorta non li pagava nessuno", async () => {
    expect(await nelDatabase(CASI[0][1])).toBe(0);
  });

  describe("dopo la migrazione", () => {
    beforeAll(async () => { await db.exec(`begin; ${MIGRAZIONE} commit;`); });

    it.each(CASI)("%s", async (_caso, movimenti, atteso) => {
      expect(await nelDatabase(movimenti)).toBe(atteso);
      expect(nellApp(movimenti)).toBe(atteso);
    });

    it("rilanciarla non cambia niente, e i permessi restano quelli", async () => {
      const foto = async () => (await db.query(`select pg_get_viewdef('private.office_order_economics_base'::regclass) vista,
        (select string_agg(p.proname||p.prosrc||coalesce(p.proacl::text,'')||p.prosecdef||coalesce(p.proconfig::text,''),'|' order by p.proname) from pg_proc p
          where p.proname in ('office_order_economics_projection','ordine_margine_valuta')) funzioni`)).rows[0];
      const prima = await foto();
      expect(String((prima as { funzioni: string }).funzioni)).toContain("authenticated=X");
      await db.exec(`begin; ${MIGRAZIONE} commit;`);
      expect(await foto()).toEqual(prima);
    });
  });

  it("si ferma se la formula non è quella che conosce", async () => {
    const altro = new PGlite();
    try {
      await altro.exec("create schema private; create view private.office_order_economics_base as select 1 as costo_materiali_magazzino");
      await expect(altro.exec(`begin; ${MIGRAZIONE} commit;`)).rejects.toThrow("Prelievi di magazzino inattesi");
    } finally { await altro.close(); }
  });
});
