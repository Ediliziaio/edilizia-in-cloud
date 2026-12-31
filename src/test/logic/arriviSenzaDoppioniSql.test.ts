import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// La stessa consegna entra una volta sola, da qualunque strada. Le funzioni sono quelle vere di
// produzione (fixture), corrette dalla migrazione: carico rapido, scanner ordine, ordine senza bolla, bolla.
const id = (n: number) => `00000000-0000-4000-a000-${String(n).padStart(12, "0")}`;
const [azienda, utente, commessa, fornitore, magazzino, bolla, riga, oda, rigaOda, articolo, bolla2, riga2, magazzino2, altroFornitore, altro] =
  [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].map(id);
const leggi = (f: string) => readFileSync(f, "utf8");
const MIGRAZIONE = leggi("supabase/migrations/20300208100000_arrivi_senza_doppioni.sql");
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.waitReady;
  await db.exec(leggi("src/test/fixtures/ddt_documenti_base.sql"));
  await db.exec(leggi("supabase/migrations/20290214110000_ddt_consegne_materiali.sql"));
  await db.exec(`create schema if not exists private;
    create function private.authorization_magazzino_assert(uuid,text) returns void language sql as $$ select $$;
    create function private.authorization_articoli_assert(uuid,int) returns void language sql as $$ select $$;
    create function public.magazzino_unisci_articoli(uuid,uuid[]) returns void language plpgsql as $$ begin
      perform 1 where (a.internal_code is distinct from t.internal_code); end $$;`);
  await db.exec(leggi("supabase/migrations/20300201191000_magazzino_codici_fornitori.sql"));
  await db.exec(leggi("supabase/migrations/20300201192000_riconoscimento_codici_ricezione.sql"));
  await db.exec(leggi("supabase/migrations/20300207130000_codici_fornitore_imparati.sql"));
  await db.exec(`
    alter table warehouses add column if not exists is_active boolean default true;
    alter table purchase_orders add column if not exists oda_number text, add column if not exists created_at timestamptz default now();
    alter table purchase_order_items add column if not exists description text, add column if not exists line_total numeric, add column if not exists price_pending boolean default false,
      add column if not exists sku text, add column if not exists warehouse_id uuid;
    alter table order_items add column if not exists warehouse_reserved_quantity numeric, add column if not exists created_at timestamptz default now();
    alter table warehouse_stock add column if not exists barcode text, add column if not exists article_family_id uuid, add column if not exists section_id uuid, add column if not exists created_at timestamptz default now();
    create unique index if not exists codice_interno_unico on warehouse_stock(company_id,internal_code) where internal_code is not null;
    create unique index if not exists barcode_unico on warehouse_stock(company_id,barcode) where barcode is not null;
    create table if not exists warehouse_sections(id uuid primary key,company_id uuid,warehouse_id uuid);
    create table if not exists stock_units(id uuid default gen_random_uuid(),company_id uuid,stock_item_id uuid,serial_number text,status text,warehouse_id uuid,section_id uuid,supplier_id uuid,purchase_price numeric,purchase_ddt_ricezione_id uuid,purchase_date date,created_by uuid);
    create table if not exists goods_receipts(company_id uuid,order_item_id uuid,ddt_ricezione_id uuid,quantity_received numeric);
    create table warehouse_oda_scan_receipts_v3(id uuid primary key default gen_random_uuid(),company_id uuid,purchase_order_id uuid,purchase_order_item_id uuid,order_item_id uuid,quantity_received numeric,receipt_date date default current_date,
      warehouse_id uuid,confirmed_by uuid,request_id uuid,notes text,movimento_id uuid,ddt_ricezione_id uuid,unita_snapshot text);
    create table warehouse_receipt_opening_balances_v4(company_id uuid,purchase_order_item_id uuid,quantity numeric,created_at timestamptz default now());
    create table warehouse_receipt_reconciliations_v4(id uuid primary key,company_id uuid,source_hash text,result jsonb);
    create table warehouse_operation_requests(company_id uuid,request_id uuid,actor_id uuid,operation text,payload jsonb,response jsonb,created_at timestamptz not null default now(),primary key(company_id,request_id));
    create table warehouse_scan_events(id uuid primary key default gen_random_uuid(),company_id uuid,user_id uuid,warehouse_id uuid,scanned_code text,scan_format text,scan_type text,resolved_stock_item_id uuid,resolution_status text,supplier_id uuid,purchase_order_id uuid,quantity numeric,
      synced_from_offline boolean default false,offline_client_uuid uuid,created_at timestamptz not null default now());
    create table if not exists company_costs(id uuid default gen_random_uuid());
    create or replace function utente_sola_lettura(uuid) returns boolean language sql as $$select false$$;
    create or replace function fulfillment_status_holds_reserve(text) returns boolean language sql as $$select false$$;
    create function warehouse_access_v2(uuid,text) returns void language sql as $$select$$;
    create function warehouse_location_access_v2(uuid,uuid) returns void language sql as $$select$$;
    create function warehouse_location_access_v3(uuid,uuid) returns void language sql as $$select$$;
    create function warehouse_location_allowed_v3(uuid,uuid) returns boolean language sql as $$select true$$;
    create function riga_e_su_misura(uuid) returns boolean language sql as $$select false$$;
    create function warehouse_effective_reserve_v2(text,numeric,numeric) returns numeric language sql as $$select 0::numeric$$;`);
  const collega = leggi("docs/sql-proposte/collega-ricezione-autonoma-ddt.sql");
  for (const t of ["quote", "esclusioni"]) await db.exec(collega.match(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.ricezione_autonoma_ddt_${t} \\([\\s\\S]*?\\n\\);`))![0]);
  await db.exec("set check_function_bodies=off");
  await db.exec(leggi("src/test/fixtures/magazzino_ingressi_produzione.sql"));
  // Le copie private.* che i gemelli «rls» chiamano al posto di public.*.
  await db.exec(`
    create or replace function private.warehouse_access_v2(uuid,text) returns void language sql as $$select public.warehouse_access_v2($1,$2)$$;
    create or replace function private.warehouse_location_access_v3(uuid,uuid) returns void language sql as $$select public.warehouse_location_access_v3($1,$2)$$;
    create or replace function private.warehouse_receipt_assert_v4(uuid) returns void language sql as $$select public.warehouse_receipt_assert_v4($1)$$;
    create or replace function private.warehouse_claim_v2(uuid,uuid,text,jsonb) returns jsonb language sql as $$select public.warehouse_claim_v2($1,$2,$3,$4)$$;
    create or replace function private.riga_e_su_misura(uuid) returns boolean language sql as $$select false$$;
    create or replace function private.warehouse_effective_reserve_v2(text,numeric,numeric) returns numeric language sql as $$select 0::numeric$$;
    create or replace function private.ricezione_ddt_legacy_guard(uuid,uuid) returns void language sql as $$select public.ricezione_ddt_legacy_guard($1,$2)$$;
    create trigger ricezione_unita_snapshot_guardia before insert or update on warehouse_oda_scan_receipts_v3 for each row execute function private.ricezione_unita_snapshot_guardia();`);
  await db.exec(MIGRAZIONE);
  await db.exec(MIGRAZIONE);
}, 60000);
afterAll(async () => { await db?.close(); });

/** Le funzioni pubbliche passano dalla copia ufficiale o da quella ristretta, come in produzione. */
const usa = (copia: "raw" | "rls") => db.exec(`
  drop function if exists public.ddt_conferma_consegna(uuid,uuid,jsonb);
  create function public.ddt_conferma_consegna(p_id uuid,p_ddt uuid,p_righe jsonb) returns jsonb language sql as $$select private.commercial_${copia}_rpc_1162442($1,$2,$3)$$;
  create or replace function public.receive_from_oda_via_scans(p_oda_id uuid,p_warehouse_id uuid,p_scans jsonb,p_ddt_number text,p_ddt_ricezione_id uuid)
    returns table(shipped_items integer,created_units integer,oda_now_complete boolean,errors jsonb) language sql as $$select * from private.commercial_${copia}_rpc_86453($1,$2,$3,$4,$5)$$;`);

beforeEach(async () => {
  await db.exec(`truncate warehouse_supplier_codes,ddt_consegne,ddt_operazioni_consegna,ricezione_autonoma_ddt_quote,ricezione_autonoma_ddt_esclusioni,warehouse_oda_scan_receipts_v3,warehouse_receipt_reconciliations_v4,
    warehouse_operation_requests,warehouse_scan_events,stock_units,ddt_righe,ddt_ricezione,purchase_order_items,purchase_orders,order_items,warehouse_movements,warehouse_stock,orders,suppliers,warehouses,profiles,companies cascade;
  select set_config('test.user','${utente}',false),set_config('test.company','${azienda}',false),set_config('test.order','${commessa}',false),set_config('test.office','true',false),set_config('test.blocked','false',false);
  insert into companies values('${azienda}');insert into profiles values('${utente}');insert into orders values('${commessa}','${azienda}',null);
  insert into suppliers(id,company_id) values('${fornitore}','${azienda}'),('${altroFornitore}','${azienda}');
  insert into warehouses(id,company_id) values('${magazzino}','${azienda}'),('${magazzino2}','${azienda}');
  insert into warehouse_stock(id,company_id,warehouse_id,name,unita_misura) values('${articolo}','${azienda}','${magazzino}','Colla','pz');
  insert into purchase_orders(id,company_id,supplier_id,status,oda_number) values('${oda}','${azienda}','${fornitore}','inviato','ODA-1');
  insert into purchase_order_items(id,purchase_order_id,company_id,quantity,stock_item_id,unit_of_measure,line_total) values('${rigaOda}','${oda}','${azienda}',10,'${articolo}','pz',100);
  insert into ddt_ricezione(id,company_id,supplier_id,numero_ddt,data_ricezione,destinazione,warehouse_id) values
    ('${bolla}','${azienda}','${fornitore}','77',(now() at time zone 'Europe/Rome')::date,'magazzino','${magazzino}'),('${bolla2}','${azienda}','${fornitore}','78',(now() at time zone 'Europe/Rome')::date,'magazzino','${magazzino}');
  insert into ddt_righe(id,ddt_ricezione_id,company_id,descrizione,codice_articolo,quantita,unita_misura,purchase_order_item_id) values
    ('${riga}','${bolla}','${azienda}','Colla','F-1',4,'pz','${rigaOda}'),('${riga2}','${bolla2}','${azienda}','Colla','F-1',4,'pz','${rigaOda}');`);
});

let n = 1000;
type Opz = { distinto?: boolean; vecchio?: boolean; gia?: number; chiave?: string; quantita?: number };
const scan = (o: Opz) => ({ stock_item_id: articolo, quantity: o.quantita ?? 4, serial_numbers: [] as string[], ...(o.vecchio ? {} : { arrivo_distinto: !!o.distinto }) });
const ricevuto = async () => Number((await db.query<{ q: string }>("select quantity_received q from purchase_order_items")).rows[0].q);
const strade = {
  "carico rapido": async (o: Opz = {}) => db.query("select private.commercial_raw_rpc_1242211($1,$2,$3::jsonb,$4,null,null)",
    [magazzino, fornitore, JSON.stringify([{ ...scan(o), offline_client_uuid: o.chiave ?? id(n++) }]), o.chiave ?? id(n++)]),
  "scanner ordine": async (o: Opz = {}) => db.query("select private.commercial_raw_rpc_1242349($1,$2,$3::jsonb,null,null,$4)",
    [oda, magazzino, JSON.stringify([{ ...scan(o), oda_item_id: rigaOda, expected_received: o.gia ?? await ricevuto() }]), o.chiave ?? id(n++)]),
  "ordine senza bolla": async (o: Opz = {}) => db.query("select private.commercial_raw_rpc_1467517($1,$2,$3::jsonb,(now() at time zone 'Europe/Rome')::date,$4,null)",
    [oda, magazzino, JSON.stringify([{ ...scan(o), oda_item_id: rigaOda, expected_received: o.gia ?? await ricevuto() }]), o.chiave ?? id(n++)]),
  bolla: async (o: Opz = {}) => db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",
    [o.chiave ?? id(n++), bolla, JSON.stringify([{ riga_id: riga, quantita: 4, residuo_atteso: 4, destinazione: "magazzino", warehouse_id: magazzino, stock_item_id: articolo, ...(o.vecchio ? {} : { arrivo_distinto: !!o.distinto }) }])]),
};
type Strada = keyof typeof strade;
const nomi = Object.keys(strade) as Strada[];
const giacenza = async (s = articolo) => Number((await db.query<{ q: string }>("select quantity q from warehouse_stock where id=$1", [s])).rows[0].q);
const movimenti = async () => (await db.query("select 1 from warehouse_movements")).rows.length;

describe.each(["raw", "rls"] as const)("copia %s delle funzioni", (copia) => {
  beforeEach(() => usa(copia));

  it.each(nomi.flatMap((a) => nomi.filter((b) => b !== a).map((b) => [a, b] as const)))("%s e poi %s: la stessa consegna entra una volta sola", async (prima, dopo) => {
    await strade[prima]();
    await expect(strade[dopo]()).rejects.toThrow(/Merce già caricata|ricezioni precedenti da collegare/);
    expect([await giacenza(), await movimenti()]).toEqual([4, 1]);
  });

  it.each(nomi)("%s: la conferma ripetuta con la stessa chiave non raddoppia", async (s) => {
    const chiave = id(n++);
    const gia = 0;
    await strade[s]({ chiave, gia });
    await strade[s]({ chiave, gia });
    expect([await giacenza(), await movimenti()]).toEqual([4, 1]);
  });

  it.each(nomi.flatMap((a) => nomi.filter((b) => b !== a && b !== "bolla").map((b) => [a, b] as const)))("%s e poi %s: un'altra consegna, se dichiarata, entra", async (prima, dopo) => {
    await strade[prima]();
    await strade[dopo]({ distinto: true });
    expect(await giacenza()).toBe(8);
  });

  it("carico rapido e poi bolla: dichiarata come altra consegna, entra", async () => {
    await strade["carico rapido"]();
    await strade.bolla({ distinto: true });
    expect(await giacenza()).toBe(8);
  });

  it("dopo un carico rapido la bolla si ferma se la dichiarazione è no; da un'app vecchia, che non la manda, passa", async () => {
    await strade["carico rapido"]();
    await expect(strade.bolla({ distinto: false })).rejects.toThrow(/Merce già caricata/);
    expect(await giacenza()).toBe(4);
    await strade.bolla({ vecchio: true });
    expect(await giacenza()).toBe(8);
  });

  it("l'app vecchia non salta il collegamento alle ricezioni dell'ordine: quella strada la conosce già", async () => {
    await strade["scanner ordine"]();
    await expect(strade.bolla({ vecchio: true })).rejects.toThrow(/ricezioni precedenti da collegare/);
    expect(await giacenza()).toBe(4);
  });

  it.each(["scanner ordine", "ordine senza bolla"] as const)("%s: due consegne parziali passano senza domande, la terza oltre il residuo no", async (s) => {
    await strade[s]();
    await strade[s]();
    expect(await giacenza()).toBe(8);
    await expect(strade[s]()).rejects.toThrow(/supera il residuo/);
    expect([await giacenza(), await ricevuto()]).toEqual([8, 8]);
  });

  it("scanner: una schermata rimasta indietro non registra la stessa consegna due volte", async () => {
    await strade["scanner ordine"]({ gia: 0 });
    await expect(strade["scanner ordine"]({ gia: 0 })).rejects.toThrow(/La riga è cambiata/);
    expect(await giacenza()).toBe(4);
  });

  it("due bolle diverse dello stesso ordine sono due consegne parziali", async () => {
    await strade.bolla();
    await db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)", [id(n++), bolla2, JSON.stringify([{ riga_id: riga2, quantita: 4, residuo_atteso: 4, destinazione: "magazzino", warehouse_id: magazzino, stock_item_id: articolo }])]);
    expect([await giacenza(), await ricevuto()]).toEqual([8, 8]);
  });

  it("la ricezione da scanner si collega alla riga della bolla senza un secondo carico", async () => {
    await strade["scanner ordine"]();
    const r = (await db.query<{ id: string; unita_snapshot: string; request_id: string | null }>("select id,unita_snapshot,request_id from warehouse_oda_scan_receipts_v3")).rows[0];
    // request_id resta vuoto: costi e prenotazioni della commessa si regolano su quello.
    expect([r.unita_snapshot, r.request_id]).toEqual(["pz", null]);
    const candidati = (await db.query<{ v: { candidati: Array<{ ricezione_id: string }> } }>(`select private.commercial_${copia}_rpc_1467585($1,null,null) v`, [oda])).rows[0].v.candidati;
    expect(candidati.map((c) => c.ricezione_id)).toContain(r.id);
    await db.query(`select private.commercial_${copia}_rpc_1467581($1,$2,$3,4,4,4,$4)`, [bolla, riga, r.id, id(n++)]);
    expect([await giacenza(), await movimenti()]).toEqual([4, 1]);
    await expect(strade.bolla()).rejects.toThrow();
    expect(await giacenza()).toBe(4);
  });

  it("dichiarata estranea alla riga, la ricezione da scanner lascia confermare la bolla", async () => {
    await strade["scanner ordine"]();
    const r = (await db.query<{ id: string }>("select id from warehouse_oda_scan_receipts_v3")).rows[0].id;
    await db.query(`select private.commercial_${copia}_rpc_1467589($1,$2,$3,'Consegna diversa verificata',$4)`, [bolla, riga, r, id(n++)]);
    await strade.bolla();
    expect([await giacenza(), await ricevuto()]).toEqual([8, 8]);
  });

  describe("codice del fornitore", () => {
    const crea = (b: string, r: string, wh = magazzino) => db.query("select ddt_conferma_consegna($1,$2,$3::jsonb)",
      [id(n++), b, JSON.stringify([{ riga_id: r, quantita: 4, residuo_atteso: 4, destinazione: "magazzino", warehouse_id: wh, crea_articolo: true }])]);
    const senzaOrdine = () => db.exec("update ddt_righe set purchase_order_item_id=null,descrizione='Rasante'");
    const nuovi = async () => (await db.query<{ internal_code: string | null; quantity: string }>("select internal_code,quantity from warehouse_stock where name='Rasante' order by created_at")).rows;

    it("non diventa codice interno, si impara e la bolla dopo trova lo stesso articolo", async () => {
      await senzaOrdine();
      await crea(bolla, riga); await crea(bolla2, riga2);
      expect(await nuovi()).toEqual([{ internal_code: null, quantity: "8" }]);
      expect((await db.query("select code from warehouse_supplier_codes")).rows).toEqual([{ code: "F-1" }]);
    });
    it("se è già il codice interno di un altro articolo la merce entra lo stesso", async () => {
      await senzaOrdine();
      await db.exec(`insert into warehouse_stock(id,company_id,warehouse_id,name,unita_misura,internal_code) values('${altro}','${azienda}','${magazzino}','Sabbia','kg','F-1')`);
      await crea(bolla, riga);
      expect(await nuovi()).toEqual([{ internal_code: null, quantity: "4" }]);
      expect(await giacenza(altro)).toBe(0);
    });
    it("in un altro magazzino nasce un articolo solo, anche alla seconda bolla", async () => {
      await senzaOrdine();
      await crea(bolla, riga);
      await db.exec(`insert into ddt_ricezione(id,company_id,supplier_id,numero_ddt,data_ricezione,destinazione,warehouse_id) values('${id(90)}','${azienda}','${fornitore}','79',current_date,'magazzino','${magazzino2}');
        insert into ddt_righe(id,ddt_ricezione_id,company_id,descrizione,codice_articolo,quantita,unita_misura) values('${id(91)}','${id(90)}','${azienda}','Rasante','F-1',4,'pz')`);
      await crea(bolla2, riga2, magazzino2); await crea(id(90), id(91), magazzino2);
      expect((await nuovi()).map((x) => x.quantity)).toEqual(["4", "8"]);
    });
    it("senza fornitore resta sull'articolo se è libero, altrimenti si lascia vuoto", async () => {
      await senzaOrdine();
      await db.exec("update ddt_ricezione set supplier_id=null");
      await crea(bolla, riga);
      expect(await nuovi()).toEqual([{ internal_code: "F-1", quantity: "4" }]);
      await db.exec("update warehouse_stock set unita_misura='kg' where name='Rasante'");
      await crea(bolla2, riga2);
      expect((await nuovi()).map((x) => x.internal_code)).toEqual(["F-1", null]);
    });
  });
});

describe("casi di contorno", () => {
  beforeEach(() => usa("raw"));
  it("un altro fornitore o un carico lontano nel tempo non fermano la bolla", async () => {
    await strade["carico rapido"]();
    await db.exec(`update warehouse_scan_events set supplier_id='${altroFornitore}'`);
    await strade.bolla();
    expect(await giacenza()).toBe(8);
  });
  it("un carico vecchio di due mesi non ferma la bolla", async () => {
    await strade["carico rapido"]();
    await db.exec("update warehouse_scan_events set created_at=now()-interval '60 days'");
    await strade.bolla();
    expect(await giacenza()).toBe(8);
  });
  it("un'app non aggiornata continua a caricare come prima", async () => {
    await strade.bolla();
    await strade["carico rapido"]({ vecchio: true });
    expect(await giacenza()).toBe(8);
  });
  it("lo scanner con il numero di una bolla già registrata rimanda alla bolla", async () => {
    await expect(db.query("select private.commercial_raw_rpc_1242349($1,$2,$3::jsonb,$4,null,$5)",
      [oda, magazzino, JSON.stringify([{ ...scan({ distinto: true }), oda_item_id: rigaOda, expected_received: 0 }]), "DDT n. 0077", id(n++)])).rejects.toThrow(/è già registrata/);
    expect(await giacenza()).toBe(0);
  });
  it("unità e prezzo letti da email e WhatsApp arrivano sulla riga; uno zero o un testo no", async () => {
    const inserisci = async (ai: object, um: string | null = null) => (await db.query<{ unita_misura: string; prezzo_unitario: string }>(
      "insert into ddt_righe(ddt_ricezione_id,company_id,descrizione,quantita,unita_misura,origine,ai_originale) values($1,$2,'X',1,$3,'ai',$4::jsonb) returning unita_misura,prezzo_unitario",
      [bolla, azienda, um, JSON.stringify(ai)])).rows[0];
    expect(await inserisci({ qta_bolla: 1, unita_misura: "kg", prezzo_unitario: 2.5 })).toEqual({ unita_misura: "kg", prezzo_unitario: "2.5" });
    expect(await inserisci({ qta_bolla: 1, unita_misura: null, prezzo_unitario: 0 }, "mq")).toEqual({ unita_misura: "mq", prezzo_unitario: null });
    expect(await inserisci({ qta_bolla: 1, unita_misura: "pezzi" }, "pz")).toEqual({ unita_misura: "pz", prezzo_unitario: null });
    expect(await inserisci({ prezzo_unitario: 9 }, "pz")).toEqual({ unita_misura: "pz", prezzo_unitario: null });
  });
});
