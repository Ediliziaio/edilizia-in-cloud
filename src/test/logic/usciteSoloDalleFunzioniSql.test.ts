import type { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { annulla, AZIENDA, COMMESSA, creaBolla, DEPOSITO, eliminaBolla, esci, MALTA, montaMagazzino, riga, righe, scostamenti, svuota } from "../fixtures/usciteMagazzino";

/** Le uscite si scrivono solo dalle funzioni, la prima registrazione è chiusa e il costo resta sul movimento. */
const SQL = readFileSync("supabase/migrations/20300211090000_uscite_solo_dalle_funzioni.sql", "utf8");
const FIRMA = "(uuid,jsonb,jsonb,jsonb,text)";
let db: PGlite;
const applica = async () => { await db.exec("begin"); try { await db.exec(SQL); await db.exec("commit"); } catch (e) { await db.exec("rollback"); throw e; } };
const daBrowser = async <T,>(fai: () => Promise<T>) => { await db.exec("set role authenticated"); try { return await fai(); } finally { await db.exec("reset role"); } };
// La copia degli originali punta alle uscite: il truncate del banco va fatto senza quel vincolo.
const svuotaTutto = async () => {
  await db.exec("alter table private.warehouse_uscite_righe_originali drop constraint if exists warehouse_uscite_righe_originali_uscita_id_fkey");
  await svuota(db);
  await db.exec("alter table private.warehouse_uscite_righe_originali add constraint warehouse_uscite_righe_originali_uscita_id_fkey foreign key (uscita_id) references public.warehouse_uscite(id) on delete cascade");
};
/** Uscita registrata prima: costo nelle righe e sul movimento. */
const vecchia = async (costoRiga: number, costoMovimento: number) => {
  const r = [{ descrizione: "Malta", quantita: 2, unita_misura: "sacchi", prezzo_unitario: costoRiga, imponibile: costoRiga * 2, imposta: 0, totale_riga: costoRiga * 2 }];
  const { id } = await riga<{ id: string }>(db, `insert into public.warehouse_uscite(company_id,warehouse_id,numero,numero_seq,anno,destinatario_tipo,order_id,righe,stato)
    values($1,$2,'U-2025-0001',1,2025,'cantiere',$3,$4::jsonb,'registrata') returning id`, [AZIENDA, DEPOSITO, COMMESSA, JSON.stringify(r)]);
  await db.query("insert into public.warehouse_movements(stock_item_id,movement_type,quantity,company_id,warehouse_id,uscita_id,unit_cost) values($1,'scarico',2,$2,$3,$4,$5)", [MALTA, AZIENDA, DEPOSITO, id, costoMovimento]);
  return { id, r };
};

beforeAll(async () => {
  db = await montaMagazzino(1);
  await db.exec("grant all on public.warehouse_uscite to authenticated");
  await svuota(db); await applica(); await applica();
}, 60_000);
beforeEach(async () => { await db.exec("truncate private.warehouse_uscite_righe_originali"); await svuotaTutto(); });
afterAll(async () => { await db?.close(); });

it("dal browser l'uscita si legge ma non si scrive", async () => {
  const id = await esci(db, [{ stock_item_id: MALTA, quantity: 3 }]);
  await daBrowser(async () => {
    expect(await righe(db, "select id from public.warehouse_uscite")).toEqual([{ id }]);
    for (const sql of ["update public.warehouse_uscite set stato='annullata'", "delete from public.warehouse_uscite", "truncate public.warehouse_uscite",
      `insert into public.warehouse_uscite(company_id,numero) values('${AZIENDA}','X')`]) await expect(db.exec(sql), sql).rejects.toThrow(/permission denied/);
  });
});

it("la prima registrazione è chiusa da ogni porta, anche dal controllo in public", async () => {
  const porte = await righe<{ f: string; apre: boolean }>(db, `select p.oid::regprocedure::text f, has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute') apre
    from pg_proc p where p.oid = to_regprocedure('public.register_warehouse_uscita${FIRMA}') or p.proname ~ '_rpc_243452$'`);
  expect(porte.length).toBeGreaterThanOrEqual(3);
  expect(porte.filter((p) => p.apre)).toEqual([]);
});

it("uscita, bolla, eliminazione e annullo funzionano dal browser", async () => {
  const id = await daBrowser(() => esci(db, [{ stock_item_id: MALTA, quantity: 3 }]));
  const doc = await daBrowser(() => creaBolla(db, id));
  await eliminaBolla(db, doc);
  await daBrowser(() => annulla(db, id));
  expect(await riga(db, "select stato from public.warehouse_uscite where id=$1", [id])).toEqual({ stato: "annullata" });
  expect(await scostamenti(db)).toEqual([]);
});

it("il costo esce dalle righe vecchie, resta sul movimento e l'originale si conserva una volta sola", async () => {
  const { id, r } = await vecchia(5, 5);
  await applica(); await applica();
  expect((await riga<{ righe: unknown[] }>(db, "select righe from public.warehouse_uscite where id=$1", [id])).righe[0])
    .toMatchObject({ descrizione: "Malta", quantita: 2, unita_misura: "sacchi", prezzo_unitario: 0, imponibile: 0, totale_riga: 0, prezzo_da_definire: true });
  expect(await riga(db, "select unit_cost::float c from public.warehouse_movements where uscita_id=$1", [id])).toEqual({ c: 5 });
  expect(await righe(db, "select righe from private.warehouse_uscite_righe_originali where uscita_id=$1", [id])).toEqual([{ righe: r }]);
  await daBrowser(async () => { await expect(db.exec("select * from private.warehouse_uscite_righe_originali")).rejects.toThrow(/permission denied/); });
});

it("se il costo non è uguale sui movimenti si ferma senza toccare niente", async () => {
  const { id, r } = await vecchia(5, 0);
  await expect(applica()).rejects.toThrow("Uscite col costo diverso dai movimenti: 1");
  expect((await riga<{ righe: unknown[] }>(db, "select righe from public.warehouse_uscite where id=$1", [id])).righe).toEqual(r);
});
