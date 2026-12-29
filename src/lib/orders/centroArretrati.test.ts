import { describe, expect, it } from "vitest";
import {
  filtraArretrati, filtriArretratiAttivi, FILTRI_ARRETRATI_VUOTI, indicatoriArretrati, intervalloArretrati, leggiArretrati, mesiDelRiepilogo, mesiForseRiaperti,
  ordinaArretrati, percentoControllato, raggruppaArretrati, ritardoInserimento, scelteArretrati, urgenzaArretrati, type FiltriArretrati, type RispostaArretrati,
} from "./centroArretrati";
import { arretrato } from "@/test/fixtures/arretrati";

const OGGI = "2026-12-28";
const con = (f: Partial<FiltriArretrati>) => ({ ...FILTRI_ARRETRATI_VUOTI, ...f });
const ids = (v: { id: string }[]) => v.map((x) => x.id);

describe("il periodo degli arretrati finisce con l'ultimo mese concluso", () => {
  it("mesi conclusi, anni e cambio d'anno", () => {
    const p = (periodo: string, oggi = OGGI) => intervalloArretrati({ periodo, da: "", a: "" }, oggi);
    expect(p("")).toEqual({});
    expect(p("mese-prima")).toEqual({ da: "2026-11-01", a: "2026-11-30" });
    expect(p("ultimi-3")).toEqual({ da: "2026-09-01", a: "2026-11-30" });
    expect(p("ultimi-12")).toEqual({ da: "2025-12-01", a: "2026-11-30" });
    expect(p("mese-prima", "2027-01-02")).toEqual({ da: "2026-12-01", a: "2026-12-31" });
    expect(p("anno-prima", "2027-01-02")).toEqual({ da: "2026-01-01", a: "2026-12-31" });
    expect(p("m:2024-02")).toEqual({ da: "2024-02-01", a: "2024-02-29" });
    expect(p("a:2024")).toEqual({ da: "2024-01-01", a: "2024-12-31" });
  });
  it("due date storte non mostrano tutto: non mostrano niente", () => {
    expect(intervalloArretrati({ periodo: "intervallo", da: "2026-11-30", a: "2026-11-01" }, OGGI)).toBeNull();
    expect(filtraArretrati([arretrato("a")], con({ periodo: "intervallo", da: "", a: "" }), OGGI)).toEqual([]);
  });
});

describe("tre tempi diversi", () => {
  it("inserito nello stesso mese non è un ritardo; a mese finito sì, contato dalla giornata, nel fuso italiano", () => {
    expect(ritardoInserimento("2026-11-10", "2026-11-29T10:00:00Z")).toBeNull();
    expect(ritardoInserimento("2026-10-10", "2026-12-15T10:00:00Z")).toBe(66);
    expect(ritardoInserimento("2026-11-30", "2026-11-30T23:30:00Z"), "in Italia è già il 1° dicembre").toBe(1);
  });
  it("l'anzianità è della giornata, l'attesa di quando aspetta il controllo", () => {
    const [v] = leggiArretrati({ primo_del_mese: "2026-12-01", voci: [{ id: "r", order_id: "o", data: "2026-10-01", motivo: "ricontrollo", inserito_il: "2026-10-01T10:00:00Z", evento_il: "2026-12-26T10:00:00Z", ore_lavorate: 0, presenze: [] }],
      commesse: { o: { client_name: "Rossi" } }, persone: {}, dipendenti: {}, squadre: {} } as RispostaArretrati, OGGI);
    expect(v).toMatchObject({ giorni: 88, attesa: 2, ritardo: null, motivo: "ricontrollo", anomalie: expect.arrayContaining(["Senza ore"]) });
  });
});

