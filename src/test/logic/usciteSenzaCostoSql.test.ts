import type { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { applica, AZIENDA, CALDAIA, COMMESSA, creaBolla, DEPOSITO, esci, esciVecchia, MALTA, montaMagazzino, riga, righe, svuota } from "../fixtures/usciteMagazzino";
import { datiFatturaDaDdt } from "@/lib/fatturazione/fatturaDaDdt";
import type { DocumentoFiscale } from "@/types/fatturazione";

/** Il costo d'acquisto non diventa il prezzo del cliente: né nella bolla, né nella fattura che ne nasce. */
let db: PGlite;
type Riga = { prezzo_unitario: number; imponibile: number; totale_riga: number; prezzo_da_definire?: boolean };
const righeDi = async (tabella: string, id: string) => (await riga<{ righe: Riga[] }>(db, `select righe from public.${tabella} where id=$1`, [id])).righe;
const senzaCosto = { prezzo_unitario: 0, imponibile: 0, totale_riga: 0, prezzo_da_definire: true };
afterAll(async () => { await db?.close(); });

it("riproduce il difetto: prima la bolla nasce col costo come prezzo", async () => {
  const prima = await montaMagazzino(0);
  await svuota(prima);
  const uscita = await esci(prima, [{ stock_item_id: MALTA, quantity: 3 }]);
  const doc = await creaBolla(prima, uscita);
  const r = await riga<{ righe: Riga[] }>(prima, "select righe from public.documenti_fiscali where id=$1", [doc]);
  expect(r.righe[0]).toMatchObject({ prezzo_unitario: 5, imponibile: 15 });
  await prima.close();
}, 60_000);

describe("dopo la correzione, applicata due volte", () => {
  beforeAll(async () => { db = await montaMagazzino(); }, 60_000);
  beforeEach(async () => { await svuota(db); });

  for (const ristretto of ["no", "si"]) {
    it(`accesso ristretto «${ristretto}»: uscita, bolla e fattura senza costo; il costo resta sul movimento`, async () => {
      await db.exec(`set test.ristretto='${ristretto}'`);
      const nuova = await esci(db, [{ stock_item_id: MALTA, quantity: 3 }, { stock_item_id: CALDAIA, quantity: 1, serial_numbers: ["SN1"] }]);
      const vecchia = await esciVecchia(db, [{ stock_item_id: MALTA, quantity: 2 }]);
      for (const u of [nuova, vecchia]) {
        for (const r of await righeDi("warehouse_uscite", u)) expect(r).toMatchObject(senzaCosto);
        const doc = await creaBolla(db, u);
        const bolla = await righeDi("documenti_fiscali", doc);
        for (const r of bolla) expect(r).toMatchObject(senzaCosto);
        const fattura = datiFatturaDaDdt({ numero: "1", data_emissione: "2026-12-31", righe: bolla } as unknown as DocumentoFiscale);
        expect(fattura.righe?.every((r) => r.prezzo_da_definire && r.prezzo_unitario === 0)).toBe(true);
        expect(fattura.totale_documento).toBe(0);
      }
      expect(await righe(db, "select unit_cost::float c from public.warehouse_movements where movement_type='scarico' order by created_at")).toEqual([{ c: 5 }, { c: 200 }, { c: 5 }]);
      expect(await riga(db, "select notes from public.warehouse_movements where notes like '%SN1%'")).toMatchObject({ notes: expect.stringContaining(" · DDT ") });
    });
  }

  it("anche un'uscita registrata prima, col costo nelle righe, dà una bolla senza costo e resta com'era", async () => {
    const vecchie = [{ descrizione: "Malta", quantita: 2, prezzo_unitario: 5, imponibile: 10, imposta: 0, totale_riga: 10 }];
    const { id } = await riga<{ id: string }>(db, `insert into public.warehouse_uscite(company_id,warehouse_id,numero,numero_seq,anno,destinatario_tipo,order_id,righe,stato)
      values($1,$2,'U-2025-0001',1,2025,'cantiere',$3,$4::jsonb,'registrata') returning id`, [AZIENDA, DEPOSITO, COMMESSA, JSON.stringify(vecchie)]);
    expect((await righeDi("documenti_fiscali", await creaBolla(db, id)))[0]).toMatchObject({ ...senzaCosto, descrizione: "Malta", quantita: 2 });
    expect(await righeDi("warehouse_uscite", id)).toEqual(vecchie);
  });

  it("la bolla di un prelievo dal cantiere segna il prezzo da definire", async () => {
    const { id } = await riga<{ id: string }>(db, `insert into public.prelievi_campo(company_id,warehouse_id,order_id,righe,stato) values($1,$2,$3,'[{"name":"Malta","quantita":2,"unita":"sacchi"}]','consegnato') returning id`, [AZIENDA, DEPOSITO, COMMESSA]);
    const { r } = await riga<{ r: { documento_id: string } }>(db, "select public.prelievo_campo_genera_ddt($1) r", [id]);
    expect((await righeDi("documenti_fiscali", r.documento_id))[0]).toMatchObject({ ...senzaCosto, quantita: 2 });
  });

  it("una terza applicazione non cambia nessun corpo e i registri restano allineati", async () => {
    const corpi = () => righe(db, "select proname, md5(prosrc) m from pg_proc where pronamespace in ('public'::regnamespace,'private'::regnamespace) order by 1,2");
    const prima = await corpi();
    await applica(db);
    expect(await corpi()).toEqual(prima);
    expect(await righe(db, `select v.signature from private.commercial_rpc_versions v join pg_proc p on p.proname like 'commercial_raw_rpc_%'
      and p.prosrc = split_part(v.original_definition,'$function$',2)`)).toHaveLength(5);
    expect(await righe(db, "select v.body_md5 = md5(p.prosrc) ok from private.commessa_importi_lettori_verificati v join pg_proc p on 'private.'||p.proname = v.funzione")).toEqual([{ ok: true }]);
  });
});
