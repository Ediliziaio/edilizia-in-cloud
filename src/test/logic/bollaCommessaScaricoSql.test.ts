import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { ALTRA_COMMESSA, annulla, AZIENDA, CALDAIA, COMMESSA, creaBolla, eliminaBolla, esci, giacenza, MALTA, montaMagazzino, prenota, RIGA, riga, righe, scostamenti, svuota, VITE } from "../fixtures/usciteMagazzino";

/** Bolla nata dalla commessa: scarica il magazzino una volta sola, o si lega a un'uscita già fatta. */
let db: PGlite;
beforeAll(async () => { db = await montaMagazzino(); }, 60_000);
beforeEach(async () => { await svuota(db); });
afterAll(async () => { await db?.close(); });
const bolla = async (ordine: string | null = COMMESSA) => (await riga<{ id: string }>(db, `insert into public.documenti_fiscali(company_id,tipo,numero,stato,ordine_id,cliente_snapshot,righe)
  values($1,'ddt','DDT-9','bozza',$2,'{"ragione_sociale":"X"}','[]') returning id`, [AZIENDA, ordine])).id;
const scarica = async (doc: string, r: unknown[], richiesta: string = crypto.randomUUID()) =>
  (await riga<{ r: { uscite: { uscita_id: string }[] } }>(db, "select public.bolla_scarica_magazzino($1,$2::jsonb,$3) r", [doc, JSON.stringify(r), richiesta])).r;
const collega = (doc: string, uscita: string) => riga(db, "select public.bolla_collega_uscita($1,$2) r", [doc, uscita]);

it("una uscita per magazzino, legata alla bolla; consuma la prenotazione della riga", async () => {
  await prenota(db, 10);
  const doc = await bolla();
  const richiesta = crypto.randomUUID();
  const r = [{ stock_item_id: MALTA, order_item_id: RIGA, quantity: 6 }, { stock_item_id: VITE, quantity: 5 }];
  const esito = await scarica(doc, r, richiesta);
  expect(esito.uscite).toHaveLength(2);
  expect(await scarica(doc, r, richiesta)).toEqual(esito);
  expect(await giacenza(db, MALTA)).toMatchObject({ q: 94, r: 4 });
  expect((await giacenza(db, VITE)).q).toBe(35);
  expect(await righe(db, "select distinct stato, documento_id d from public.warehouse_uscite")).toEqual([{ stato: "ddt_creato", d: doc }]);
  expect(await scostamenti(db)).toEqual([]);
  await expect(scarica(doc, r)).rejects.toThrow("ha già scaricato");
  // Eliminata la bolla, le due uscite si annullano come le altre.
  await eliminaBolla(db, doc);
  for (const u of esito.uscite) await annulla(db, u.uscita_id);
  expect(await giacenza(db, MALTA)).toMatchObject({ q: 100, r: 10 });
  expect(await scostamenti(db)).toEqual([]);
});

it("tutto o niente: se un articolo non basta non esce niente", async () => {
  const doc = await bolla();
  await expect(scarica(doc, [{ stock_item_id: MALTA, quantity: 1 }, { stock_item_id: VITE, quantity: 41 }])).rejects.toThrow(/Vite/);
  expect((await giacenza(db, MALTA)).q).toBe(100);
  expect(await righe(db, "select 1 from public.warehouse_uscite")).toEqual([]);
});

it("si collega un'uscita già registrata senza scaricare di nuovo", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 2 }]);
  const doc = await bolla();
  await collega(doc, uscita);
  await collega(doc, uscita);
  expect((await giacenza(db, MALTA)).q).toBe(98);
  await expect(scarica(doc, [{ stock_item_id: MALTA, quantity: 2 }])).rejects.toThrow("ha già scaricato");
  expect(await creaBolla(db, uscita)).toBe(doc);
  await expect(collega(await bolla(), uscita)).rejects.toThrow("ha già una bolla");
});

it("rifiuta matricole, bolle eliminate, altre commesse e chi non può", async () => {
  const doc = await bolla();
  await expect(scarica(doc, [{ stock_item_id: CALDAIA, quantity: 1 }])).rejects.toThrow("Caldaia ha le matricole");
  await expect(scarica(doc, [])).rejects.toThrow("almeno un articolo");
  await expect(scarica(await bolla(null), [{ stock_item_id: MALTA, quantity: 1 }])).rejects.toThrow("non è di una commessa");
  await expect(collega(doc, await esci(db, [{ stock_item_id: MALTA, quantity: 1 }], ALTRA_COMMESSA))).rejects.toThrow("non è di questa commessa");
  await db.exec("set test.negati='can_edit_warehouse'");
  await expect(scarica(doc, [{ stock_item_id: MALTA, quantity: 1 }])).rejects.toThrow("non autorizzata");
  await db.exec("set test.negati=''");
  await eliminaBolla(db, doc);
  await expect(scarica(doc, [{ stock_item_id: MALTA, quantity: 1 }])).rejects.toThrow("eliminata");
  expect(await riga(db, `select has_function_privilege('anon','public.bolla_scarica_magazzino(uuid,jsonb,uuid)','execute') a, has_function_privilege('anon','public.bolla_collega_uscita(uuid,uuid)','execute') b,
    has_function_privilege('authenticated','private.bolla_per_scarico(uuid)','execute') c`)).toEqual({ a: false, b: false, c: false });
});