describe("filtri, indicatori e gruppi escono dallo stesso elenco", () => {
  const voci = [
    arretrato("vecchio", { data: "2024-12-20", orderId: "o2", cantiere: "Como", committente: { chiave: "k2", nome: "Beta" } }),
    arretrato("tardi", { data: "2026-10-10", inseritoIl: "2026-12-15T10:00:00Z", persone: [{ chiave: "e:a", nome: "Anna" }, { chiave: "e:b", nome: "Bruno" }] }),
    arretrato("cambiato", { data: "2026-11-20", motivo: "ricontrollo", ore: 0, anomalie: ["Senza ore"] }),
  ];
  it("si combinano, e «Azzera» torna al punto di partenza", () => {
    expect(ids(filtraArretrati(voci, con({ periodo: "ultimi-3", committente: "k1", eta: "61-90" }), OGGI))).toEqual(["tardi"]);
    expect(ids(filtraArretrati(voci, con({ eta: "oltre-180" }), OGGI))).toEqual(["vecchio"]);
    expect(ids(filtraArretrati(voci, con({ stato: "ritardo" }), OGGI))).toEqual(["tardi"]);
    expect(ids(filtraArretrati(voci, con({ stato: "ricontrollo" }), OGGI))).toEqual(["cambiato"]);
    expect(ids(filtraArretrati(voci, con({ stato: "anomalie" }), OGGI))).toEqual(["cambiato"]);
    expect(ids(filtraArretrati(voci, con({ q: "bruno monza" }), OGGI))).toEqual(["tardi"]);
    expect(filtriArretratiAttivi(con({ gruppo: "mese", ordine: "recenti" }))).toBe(false);
    expect(filtriArretratiAttivi(con({ q: "x" }))).toBe(true);
  });
  it("le fasce di anzianità non lasciano buchi e non si sovrappongono", () => {
    for (let g = 1; g < 400; g++) expect(["1-7", "8-15", "16-30", "31-60", "61-90", "91-180", "oltre-180"].filter((eta) => filtraArretrati([arretrato("x", { giorni: g })], con({ eta }), OGGI).length), String(g)).toHaveLength(1);
  });
  it("il ricontrollo è dentro il totale, non in più", () => {
    expect(indicatoriArretrati(voci)).toMatchObject({ documenti: 3, cantieri: 2, committenti: 2, mesi: 3, daRicontrollare: 1, inRitardo: 1, oltre30: 3, oltre90: 1, piuVecchio: 738, ore: 16 });
    expect(indicatoriArretrati([])).toMatchObject({ documenti: 0, piuVecchio: 0 });
  });
  it("prima i più vecchi, se non si sceglie altro", () => {
    expect(ids(ordinaArretrati(voci, ""))).toEqual(["vecchio", "tardi", "cambiato"]);
    expect(ids(ordinaArretrati(voci, "recenti"))).toEqual(["cambiato", "tardi", "vecchio"]);
    expect(ids(ordinaArretrati(voci, "inserimento"))[0]).toBe("tardi");
  });
  it("un documento con due persone sta sotto entrambe, ma resta uno; finito il gruppo, il gruppo non c'è più", () => {
    const g = raggruppaArretrati(voci, "persona");
    expect(g.find((x) => x.nome === "Anna")!.voci).toHaveLength(3);
    expect(g.find((x) => x.nome === "Bruno")!.voci).toHaveLength(1);
    expect(raggruppaArretrati(voci, "cantiere")).toHaveLength(2);
    expect(raggruppaArretrati(voci.filter((v) => v.id !== "vecchio"), "cantiere")).toHaveLength(1);
    expect(raggruppaArretrati(voci.filter((v) => v.id !== "vecchio"), "mese").map((x) => x.chiave)).not.toContain("2024-12");
    expect(scelteArretrati(voci, (v) => v.persone).map((x) => x.label)).toEqual(["Anna (3)", "Bruno (1)"]);
  });
  it("la priorità sale a 31, 61 e 91 giorni", () => {
    expect([30, 31, 60, 61, 90, 91].map(urgenzaArretrati)).toEqual(["ordinaria", "media", "media", "alta", "alta", "molto-alta"]);
  });
});

describe("il riepilogo dei mesi", () => {
  it("un mese senza documenti c'è ma non è un mese completato; la percentuale non arrotonda a 100", () => {
    const m = mesiDelRiepilogo([{ chiave: "2026-11", totali: 262, controllati: 261, da_controllare: 1, da_ricontrollare: 0, riaperto: false }], "2026-10-01", "2026-11-30");
    expect(m.map((x) => [x.chiave, x.vuoto])).toEqual([["2026-11", false], ["2026-10", true]]);
    expect(percentoControllato(261, 262)).toBe(99.6);
    expect(percentoControllato(18, 42)).toBe(42.9);
    expect(percentoControllato(9999, 10000)).toBeLessThan(100);
    expect(percentoControllato(0, 0)).toBe(0);
  });
  it("si chiede al database se un mese si è riaperto solo dove può essere successo", () => {
    expect(mesiForseRiaperti([arretrato("a", { data: "2026-11-10" })])).toEqual([]);
    expect(mesiForseRiaperti([arretrato("a", { data: "2026-10-10", inseritoIl: "2026-12-15T10:00:00Z" })])).toEqual(["2026-10"]);
  });
});
