import { costiRegistrati } from "@/lib/orders/baseMargine";
import { expect, it, vi } from "vitest";
import { leggiFotografia } from "@/hooks/useFotografiaConto";
import { riconcilia, type Consegna, type Quota } from "@/lib/orders/consumoAcquisto";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const dati: Record<string, unknown> = {
  rientri: 0, istante: "2026-12-31T12:00:00Z", revisione: { snapshot: "s" }, ordine: "o", azienda: "a",
  economia: { consuntivo: 1000, preventivo_totale: 2000, costo_acquisti: 1000 }, quadro: { rate: [], uscite: [], sal_cliente: [] },
  merce: { importo: 10, bolle: 1, righe_senza_valore: 0, importo_fuori: 0, bolle_fuori: 0 },
  fasi: [{ status: "completata" }, { status: "in_corso", percentuale: 20 }],
  ordini: [{ id: "p", subtotal: 1000 }], costi: [{ id: "c", amount: 800, purchase_order_id: "p" }],
  documenti: [], altre: [{ company_cost_id: "c", importo: 300 }],
  quote: [{ purchase_order_id: "p", importo: 500, fattura: { id: "f", company_cost_id: "c", stato: "contabilizzata" } }],
};
it("esclude la quota di un altro cantiere senza duplicare la propria", () => {
  const d = leggiFotografia(dati, "o", "a");
  expect(d.avanzamento).toBe(60);
  expect(d.acquisti).toMatchObject({ registrato: 500, impegno: 500 });
  expect(d.merce.importo).toBe(10);
});
it("confronta il reso con la vista senza sottrarlo due volte dai costi", () => {
  const d = leggiFotografia({ ...dati, rientri: 100 }, "o", "a");
  expect(costiRegistrati(1400, 900, d.acquisti)).toBe(900);
  expect(costiRegistrati(1400, 900.01, d.acquisti)).toBeNull();
});
it.each([{ rientri: -1 }, { ordine: "x" }, { azienda: "b" }, { revisione: {} }, { merce: {} }, { quote: null }, { quadro: null }, { economia: {} }])(
  "rifiuta una lettura incoerente %j", patch => expect(() => leggiFotografia({ ...dati, ...patch }, "o", "a")).toThrow());

const ordine = { id: "p", oda_number: "1", ordinato: 9000, registrato: 3200, fatture: [{ id: "f" }], costiDiretti: ["c"] };
const righe = ["A","B"].map(id => ({ id, purchase_order_id: "p", order_item_id: id, quantity: 100,
  unit_of_measure: "m", line_total: id === "A" ? 8000 : 1000 }));
const consegne: Consegna[] = righe.map(({id}): Consegna => ({ id, riga_id: id, order_item_id: id, purchase_order_item_id: id,
  tipo: "ingresso", quantita: 80, unita_misura: "m", consegna_origine_id: null }));
const saldi = righe.map(({id}) => ({ riga: id, consegnati: 80, usati: 60, rientrati: 5, disponibili: 15 }));
const q: Quota = { id: "q", ddt_riga: "A", quantita_ddt: 50, rettifica_di: null, fattura_id: "f", unita_ddt: "m",
  fattura: { stato: "contabilizzata", company_cost_id: "c" } };
const nota = { ...q, id: "n", fattura_id: "nc", rettifica_di: "q", quantita_ddt: 10 };
const fonti = { righe, consegne, saldi, quote: [nota, q] };
it("due prezzi, una nota e rientri a magazzino, registra una sola volta il netto", () => {
  expect(riconcilia(ordine, fonti)).toEqual({ consumato: 5400, provvisorio: 2200, residuo: 3600 });
});
it("il reso a fornitore è già detratto dal saldo del cantiere", () => {
  const reso = { ...consegne[0], id: "r", tipo: "reso", riga_id: "r", consegna_origine_id: "A", quantita: 10 };
  expect(riconcilia(ordine, { ...fonti, consegne: [...consegne, reso],
    saldi: [{...saldi[0], consegnati: 70, disponibili: 5}, saldi[1]] })?.consumato).toBe(5400);
});
it.each([[q,q], [nota], [q,{ ...nota, quantita_ddt: 51 }], [{ ...q, quantita_ddt: 61 }],
  [{ ...q, unita_ddt: "kg" }], [{ ...q, fattura: null }], [{ ...q, fattura_id: "x" }]])(
  "blocca quote ambigue o senza copertura %#", (...quote) => expect(riconcilia(ordine, { ...fonti, quote })).toBeNull());
