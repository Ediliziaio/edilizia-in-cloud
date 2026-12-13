import { stdout } from "node:process";
import { expect, it } from "vitest";
import { pianoAcquisti, type ContestoAcquisti } from "@/lib/distinta/pianoAcquisti";
import { generaDistinta } from "@/lib/distinta/generaDistinta";
import { collegaMateriali } from "@/lib/distinta/collegaArticoli";

it("97 · 5000 materiali, 200 fasi, 20000 righe ordine, un solo utilizzo per copertura", () => {
  const base = collegaMateriali(generaDistinta({ voci: [{ id: "v", descrizione_breve: "Fornitura di cemento", unita_misura: "kg", quantita: 100 }], scomposizioni: [] }).righe,
    { articoli: [], listini: [], giaUsati: [] })[0];
  const materiali = Array.from({length: 5000}, (_, i) => ({...base, chiave: String(i), phase_id: String(i % 200)}));
  const contesto: ContestoAcquisti = {
    magazzino: [], fornitori: [],
    fasi: Array.from({length: 200}, (_, i) => ({id: String(i), start_date: "2027-01-" + String(i % 28 + 1).padStart(2, "0")})),
    esistenti: materiali.map(m => ({id: m.chiave, chiave_materiale: m.chiave, stock_item_id: null as string | null})),
    coperture: Array.from({length: 20000}, (_, i) => ({id: String(i), order_item_id: String(i % 5000), quantity: 20,
      quantity_received: 0, unit_of_measure: "kg", purchase_orders: {id: "a", oda_number: "A", status: "confermato"}})),
  };
  const misure = [];
  for (let i=0; i<3; i++) {
    const start = performance.now();
    const piano = pianoAcquisti(materiali, contesto);
    misure.push(Math.round(performance.now()-start));
    expect(piano).toHaveLength(5000);
    expect(piano.every(r => r.nuovoOrdine === 20 && r.ordinato === 80)).toBe(true);
  }
  stdout.write(JSON.stringify({ benchmark: "piano-5000", misure }) + "\n");
}, 90000);
