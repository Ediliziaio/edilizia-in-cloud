import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";

/** Database in memoria coi corpi veri delle funzioni di uscita, bolla e prelievo (`usciteMagazzino.sql`). */
export const AZIENDA = "10000000-0000-4000-8000-000000000001";
export const ALTRA_AZIENDA = "10000000-0000-4000-8000-000000000002";
export const PERSONA = "60000000-0000-4000-8000-000000000001";
export const ESTRANEO = "60000000-0000-4000-8000-000000000002";
export const DEPOSITO = "20000000-0000-4000-8000-000000000001";
export const DEPOSITO_2 = "20000000-0000-4000-8000-000000000002";
export const COMMESSA = "40000000-0000-4000-8000-000000000001";
export const ALTRA_COMMESSA = "40000000-0000-4000-8000-000000000002";
/** A sacchi, 100 in giacenza, costo 5. */
export const MALTA = "30000000-0000-4000-8000-000000000001";
/** A metri, 50 in giacenza, costo 2. */
export const CAVO = "30000000-0000-4000-8000-000000000002";
/** A matricola, 3 unità, costo 200. */
export const CALDAIA = "30000000-0000-4000-8000-000000000003";
/** Nel secondo deposito, a pezzi. */
export const VITE = "30000000-0000-4000-8000-000000000004";
export const RIGA = "50000000-0000-4000-8000-000000000001";
export const RIGA_ALTRUI = "50000000-0000-4000-8000-000000000002";

const SERIE = "supabase/migrations";
const migrazioni = readdirSync(SERIE).filter((f) => /^20300209(09|1[0-5])0000_/.test(f)).sort();

/** `volte`: quante volte si applica tutta la serie (due: si può rilanciare). */
export async function montaMagazzino(volte = 2): Promise<PGlite> {
  const db = new PGlite();
  await db.waitReady;
  await db.exec(readFileSync("src/test/fixtures/usciteMagazzino.sql", "utf8"));
  for (let i = 0; i < volte; i++) await applica(db);
  return db;
}
export async function applica(db: PGlite) {
  for (const f of migrazioni) {
    await db.exec("begin");
    try { await db.exec(readFileSync(`${SERIE}/${f}`, "utf8")); } catch (e) { await db.exec("rollback"); throw new Error(`${f}: ${(e as Error).message}`, { cause: e }); }
    await db.exec("commit");
  }
}

export async function svuota(db: PGlite) {
  await db.exec(`
    set test.uid = '${PERSONA}'; set test.negati = ''; set test.commesse_nascoste = ''; set test.ristretto = 'no';
    truncate public.warehouse_return_allocations, public.warehouse_unit_exits, public.warehouse_movements, public.warehouse_uscite, public.documenti_fiscali, public.prelievi_campo,
      public.warehouse_operation_requests, public.stock_units, public.rapportino_materiali_regolarizzati, public.materiali_finti, public.rendiconti_giornalieri, public.appalto_rendiconto_righe;
    delete from public.order_items; delete from public.warehouse_stock; delete from public.orders; delete from public.warehouses; delete from public.profiles; delete from public.companies;
    insert into public.companies values('${AZIENDA}', false),('${ALTRA_AZIENDA}', false);
    insert into public.profiles values('${PERSONA}','${AZIENDA}','Mario','Rossi'),('${ESTRANEO}','${ALTRA_AZIENDA}','Altro','Utente');
    insert into public.warehouses values('${DEPOSITO}','${AZIENDA}','Sede'),('${DEPOSITO_2}','${AZIENDA}','Furgone');
    insert into public.orders(id,company_id,order_code) values('${COMMESSA}','${AZIENDA}','C-1'),('${ALTRA_COMMESSA}','${AZIENDA}','C-2');
    insert into public.warehouse_stock(id,company_id,warehouse_id,name,unita_misura,tracking_mode,quantity,unit_cost,vat_rate) values
      ('${MALTA}','${AZIENDA}','${DEPOSITO}','Malta','sacchi','fungible',100,5,22),('${CAVO}','${AZIENDA}','${DEPOSITO}','Cavo','m','fungible',50,2,22),
      ('${CALDAIA}','${AZIENDA}','${DEPOSITO}','Caldaia','pz','serialized',3,200,10),('${VITE}','${AZIENDA}','${DEPOSITO_2}','Vite','pz','fungible',40,1,22);
    insert into public.warehouse_movements(stock_item_id,movement_type,quantity,notes,company_id,warehouse_id,unit_cost)
      select id,'carico',quantity,'Giacenza iniziale',company_id,warehouse_id,unit_cost from public.warehouse_stock;
    insert into public.stock_units(company_id,stock_item_id,warehouse_id,serial_number) select '${AZIENDA}','${CALDAIA}','${DEPOSITO}','SN'||n from generate_series(1,3) n;`);
}

