import { beforeEach, describe, expect, it } from "vitest";
import * as m from "@/lib/subappaltatori/assegnaRighe";
import type { AffidamentoChiFaCosa } from "@/lib/subappaltatori/affidamentiCommessa";

const voce = { id: "v", phase_id: "f", descrizione: "Intonaco", unita: "m²", quantita: 100, importo: 3600, costo_materiali: 3.5, costo_manodopera: 24 };
const riga = (id: string, ditta: string, quantita: string, prezzo: string, altro = {}): m.RigaAssegnazione =>
  ({ id, voce_id: "v", attivita: "", ditta, quantita, prezzo, comprende: "posa", origine: "mano", ...altro });
const quota = (ditta: string, quantita: number, prezzo: number | null, altro = {}): AffidamentoChiFaCosa =>
  ({ id: ditta + quantita, voce_id: "v", subappaltatore_id: ditta, quantita, prezzo_unitario: prezzo, origine_prezzo: "manuale", comprende: "posa", stato: "bozza", ...altro });

describe("assegnazione a righe", () => {
  beforeEach(() => localStorage.clear());
  it("caso B: 60 × 22 + 40 × 25 = 2.320, 80 meno del budget, niente resta", () => {
    const righe = [riga("1", "a", "60", "22"), riga("2", "b", "40", "25")];
    expect(m.riepilogoAssegnazione(righe, [voce], [])).toMatchObject({ budget: 2400, nuovo: 2320, complessivo: 2320, residuo: 80, scostamento: -80, scostamentoPct: -3.3, ditte: 2 });
    expect(m.controllaRighe(righe, [voce], []).size).toBe(0);
  });
  it("un metro in più ferma tutte le righe della voce e dice quanto resta", () => {
    const e = m.controllaRighe([riga("1", "a", "60", "22"), riga("2", "b", "41", "25")], [voce], []);
    expect([...e.values()]).toEqual([1, 2].map(() => ({ campo: "quantita", codice: "residuo", residuo: 100 })));
    expect(m.controllaRighe([riga("3", "b", "1", "25")], [voce], [quota("a", 100, 22)]).get("3")).toMatchObject({ codice: "residuo", residuo: 0 });
  });
  it("il prezzo mancante non è zero: resta fuori e lo scostamento non si calcola", () => {
    const r = m.riepilogoAssegnazione([riga("1", "a", "60", "22"), riga("2", "b", "40", "")], [voce], []);
    expect(r).toMatchObject({ nuovo: 1320, senzaPrezzo: 1, scostamento: null, motivo: "prezzo" });
    expect(m.righeDaInviare([riga("2", "b", "40", "")], [])[0].prezzo).toBeNull();
    expect(m.righeDaInviare([riga("2", "b", "40", "0")], [])[0].prezzo).toBe(0);
  });
  it("senza stima il budget non c'è, e non vale zero", () => {
    expect(m.riepilogoAssegnazione([riga("1", "a", "60", "22")], [{ ...voce, costo_manodopera: 0 }], [])).toMatchObject({ budget: null, residuo: null, scostamento: null, motivo: "stima" });
  });
  it("con fornitura e posa il budget comprende i materiali", () => {
    expect(m.riepilogoAssegnazione([riga("1", "a", "100", "30", { comprende: "fornitura_e_posa" })], [voce], [])).toMatchObject({ budget: 2750, scostamento: 250 });
  });
  it("ditta doppia, prezzo a tre decimali, quantità assente, altro prezzo sulla quota in bozza", () => {
    const codice = (righe: m.RigaAssegnazione[], q: AffidamentoChiFaCosa[] = []) => m.controllaRighe(righe, [voce], q).get(righe.at(-1)!.id)?.codice;
    expect(codice([riga("1", "a", "10", "22"), riga("2", "a", "10", "22")])).toBe("doppia");
    expect(codice([riga("1", "a", "10", "22,345")])).toBe("prezzo");
    expect(codice([riga("1", "a", "", "22")])).toBe("quantita");
    expect(codice([riga("1", "", "5", "22")])).toBe("ditta");
    expect(codice([riga("1", "a", "10", "23")], [quota("a", 20, 22)])).toBe("altro_prezzo");
    expect(codice([riga("1", "a", "10", "23")], [quota("a", 20, 22, { stato: "a_contratto" })])).toBeUndefined();
  });
  it("manda ciò che la persona vedeva, per attività", () => {
    const q = [quota("a", 20, 22), quota("b", 30, 25), quota("a", 90, 5, { attivita: "Noleggio" })];
    expect(m.righeDaInviare([riga("1", "a", "10,5", "22")], q)[0]).toMatchObject({ quantita: 10.5, gia_affidata: 50, gia_ditta: 20 });
    expect(m.disponibile(voce, "noleggio", q)).toBe(10);
  });
  it("i decimali non lasciano resti", () => {
    expect(m.importoRiga(0.1 + 0.2, 10)).toBe(3);
    expect(m.controllaRighe([riga("1", "a", "0,1", "1"), riga("2", "b", "0,2", "1")], [{ ...voce, quantita: 0.3 }], []).size).toBe(0);
  });
  it("la bozza si rilegge, scade dopo 30 giorni ed è di un solo utente", () => {
    const k = m.chiaveBozzaAssegnazione("u", "az", "o")!;
    expect(m.salvaBozzaAssegnazione(k, [riga("1", "a", "10", "22")], "", 1000)).toBe(true);
    expect(m.leggiBozzaAssegnazione(k, 2000)?.righe).toHaveLength(1);
    expect(m.leggiBozzaAssegnazione(m.chiaveBozzaAssegnazione("altro", "az", "o"), 2000)).toBeNull();
    expect(m.leggiBozzaAssegnazione(k, 1000 + 31 * 86400000)).toBeNull();
  });
});
