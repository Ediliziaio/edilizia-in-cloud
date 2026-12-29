// Migrazione 20300125090300 su un Postgres vero (PGlite), sopra la scala dei materiali presa dalla sua migrazione: elenco,
// lista della spesa, riquadri e pastiglie del Magazzino leggono lo stato che dicono ordini e bolle, non quello scritto.
import { PGlite } from "@electric-sql/pglite";
import { readdirSync, readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { statoMateriale } from "@/lib/distinta/statoMateriale";
import { planMaterial, type ProcurementCoverage } from "@/lib/orders/materialProcurement";

const leggi = (nome: string) => readFileSync(`supabase/migrations/${nome}.sql`, "utf8");
const MIGRAZIONE = leggi("20300125090300_magazzino_stato_vero_della_merce");
// 29/12/2026: l'elenco legge ogni riga dal suo id. Tutte le prove qui sotto girano sulla versione nuova.
const UNA_LETTURA = (() => {
  const nome = "magazzino_scadenzario_una_lettura.sql";
  const pubblicata = readdirSync("supabase/migrations").find((f) => f.endsWith(`_${nome}`));
  const testo = readFileSync(pubblicata ? `supabase/migrations/${pubblicata}` : `supabase/migrations-pending/${nome}`, "utf8");
  return testo.slice(testo.indexOf("CREATE OR REPLACE FUNCTION public.magazzino_righe"), testo.indexOf("DO $migrazione$"));
})();
const SCALA = /create function public\._materiali_riconciliazione_righe\([\s\S]*?\n\$[a-z]*\$;/.exec(leggi("20281222200000_fabbisogno_date_promemoria"))![0];
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [AZIENDA, NORD, SUD, NORDEST, SUDOVEST, SENZA, CESTINO, ALTRA, APERTA, CHIUSA, CLIENTE] = Array.from({ length: 11 }, (_, i) => id(i + 1));
let db: PGlite;
let n = 100;

type Prova = {
  commessa?: string; scritto?: string; natura?: string; evasione?: string; unita?: string;
  /** Il ricevuto scritto sulla riga; con `scorta`, quanto è messo da parte dal magazzino. */
  arrivata?: number; scorta?: number;
  ordine?: [stato: string, ricevuta: number, magazzino?: string]; ordinati?: number;
  /** L'arrivo registrato dall'ordine, senza bolla: l'articolo di magazzino lo sa solo la riga dell'ordine. */
  articoloSullOrdine?: boolean;
  /** Il carico porta la riga di commessa (ricezione a mano dal Magazzino). */
  caricoConRiga?: boolean;
  consegna?: "cantiere" | "magazzino"; mossa?: boolean; uscita?: number; rientro?: number;
};
/** Una riga da 10 pezzi a 2 € con, se servono, il suo ordine, la consegna della bolla e un'uscita dal magazzino. */
async function riga({ commessa = NORDEST, scritto = "da_ordinare", natura = "materiale", evasione = "not_started", unita = "pz", arrivata = 0, scorta, ordine, ordinati = 10,
  articoloSullOrdine = false, caricoConRiga = false, consegna, mossa = false, uscita, rientro }: Prova): Promise<string> {
  const [r, po, poi, scheda, movimento] = [++n, ++n, ++n, ++n, ++n].map(id);
  const mosse = "insert into warehouse_movements(id, company_id, stock_item_id, movement_type, quantity, order_id, order_item_id, rientro_commessa) values";
  await db.exec(`insert into order_items(id, order_id, name, quantity, purchase_price, status, natura_riga, fulfillment_status, quantity_received, stock_item_id, warehouse_supply_quantity)
    values ('${r}','${commessa}','Riga ${n}',10,2,'${scritto}','${natura}','${evasione}',${arrivata},${scorta ? `'${scheda}',${scorta}` : "null,null"});`);
  if (ordine) await db.exec(`
    insert into purchase_orders(id, status, delivery_warehouse_id) values ('${po}','${ordine[0]}',${ordine[2] ? `'${ordine[2]}'` : "null"});
    insert into purchase_order_items(id, purchase_order_id, order_item_id, quantity, quantity_received, unit_of_measure, stock_item_id)
      values ('${poi}','${po}','${r}',${ordinati},${ordine[1]},'${unita}',${articoloSullOrdine ? `'${scheda}'` : "null"});`);
  if (consegna === "magazzino") await db.exec(`${mosse} ('${movimento}','${AZIENDA}','${scheda}','carico',10,${mossa ? `'${commessa}'` : "null"},null,false);`);
  if (caricoConRiga) await db.exec(`${mosse} ('${movimento}','${AZIENDA}','${scheda}','carico',10,null,'${r}',false);`);
  if (consegna) await db.exec(`insert into ddt_consegne(id, company_id, order_item_id, stock_item_id, movimento_id, tipo, destinazione, quantita, purchase_order_item_id)
    values (gen_random_uuid(),'${AZIENDA}','${r}',${consegna === "magazzino" ? `'${scheda}','${movimento}'` : "null,null"},'ingresso','${consegna}',10,${ordine ? `'${poi}'` : "null"});`);
  if (uscita) await db.exec(`${mosse} (gen_random_uuid(),'${AZIENDA}','${scheda}','scarico',${uscita},'${commessa}',null,false);`);
  if (rientro) await db.exec(`${mosse} (gen_random_uuid(),'${AZIENDA}','${scheda}','carico',${rientro},'${commessa}',null,true);`);
  return r;
}
const daComprare = async (r: string) => Number((await db.query<{ da_comprare: string }>("select da_comprare from public.magazzino_righe($1) where id = $2", [AZIENDA, r])).rows[0]?.da_comprare);
const stato = async (r: string) => (await db.query<{ status: string }>("select status from public.magazzino_righe($1) where id = $2", [AZIENDA, r])).rows[0]?.status;
type Numeri = Record<string, { n: number; commesse: number; valore?: number }>;
const riepilogo = async (magazzino: string | null = null) => (await db.query<{ r: { righe: Numeri; articoli: { valore: number } } }>("select public.magazzino_riepilogo($1, $2) r", [AZIENDA, magazzino])).rows[0].r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema private; create schema auth; grant usage on schema private, auth to authenticated, anon;
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('prova.utente', true), '')::uuid $$;
    create function public.user_can_access_company(p uuid) returns boolean language sql stable as $$ select current_setting('prova.azienda', true) = p::text $$;
    create function public.utente_senza_costi_ufficio() returns boolean language sql stable as $$ select coalesce(current_setting('prova.senza_costi', true), '') = 'si' $$;
    create function public.materiale_anticipo_tipico(text) returns integer language sql immutable as 'select null::integer';
    create function public.acquisti_materiali_da_ordinare(uuid) returns table(id uuid) language sql stable as 'select null::uuid where false';
    create table orders(id uuid primary key, company_id uuid, order_code text, deleted_at timestamptz, expected_date date, work_start_date date, work_end_date date, warehouse_arrival_date date, destination_warehouse_id uuid, current_status_id uuid, customer_id uuid);
    create table profiles(id uuid primary key, first_name text, last_name text);
    create table order_items(id uuid primary key, order_id uuid, phase_id uuid, name text, unita_misura text, supplier_id uuid, supplier_rfq_item_id uuid, status text, natura_riga text, fulfillment_status text, quantity numeric, purchase_price numeric, data_fabbisogno date, description text, product_code text, notes text, created_at timestamptz default now(), updated_at timestamptz default now(), section_id uuid, destination_warehouse_id uuid, stock_item_id uuid, warehouse_reserved_quantity numeric, standard_cost numeric, quantity_received numeric, warehouse_supply_quantity numeric);
    create table order_statuses(id uuid, company_id uuid, position integer);
    create table order_work_phases(id uuid, name text, start_date date, esecuzione text);
    create table materiali_fasi_validazione(phase_id uuid, stato text);
    create table suppliers(id uuid, name text, lead_time_days integer);
    create table company_acquisti_impostazioni(company_id uuid, giorni_consegna_predefiniti integer);
    create table purchase_orders(id uuid, status text, delivery_warehouse_id uuid);
    create table purchase_order_items(id uuid default gen_random_uuid(), purchase_order_id uuid, order_item_id uuid, stock_item_id uuid, quantity numeric, quantity_received numeric, unit_of_measure text);
    create table warehouse_movements(id uuid, company_id uuid, stock_item_id uuid, movement_type text, quantity numeric, order_id uuid, order_item_id uuid, rientro_commessa boolean not null default false);
    create table ddt_consegne(id uuid, company_id uuid, order_item_id uuid, stock_item_id uuid, movimento_id uuid, tipo text, destinazione text, quantita numeric, purchase_order_item_id uuid);
    create table warehouse_stock(id uuid default gen_random_uuid(), company_id uuid, warehouse_id uuid, quantity numeric, unit_cost numeric, min_stock_level numeric, quantity_available numeric, quantity_reserved numeric);
    alter table orders add client_name text, add client_company text; alter table profiles add business_name text; alter table purchase_orders add supplier_id uuid;
    ${SCALA}
    insert into order_statuses values ('${APERTA}','${AZIENDA}',1), ('${CHIUSA}','${AZIENDA}',9);
    insert into orders(id, company_id, expected_date, destination_warehouse_id, current_status_id, deleted_at) values
      ('${NORDEST}','${AZIENDA}',current_date - 30,'${NORD}','${APERTA}',null), ('${SUDOVEST}','${AZIENDA}',current_date + 3,'${SUD}','${CHIUSA}',null),
      ('${SENZA}','${AZIENDA}',current_date + 3,null,null,null), ('${CESTINO}','${AZIENDA}',null,null,null,now());
    insert into profiles values ('${CLIENTE}','Anna','Verdi'); update orders set customer_id = '${CLIENTE}', order_code = 'O-1', warehouse_arrival_date = date '2026-12-20' where id = '${NORDEST}';
    insert into warehouse_stock(company_id, warehouse_id, quantity, unit_cost) values ('${AZIENDA}','${NORD}',4,2.5), ('${AZIENDA}','${SUD}',1,100);
    begin; ${MIGRAZIONE} commit;`);
  const primaDiOggi = (await db.query<{ d: string }>("select pg_get_functiondef('public.magazzino_righe(uuid)'::regprocedure) d")).rows[0].d;
  await db.exec(primaDiOggi.replace("public.magazzino_righe(", "public.magazzino_righe_prima("));
  await db.exec(`begin; ${UNA_LETTURA} commit;`);
}, 60_000);
afterAll(() => db?.close());

describe("lo stato della merce lo dicono ordini e bolle", () => {
  const casi: [string, Prova, string][] = [
    ["senza ordini resta da ordinare", {}, "da_ordinare"],
    ["un ordine in bozza non è ancora un ordine", { ordine: ["bozza", 0] }, "da_ordinare"],
    ["un ordine annullato non conta", { ordine: ["annullato", 0] }, "da_ordinare"],
    ["ordinata: chi compra non la riordina", { ordine: ["inviato", 0] }, "ordinato"],
    ["arrivata a metà è ancora in arrivo dal fornitore", { ordine: ["parziale", 4], consegna: "cantiere" }, "ordinato"],
    ["consegnata in cantiere", { ordine: ["ricevuto", 10], consegna: "cantiere" }, "in_cantiere"],
    ["arrivata in magazzino", { ordine: ["ricevuto", 10], consegna: "magazzino", mossa: true }, "in_magazzino"],
    ["arrivata in magazzino prima che il movimento portasse la commessa", { ordine: ["ricevuto", 10], consegna: "magazzino" }, "in_magazzino"],
    ["uscita in parte: il resto è ancora in magazzino", { ordine: ["ricevuto", 10], consegna: "magazzino", mossa: true, uscita: 6 }, "in_magazzino"],
    ["uscita tutta: è in cantiere", { ordine: ["ricevuto", 10], consegna: "magazzino", mossa: true, uscita: 10 }, "in_cantiere"],
    ["ricevuta senza bolla da un ordine per il magazzino", { ordine: ["ricevuto", 10, NORD] }, "in_magazzino"],
    ["la stessa, poi spedita", { ordine: ["ricevuto", 10, NORD], evasione: "shipped" }, "in_cantiere"],
    ["ricevuta senza bolla da un ordine per il cantiere", { ordine: ["ricevuto", 10] }, "in_cantiere"],
    ["quello che si è scritto più avanti resta", { scritto: "installato", ordine: ["inviato", 0] }, "installato"],
    ["una prenotazione non torna indietro", { scritto: "prenotato" }, "prenotato"],
    // Un ordine non è mai obbligatorio: la bolla caricata senza ordine porta la merce lo stesso.
    ["consegnata in cantiere con una bolla senza ordine", { arrivata: 10, consegna: "cantiere", evasione: "received" }, "in_cantiere"],
    ["arrivata solo in parte senza ordine: il resto è da ordinare", { arrivata: 4, consegna: "cantiere" }, "da_ordinare"],
    ["ricevuta a mano in magazzino, senza ordine", { arrivata: 10, evasione: "received", caricoConRiga: true }, "in_magazzino"],
    ["la stessa, poi uscita tutta", { arrivata: 10, evasione: "received", caricoConRiga: true, uscita: 10 }, "in_cantiere"],
    ["tutta messa da parte dalla scorta", { scorta: 10, evasione: "received" }, "in_magazzino"],
    ["messa da parte e già portata in cantiere", { scorta: 10, evasione: "received", uscita: 10 }, "in_cantiere"],
    ["messa da parte solo in parte: il resto è da ordinare", { scorta: 4, evasione: "received" }, "da_ordinare"],
    ["una parte dalla scorta e il resto da un ordine arrivato", { scorta: 4, ordinati: 6, ordine: ["ricevuto", 6], consegna: "cantiere" }, "in_magazzino"],
    // Arrivi registrati dall'ordine, senza bolla.
    ["ordine per il magazzino arrivato in parte: questa riga c'è tutta", { ordine: ["parziale", 10, NORD] }, "in_magazzino"],
    ["l'ordine non dice il magazzino, ma la riga dell'ordine sì", { ordine: ["ricevuto", 10], articoloSullOrdine: true }, "in_magazzino"],
    ["entrata dall'ordine e uscita tutta", { ordine: ["ricevuto", 10, NORD], articoloSullOrdine: true, uscita: 10 }, "in_cantiere"],
    ["uscita e poi rientrata: è di nuovo in magazzino", { ordine: ["ricevuto", 10, NORD], articoloSullOrdine: true, uscita: 10, rientro: 10 }, "in_magazzino"],
    // Stati scritti dal cantiere: il Magazzino non li mostra, e non sono «da ordinare».
    ["in lavorazione dal fornitore è ordinata", { scritto: "in_lavorazione" }, "ordinato"],
    ["in produzione dal fornitore è ordinata", { scritto: "in_produzione" }, "ordinato"],
    ["segnata disponibile è in magazzino", { scritto: "disponibile" }, "in_magazzino"],
    ["nata da una bolla in cantiere, senza quantità ricevuta", { scritto: "in_cantiere" }, "in_cantiere"],
  ];
  it.each(casi)("%s", async (_, prova, atteso) => { expect(await stato(await riga(prova))).toBe(atteso); });

  it.each<[string, Prova, number]>([
    ["niente di arrivato: tutto il previsto", {}, 10],
    ["una bozza non è ancora un ordine", { ordine: ["bozza", 0] }, 10],
    ["ordinata in parte: il resto", { ordine: ["inviato", 0], ordinati: 4 }, 6],
    ["ordinata tutta", { ordine: ["inviato", 0] }, 0],
    ["arrivata in parte senza ordine", { arrivata: 4, consegna: "cantiere" }, 6],
    ["la stessa consegna scrive la riga e l'ordine: si conta una volta", { arrivata: 4, ordine: ["parziale", 4], ordinati: 4, consegna: "cantiere" }, 6],
    ["una parte dalla scorta", { scorta: 4 }, 6],
    ["arrivata tutta", { arrivata: 10, consegna: "cantiere" }, 0],
    ["ordine in un'altra unità: la differenza non si inventa", { ordine: ["inviato", 0], ordinati: 3, unita: "rotoli" }, 0],
  ])("da comprare — %s", async (_, prova, atteso) => { expect(await daComprare(await riga(prova))).toBe(atteso); });

  // La riga può portare un fornitore che non è quello che ha vinto: in Magazzino si chiama chi ha l'ordine.
  it("il fornitore è quello dell'ordine solo se la riga è tutta ordinata a uno", async () => {
    const [SCRITTO, UNO, DUE] = [id(90), id(91), id(92)];
    const fornitore = async (ordini: [chi: string | null, quanti: number, stato?: string][]) => {
      const r = await riga({});
      await db.exec(`update order_items set supplier_id = '${SCRITTO}' where id = '${r}'`);
      for (const [chi, quanti, come = "inviato"] of ordini) {
        const po = id(++n);
        await db.exec(`insert into purchase_orders(id, status, supplier_id) values ('${po}','${come}',${chi ? `'${chi}'` : "null"});
          insert into purchase_order_items(purchase_order_id, order_item_id, quantity, quantity_received, unit_of_measure) values ('${po}','${r}',${quanti},0,'pz');`);
      }
      return (await db.query<{ supplier_id: string }>("select supplier_id from public.magazzino_righe($1) where id = $2", [AZIENDA, r])).rows[0].supplier_id;
    };
    expect(await fornitore([])).toBe(SCRITTO);
    expect(await fornitore([[UNO, 10]])).toBe(UNO);
    expect(await fornitore([[UNO, 4], [UNO, 6]])).toBe(UNO);
    expect(await fornitore([[UNO, 4]])).toBe(SCRITTO); // manca ancora merce: da chi comprarla lo dice la riga
    expect(await fornitore([[UNO, 4], [DUE, 6]])).toBe(SCRITTO);
    expect(await fornitore([[UNO, 10, "annullato"]])).toBe(SCRITTO);
    expect(await fornitore([[UNO, 10, "annullato"], [DUE, 10]])).toBe(DUE);
  });

  it("lavorazioni e commesse nel cestino non sono merce", async () => {
    expect(await stato(await riga({ natura: "lavorazione" }))).toBeUndefined();
    expect(await stato(await riga({ commessa: CESTINO }))).toBeUndefined();
  });
});

// La stessa regola sta nella pagina (planMaterial, statoMateriale) e nel database: qui si provano tutte le combinazioni di
// stato scritto, arrivi, scorta e ordini, e le due devono dire la stessa cosa. Se ne cambia una sola, si rompe qui.
describe("la scala dei materiali: pagina e database dicono la stessa cosa", () => {
  it("per ogni combinazione di stato scritto, arrivi, scorta e ordini", async () => {
    const COMMESSA = id(60);
    const ordini: [string, number, number][][] = [[], [["bozza", 10, 0]], [["inviato", 4, 0]], [["parziale", 6, 4]], [["ricevuto", 10, 10]], [["annullato", 10, 10]], [["ricevuto", 6, 6], ["bozza", 2, 0]]];
    const casi = ["da_ordinare", "ordinato", "in_lavorazione", "in_magazzino", "in_cantiere", "prenotato", "installato"].flatMap((status) => [0, 4, 10].flatMap((quantity_received) =>
      [null, 4, 10].flatMap((warehouse_supply_quantity) => ordini.flatMap((righeOrdine) => (["pz", "rotoli"] as const).flatMap((unitaOrdine) => [null, "pz"].map((unita_misura) =>
        ({ id: id(++n), name: "Riga", quantity: 10, status, quantity_received, warehouse_supply_quantity, stock_item_id: warehouse_supply_quantity ? id(61) : null, unita_misura, righeOrdine, unitaOrdine })))))));
    const copertura = casi.flatMap((c) => c.righeOrdine.map(([status, quantity, quantity_received]): ProcurementCoverage => ({
      id: id(++n), order_item_id: c.id, quantity, quantity_received, unit_of_measure: c.unitaOrdine, purchase_orders: { id: id(n), oda_number: `ODA-${n}`, status } })));
    const testo = (v: string | null) => (v == null ? "null" : `'${v}'`);
    await db.exec(`insert into orders(id, company_id) values ('${COMMESSA}','${AZIENDA}');
      insert into order_items(id, order_id, name, quantity, status, natura_riga, unita_misura, quantity_received, stock_item_id, warehouse_supply_quantity) values
        ${casi.map((c) => `('${c.id}','${COMMESSA}','Riga',10,'${c.status}','materiale',${testo(c.unita_misura)},${c.quantity_received},${testo(c.stock_item_id)},${c.warehouse_supply_quantity ?? "null"})`).join(",")};
      insert into purchase_orders(id, status) values ${copertura.map((r) => `('${r.purchase_orders.id}','${r.purchase_orders.status}')`).join(",")};
      insert into purchase_order_items(id, purchase_order_id, order_item_id, quantity, quantity_received, unit_of_measure) values
        ${copertura.map((r) => `('${r.id}','${r.purchase_orders.id}','${r.order_item_id}',${r.quantity},${r.quantity_received},'${r.unit_of_measure}')`).join(",")};`);
    const { rows } = await db.query<{ order_item_id: string; residuo: string; stato: string; unita_diversa: boolean }>(
      "select order_item_id, residuo, stato, unita_diversa from public._materiali_riconciliazione_righe($1, $2)", [AZIENDA, COMMESSA]);
    const database = new Map(rows.map((r) => [r.order_item_id, `${r.stato} · mancano ${Number(r.residuo)}${r.unita_diversa ? " · unità diversa" : ""}`]));
    const diversi = casi.flatMap((c) => {
      const righe = copertura.filter((r) => r.order_item_id === c.id);
      const piano = planMaterial(c, righe);
      const pagina = `${statoMateriale(c, righe).stato} · mancano ${piano.remaining}${piano.review?.startsWith("Unità di misura diversa") ? " · unità diversa" : ""}`;
      return pagina === database.get(c.id) ? [] : [{ caso: `${c.status}, arrivati ${c.quantity_received}, scorta ${c.warehouse_supply_quantity}, ordini ${JSON.stringify(c.righeOrdine)} in ${c.unitaOrdine}`, pagina, database: database.get(c.id) }];
    });
    expect(casi).toHaveLength(1764);
    expect(diversi).toEqual([]);
  });

  it("l'elenco nuovo dà le stesse righe di quello di prima, col prezzo e senza", async () => {
    for (const senza of ["", "si"]) {
      await db.query("select set_config('prova.senza_costi',$1,false)", [senza]);
      const [vecchie, nuove] = await Promise.all(["_prima", ""].map(async (f) => (await db.query<{ r: string }>(`select r::text r from public.magazzino_righe${f}($1) r order by 1`, [AZIENDA])).rows));
      expect(vecchie.length).toBeGreaterThan(1_700);
      expect(nuove).toEqual(vecchie);
    }
    await db.query("select set_config('prova.senza_costi','',false)");
  });

  // Con il conto degli ordini in un blocco a parte, il database lo rifaceva per intero a ogni materiale: 1.210 volte sulla Demo, 1,6 secondi.
  it("ogni materiale legge i suoi ordini, non li riconta tutti", async () => {
    const { rows } = await db.query<{ testo: string }>("select pg_get_functiondef('public._materiali_riconciliazione_righe(uuid, uuid)'::regprocedure) testo");
    expect(rows[0].testo).not.toMatch(/copertura/);
    expect(rows[0].testo).toMatch(/left join lateral \(\s+select\s[^;]*?and poi\.order_item_id = r\.id\) c on true/);
  });
});

describe("riquadri e pastiglie", () => {
  beforeAll(async () => {
    await db.exec("truncate order_items, purchase_orders, purchase_order_items, ddt_consegne, warehouse_movements");
    await riga({}); // da ordinare, in ritardo
    await riga({ ordine: ["ricevuto", 10], consegna: "cantiere" }); // arrivata: non è in ritardo
    await riga({ natura: "lavorazione" });
    await riga({ commessa: SUDOVEST, ordine: ["inviato", 0] }); // commessa chiusa
    await riga({ commessa: SENZA, ordine: ["inviato", 0] }); // commessa senza stato: si lavora
  });
  const conti = (r: Numeri) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.n]));

  it("contano le stesse righe dell'elenco", async () => {
    expect(conti((await riepilogo()).righe)).toEqual({ da_ordinare: 1, ordinato: 2, in_magazzino: 0, in_ritardo: 1, da_lavorare: 3, urgenti: 2 });
  });
  it("col magazzino scelto contano la merce delle sue commesse, e le sue giacenze", async () => {
    const nord = await riepilogo(NORD), sud = await riepilogo(SUD);
    expect(conti(nord.righe)).toEqual({ da_ordinare: 1, ordinato: 0, in_magazzino: 0, in_ritardo: 1, da_lavorare: 2, urgenti: 0 });
    expect(nord.righe.da_ordinare).toEqual({ n: 1, commesse: 1, valore: 20 });
    expect(conti(sud.righe)).toMatchObject({ da_ordinare: 0, ordinato: 1, da_lavorare: 0, urgenti: 1 });
    expect([nord.articoli.valore, sud.articoli.valore]).toEqual([10, 100]);
  });
});

describe("chi può leggere", () => {
  const come = async <T>(ruolo: string, azienda: string, leggi: () => Promise<T>): Promise<T> => {
    await db.exec(`set prova.utente = '${id(99)}'; set prova.azienda = '${azienda}'; set role ${ruolo};`);
    try { return await leggi(); } finally { await db.exec("reset role; reset prova.utente; reset prova.azienda;"); }
  };
  const quante = async () => (await db.query<{ n: number }>("select count(*)::int n from public.magazzino_righe($1)", [AZIENDA])).rows[0].n;
  const righe = async () => (await db.query<Record<string, unknown>>("select * from public.magazzino_righe($1) where order_id = $2 order by created_at", [AZIENDA, NORDEST])).rows;

  it("la propria azienda sì, un'altra no, senza accesso niente", async () => {
    await db.exec("grant select on order_items, orders, profiles to authenticated, anon");
    expect(await come("authenticated", AZIENDA, quante)).toBe(4);
    expect(await come("authenticated", ALTRA, quante)).toBe(0);
    await expect(come("anon", AZIENDA, quante)).rejects.toThrow(/permission denied/);
  });

  // Letta da una funzione, la regola che nasconde i costi (costi_solo_con_permesso) si apre: li deve togliere lei.
  it("chi non ha «Costi» vede le righe senza il prezzo d'acquisto, e nessun altro costo esce", async () => {
    const conCosti = await come("authenticated", AZIENDA, righe);
    expect(conCosti.map((r) => Number(r.purchase_price))).toEqual([2, 2]);
    expect(Object.keys(conCosti[0]).filter((c) => /cost|price|amount|prezzo|costo|deposit|balance/.test(c))).toEqual(["purchase_price"]);
    await db.exec("set prova.senza_costi = 'si'");
    try {
      const senza = await come("authenticated", AZIENDA, righe);
      expect(senza.map((r) => r.purchase_price)).toEqual([null, null]);
      expect(senza.map((r) => r.status)).toEqual(conCosti.map((r) => r.status));
      expect((await riepilogo()).righe.da_ordinare.valore).toBe(0);
    } finally { await db.exec("reset prova.senza_costi"); }
  });

  it("date, magazzino e cliente della commessa sono sulla riga: si filtra senza tabelle collegate", async () => {
    const [prima] = await righe();
    expect(prima).toMatchObject({ destination_warehouse_id: NORD, current_status_id: APERTA });
    expect(prima.commessa).toMatchObject({ id: NORDEST, order_code: "O-1", company_id: AZIENDA, warehouse_arrival_date: "2026-12-20", customer: { first_name: "Anna", last_name: "Verdi" } });
    // il nome scritto sulla commessa, quando il cliente non ha una scheda: prima si leggeva «Cliente non disponibile»
    await db.exec(`update orders set client_name = 'Mario Neri', client_company = ' ' where id = '${SENZA}'; update profiles set business_name = 'Verdi S.r.l.'`);
    const nomi = async (o: string) => (await db.query<{ commessa: { client_name: string | null; customer: { business_name: string } | null } }>("select commessa from public.magazzino_righe($1) where order_id = $2", [AZIENDA, o])).rows[0].commessa;
    expect(await nomi(SENZA)).toMatchObject({ client_name: "Mario Neri", customer: null });
    expect(await nomi(NORDEST)).toMatchObject({ client_name: null, customer: { business_name: "Verdi S.r.l." } });
    const senzaCliente = await db.query<{ commessa: { customer: unknown }; arrivo: string | null }>("select commessa, warehouse_arrival_date arrivo from public.magazzino_righe($1) where order_id = $2", [AZIENDA, SENZA]);
    expect(senzaCliente.rows.map((r) => [r.commessa.customer, r.arrivo])).toEqual([[null, null]]);
  });
});