export const riga = async <T = Record<string, unknown>>(db: PGlite, sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows[0];
export const righe = async <T = Record<string, unknown>>(db: PGlite, sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;

/** La regola d'oro: per ogni articolo la giacenza è la somma dei movimenti, e il prenotato quello delle righe. */
export const scostamenti = (db: PGlite) => righe(db, `
  select s.name, s.quantity::float giacenza, m.q::float movimenti, s.quantity_reserved::float prenotato, r.q::float righe
    from public.warehouse_stock s
    left join lateral (select coalesce(sum(case movement_type when 'carico' then quantity else -quantity end),0) q from public.warehouse_movements where stock_item_id = s.id) m on true
    left join lateral (select coalesce(sum(public.warehouse_effective_reserve_v2(fulfillment_status,quantity,warehouse_reserved_quantity)),0) q from public.order_items where stock_item_id = s.id) r on true
   where s.quantity <> m.q or s.quantity_reserved <> r.q
  union all select 'matricole', count(*) filter (where u.status in ('available','reserved')), (select quantity from public.warehouse_stock where id = '${CALDAIA}'), 0, 0 from public.stock_units u
   having count(*) filter (where u.status in ('available','reserved')) <> (select quantity from public.warehouse_stock where id = '${CALDAIA}')`);
export const giacenza = async (db: PGlite, id: string) =>
  riga<{ q: number; r: number; c: number }>(db, "select quantity::float q, quantity_reserved::float r, unit_cost::float c from public.warehouse_stock where id=$1", [id]);

export interface Scan { stock_item_id: string; quantity: number; serial_numbers?: string[]; order_item_id?: string }
export async function esci(db: PGlite, scans: Scan[], ordine: string | null = COMMESSA, deposito = DEPOSITO): Promise<string> {
  const dest = ordine ? { tipo: "cantiere", order_id: ordine, cliente_snapshot: { ragione_sociale: "Cantiere" } } : { tipo: "libero", libero: { ragione_sociale: "Tizio" } };
  return (await riga<{ r: { uscita_id: string } }>(db, "select public.warehouse_register_uscita_v2($1,$2::jsonb,$3::jsonb,gen_random_uuid()) r", [deposito, JSON.stringify(dest), JSON.stringify(scans)])).r.uscita_id;
}
export async function esciVecchia(db: PGlite, scans: Scan[], ordine: string | null = null): Promise<string> {
  const dest = ordine ? { tipo: "cantiere", order_id: ordine } : { tipo: "libero", libero: { ragione_sociale: "Tizio" } };
  return (await riga<{ uscita_id: string }>(db, "select uscita_id from public.register_warehouse_uscita($1,$2::jsonb,$3::jsonb)", [DEPOSITO, JSON.stringify(dest), JSON.stringify(scans)])).uscita_id;
}
export const creaBolla = async (db: PGlite, uscita: string) =>
  (await riga<{ documento_id: string }>(db, "select documento_id from public.create_ddt_from_uscita($1,null)", [uscita])).documento_id;
export const annulla = async (db: PGlite, uscita: string, motivo = "Sbagliata", richiesta: string = crypto.randomUUID()) =>
  (await riga<{ r: Record<string, unknown> }>(db, "select public.warehouse_uscita_annulla($1,$2,$3) r", [uscita, motivo, richiesta])).r;
export const eliminaBolla = (db: PGlite, id: string) => db.query("update public.documenti_fiscali set stato='annullata', deleted_at=now() where id=$1", [id]);
export const ripristinaBolla = (db: PGlite, id: string) => db.query("update public.documenti_fiscali set stato='bozza', deleted_at=null where id=$1", [id]);
/** Riga di commessa ricevuta, con la quota messa da parte. */
export const prenota = (db: PGlite, q: number, articolo = MALTA, ordine = COMMESSA, id = RIGA, ordinato = q) =>
  db.query("insert into public.order_items(id,order_id,stock_item_id,status,fulfillment_status,quantity,warehouse_reserved_quantity) values($1,$2,$3,'ordinato','received',$4,$5)", [id, ordine, articolo, ordinato, q]);
