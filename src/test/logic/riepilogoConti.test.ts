import { describe, expect, it } from "vitest";
import { riepilogoConti } from "@/lib/contabilita/riepilogoConti";
import type { ContoContabile, Scrittura } from "@/lib/contabilita/libroGiornale";

const conto = (id: string, natura: ContoContabile["natura"], codice = id, voce: string | null = null): ContoContabile => ({ id, codice, descrizione: id, natura, voce_cee: voce, sezione_cee: null, mastro_id: null, attivo: true, movimentabile: true });
const conti = [conto("costo", "costo"), conto("ricavo", "ricavo"), conto("cliente", "attivo"), conto("fornitore", "passivo"), conto("banca", "attivo", "AZ-1", "C.IV.1"), conto("cassa", "attivo", "06.02")];
const scrittura = (id: string, origine: string, righe: Array<[string, number, number]>, storno_di: string | null = null): Scrittura => ({ id, origine, storno_di, esercizio: 2026, numero: 1, data_registrazione: "2026-05-01", causale: origine, descrizione: null, documento_numero: null, documento_data: null, contabilita_righe: righe.map(([conto_id, dare, avere], i) => ({ riga: i + 1, conto_id, dare, avere, descrizione: null as string | null })) });

describe("Riepilogo della contabilità generale", () => {
  it("distingue la fattura dai pagamenti parziali senza sommare ricavi e incassi", () => {
    const r = riepilogoConti([
      scrittura("fattura", "fattura_emessa", [["cliente", 120, 0], ["ricavo", 0, 120]]),
      scrittura("acquisto", "fattura_ricevuta", [["costo", 80, 0], ["fornitore", 0, 80]]),
      scrittura("incasso", "incasso_fattura", [["banca", 30, 0], ["cliente", 0, 30]]),
      scrittura("pagamento", "pagamento_banca", [["fornitore", 15, 0], ["banca", 0, 15]]),
    ], conti);
    expect([r.totaleRicavi, r.totaleCosti, r.entrate, r.uscite]).toEqual([120, 80, 30, 15]);
    expect(r.liquidita.map(s => s.conto.id)).toEqual(["banca"]);
  });

  it("uno storno non crea un nuovo pagamento o un nuovo incasso", () => {
    const r = riepilogoConti([
      scrittura("incasso", "incasso", [["banca", 25.13, 0], ["cliente", 0, 25.13]]),
      scrittura("storno", "storno", [["cliente", 25.13, 0], ["banca", 0, 25.13]], "incasso"),
      scrittura("pagamento", "pagamento", [["fornitore", 18.21, 0], ["banca", 0, 18.21]]),
      scrittura("annullo", "storno", [["banca", 18.21, 0], ["fornitore", 0, 18.21]], "pagamento"),
    ], conti);
    expect([r.entrate, r.uscite]).toEqual([0, 0]);
  });

  it("giroconti interni e apertura non gonfiano la cassa operativa, ma restano nei saldi", () => {
    const r = riepilogoConti([
      scrittura("apertura", "apertura", [["banca", 1000, 0], ["fornitore", 0, 1000]]),
      scrittura("trasferimento", "giroconto", [["cassa", 100, 0], ["banca", 0, 100]]),
    ], conti);
    expect([r.entrate, r.uscite]).toEqual([0, 0]);
    expect(r.liquidita.reduce((n, s) => n + s.saldo, 0)).toBe(1000);
  });

  it("conserva rettifiche, note di credito e centesimi senza duplicare la scrittura sostituita", () => {
    const r = riepilogoConti([
      scrittura("vecchia", "fattura_ricevuta", [["costo", 10.11, 0], ["fornitore", 0, 10.11]]),
      scrittura("storno", "storno", [["costo", 0, 10.11], ["fornitore", 10.11, 0]], "vecchia"),
      scrittura("nuova", "fattura_ricevuta", [["costo", 10.11, 0], ["fornitore", 0, 10.11]]),
      scrittura("credito", "fattura_ricevuta", [["costo", 0, 0.1], ["fornitore", 0.1, 0]]),
    ], conti);
    expect(r.totaleCosti).toBe(10.01);
  });

  it("riconosce una lettura parziale o un conto non caricato invece di legittimare totali incompleti", () => {
    expect(riepilogoConti([scrittura("tagliata", "fattura_emessa", [["cliente", 100, 0]])], conti).incompleto).toBe(true);
    expect(riepilogoConti([scrittura("conto_assente", "fattura_emessa", [["cliente", 100, 0], ["non_letto", 0, 100]])], conti).incompleto).toBe(true);
    expect(riepilogoConti([], conti).incompleto).toBe(false);
  });
});
