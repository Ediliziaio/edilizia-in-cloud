import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { annulla, applica, AZIENDA, COMMESSA, creaBolla, DEPOSITO, CALDAIA, eliminaBolla, esci, MALTA, montaMagazzino, riga, righe, ripristinaBolla, svuota } from "../fixtures/usciteMagazzino";

/** Il legame tra uscita e bolla segue il documento: eliminato, ripristinato, cancellato. */
let db: PGlite;
beforeAll(async () => { db = await montaMagazzino(); }, 60_000);
beforeEach(async () => { await svuota(db); });
afterAll(async () => { await db?.close(); });
const legame = (id: string) => riga(db, "select stato, documento_id d, documenti_precedenti p from public.warehouse_uscite where id=$1", [id]);
const note = async () => (await righe<{ notes: string }>(db, "select notes from public.warehouse_movements where movement_type='scarico' order by created_at")).map((r) => r.notes);

it("eliminata la bolla l'uscita torna libera, e se ne crea un'altra", async () => {
  const uscita = await esci(db, [{ stock_item_id: CALDAIA, quantity: 1, serial_numbers: ["SN2"] }]);
  const prima = await creaBolla(db, uscita);
  expect(await creaBolla(db, uscita)).toBe(prima); // la stessa finché è attiva
  await eliminaBolla(db, prima);
  expect(await legame(uscita)).toEqual({ stato: "registrata", d: null, p: [prima] });
  expect(await note()).toEqual([expect.stringMatching(/^Uscita U-\d+-0001 · S\/N SN2$/)]);
  const seconda = await creaBolla(db, uscita);
  expect(seconda).not.toBe(prima);
  expect(await legame(uscita)).toEqual({ stato: "ddt_creato", d: seconda, p: [prima] });
  await expect(ripristinaBolla(db, prima)).rejects.toThrow(/ha già la bolla DDT/);
});

it("ripristinata la bolla, l'uscita si ricollega", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 1 }]);
  const doc = await creaBolla(db, uscita);
  await eliminaBolla(db, doc);
  await ripristinaBolla(db, doc);
  expect(await legame(uscita)).toEqual({ stato: "ddt_creato", d: doc, p: [] });
  expect((await note())[0]).toMatch(/ · DDT DDT-/);
});

it("la bolla di un'uscita annullata non si ripristina, e all'uscita annullata non si dà una bolla", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 1 }]);
  const doc = await creaBolla(db, uscita);
  await eliminaBolla(db, doc);
  await annulla(db, uscita);
  await expect(ripristinaBolla(db, doc)).rejects.toThrow("è stata annullata");
  await expect(creaBolla(db, uscita)).rejects.toThrow("è annullata");
});

it("una bolla cancellata del tutto, o una modifica che non la elimina, sono gestite", async () => {
  const uscita = await esci(db, [{ stock_item_id: MALTA, quantity: 1 }]);
  const doc = await creaBolla(db, uscita);
  await db.query("update public.documenti_fiscali set stato='emessa' where id=$1", [doc]);
  expect(await legame(uscita)).toMatchObject({ d: doc });
  await db.query("delete from public.documenti_fiscali where id=$1", [doc]);
  expect(await legame(uscita)).toMatchObject({ stato: "registrata", d: null });
});

it("lo stesso per i prelievi dal cantiere", async () => {
  const { id } = await riga<{ id: string }>(db, `insert into public.prelievi_campo(company_id,warehouse_id,order_id,righe,stato,ddt_richiesto) values($1,$2,$3,'[{"name":"Malta","quantita":2}]','consegnato',true) returning id`, [AZIENDA, DEPOSITO, COMMESSA]);
  const genera = async () => (await riga<{ r: { documento_id: string } }>(db, "select public.prelievo_campo_genera_ddt($1) r", [id])).r.documento_id;
  const stato = () => riga(db, "select documento_id d, documento_numero is not null n from public.prelievi_campo where id=$1", [id]);
  const prima = await genera();
  expect(await genera()).toBe(prima);
  await eliminaBolla(db, prima);
  expect(await stato()).toEqual({ d: null, n: false });
  await ripristinaBolla(db, prima);
  expect(await stato()).toEqual({ d: prima, n: true });
  await eliminaBolla(db, prima);
  const seconda = await genera();
  expect(seconda).not.toBe(prima);
  await expect(ripristinaBolla(db, prima)).rejects.toThrow("il prelievo ha già la bolla");
});

it("la migrazione libera le uscite rimaste attaccate a una bolla eliminata, e solo quelle", async () => {
  const [orfana, sana] = [await esci(db, [{ stock_item_id: MALTA, quantity: 1 }]), await esci(db, [{ stock_item_id: MALTA, quantity: 1 }])];
  const [d1, d2] = [await creaBolla(db, orfana), await creaBolla(db, sana)];
  await db.exec("alter table public.documenti_fiscali disable trigger user");
  await eliminaBolla(db, d1);
  await db.exec("alter table public.documenti_fiscali enable trigger user");
  expect(await legame(orfana)).toMatchObject({ stato: "ddt_creato" });
  await applica(db);
  expect(await legame(orfana)).toEqual({ stato: "registrata", d: null, p: [d1] });
  expect(await legame(sana)).toEqual({ stato: "ddt_creato", d: d2, p: [] });
});
