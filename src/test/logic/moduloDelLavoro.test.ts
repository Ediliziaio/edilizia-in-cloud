// Il modulo dei preventivi dal lavoro chiesto su WhatsApp (07/12/2026).
import { describe, expect, it } from "vitest";
import { chiedeComputo, moduloDelLavoro } from "../../../shared/moduli/moduloDelLavoro";

describe("modulo dal lavoro", () => {
  it.each([
    ["Rifacimento bagno 6 mq: demolizione, pavimento e rivestimento, sostituzione vaso e bidet", { modulo: "bagni", modello: "completo" }],
    ["sostituire la vasca con un piatto doccia", { modulo: "bagni", modello: "vasca-doccia" }],
    ["sostituzione di vaso, bidet e lavabo", { modulo: "bagni", modello: "sanitari" }],
    ["nuovo box doccia e piatto doccia", { modulo: "bagni", modello: "doccia" }],
    ["rinnovo del bagno senza demolire", { modulo: "bagni", modello: "rinnovo" }],
    ["bagno per anziano senza barriere", { modulo: "bagni", modello: "accessibilita" }],
    ["rifacimento del tetto con tegole nuove e grondaie", { modulo: "tetti" }],
    ["sostituzione di 4 finestre in PVC e persiane", { modulo: "serramenti" }],
    ["installazione di 2 condizionatori split", { modulo: "climatizzazione" }],
    ["impianto fotovoltaico 6 kW con accumulo", { modulo: "fotovoltaico" }],
    ["cambio caldaia a condensazione", { modulo: "termoidraulico" }],
  ])("«%s»", (testo, atteso) => {
    expect(moduloDelLavoro(testo)).toEqual(atteso);
  });
  it("lavori generici: nessun modulo (si fa il computo)", () => {
    expect(moduloDelLavoro("tinteggiatura appartamento 80 mq")).toBeNull();
    expect(moduloDelLavoro("")).toBeNull();
  });
  it("«computo» detto esplicitamente", () => {
    expect(chiedeComputo("Fammi il computo per Luca Ferri: bagno di 5 mq")).toBe(true);
    expect(chiedeComputo("Preparami un preventivo per il bagno")).toBe(false);
    expect(chiedeComputo("computi metrici")).toBe(true);
  });
});
