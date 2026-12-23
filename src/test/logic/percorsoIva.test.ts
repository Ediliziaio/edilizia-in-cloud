import { describe, expect, it } from "vitest";
import { passoAttuale, percorsoIva, periodiFiniti, TRIBUTI_IVA_PERIODICI, type DatiPercorsoIva } from "@/lib/contabilita/percorsoIva";

const OGGI = "2026-11-23";
const base: DatiPercorsoIva = {
  impostazioniCompilate: true, periodicita: "mensile", acquistiSenzaRicezione: 0, senzaImporti: [],
  lipe: [], lipeRegistrate: 0, f24Iva: [],
};
const stati = (d: DatiPercorsoIva) => Object.fromEntries(percorsoIva(d, 2026, OGGI).map((p) => [p.chiave, p.stato]));
const lipe = (mesi: number[], daVersare = true) => mesi.map((m) => {
  const mm = String(m).padStart(2, "0");
  return { dal: `2026-${mm}-01`, al: new Date(Date.UTC(2026, m, 0)).toISOString().slice(0, 10), daVersare };
});

describe("periodi finiti", () => {
  it("mensile: i mesi chiusi prima di oggi", () => {
    expect(periodiFiniti(2026, "mensile", OGGI).map((p) => p.nome)).toEqual(
      ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre"].map((m) => `${m} 2026`));
  });
  it("trimestrale: i trimestri chiusi; un anno passato li ha tutti", () => {
    expect(periodiFiniti(2026, "trimestrale", OGGI)).toHaveLength(3);
    expect(periodiFiniti(2025, "trimestrale", OGGI)).toHaveLength(4);
  });
});

describe("percorso guidato IVA", () => {
  it("una LIPE senza IVA non resta «da registrare» per sempre: non ha una scrittura", () => {
    const d = { ...base, lipe: lipe([1, 2, 3]).map((l, i) => ({ ...l, senzaIva: i === 1 })), lipeRegistrate: 2 };
    expect(stati(d).contabilita).toBe("fatto");
    expect(stati({ ...d, lipeRegistrate: 1 }).contabilita).toBe("da_fare");
  });

  it("i versamenti dei periodi sono mesi e trimestri: né l'acconto né il saldo annuale", () => {
    expect(TRIBUTI_IVA_PERIODICI).toHaveLength(16);
    expect(TRIBUTI_IVA_PERIODICI).toEqual(expect.arrayContaining(["6001", "6012", "6031", "6034"]));
    for (const c of ["6013", "6035", "6099"]) expect(TRIBUTI_IVA_PERIODICI).not.toContain(c);
  });

  it("un anno importato e mai liquidato: si parte dalle impostazioni", () => {
    const passi = percorsoIva({
      ...base, impostazioniCompilate: false, periodicita: null, acquistiSenzaRicezione: 732,
      senzaImporti: [{ data: "2026-01-10", lato: "emesse" }, { data: "2026-07-03", lato: "ricevute" }], lipe: [], f24Iva: [],
    }, 2026, OGGI);
    expect(passi.map((p) => p.stato)).toEqual(["da_fare", "da_fare", "avviso", "in_attesa", "in_attesa", "in_attesa"]);
    expect(passoAttuale(passi)?.chiave).toBe("impostazioni");
    expect(passi[1].dettaglio).toMatch(/^732 fatture ricevute sono senza data di ricezione SDI/);
    expect(passi[2].dettaglio).toMatch(/1 emessa e 1 ricevuta col solo totale \(gennaio, luglio\)/);
  });

  it("le LIPE dicono quante ne mancano e qual è la prossima", () => {
    const passi = percorsoIva({ ...base, lipe: lipe([1, 2, 3]) }, 2026, OGGI);
    const p = passi.find((x) => x.chiave === "lipe")!;
    expect(p.stato).toBe("da_fare");
    expect(p.dettaglio).toBe("3 di 10 periodi già finiti confermati. Prossimo: aprile 2026.");
    expect(p.azione).toEqual({ etichetta: "Conferma aprile", vai: "lipe", periodo: 4 });
  });

  it("le LIPE confermate e non registrate portano al giroconto", () => {
    const d = { ...base, lipe: lipe([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), lipeRegistrate: 8 };
    expect(stati(d)).toMatchObject({ lipe: "fatto", contabilita: "da_fare" });
    expect(passoAttuale(percorsoIva(d, 2026, OGGI))?.azione).toEqual({ etichetta: "Registra", vai: "giroconto" });
  });

  // 22/12/2026: «Apri F24» portava al registro (e sul mese di oggi, vuoto) anche quando l'F24 mancava ancora.
  it("F24: dice quale periodo non ce l'ha e apre quella liquidazione; quelli da pagare li apre nel loro mese", () => {
    const tutte = lipe([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const f24 = (mesi: number[], pagato: boolean) => mesi.map((m) => ({ codice: String(6000 + m), pagato }));
    const passo = (d: Partial<DatiPercorsoIva>) => percorsoIva({ ...base, lipe: tutte, lipeRegistrate: 10, ...d }, 2026, OGGI).at(-1)!;
    const manca = passo({ f24Iva: [...f24([5], false), ...f24([1, 2, 3, 6, 7, 8, 9, 10], true)] });
    expect(manca.dettaglio).toBe("1 F24 IVA da pagare · 1 liquidazione da versare senza F24");
    expect(manca.azione).toEqual({ etichetta: "Crea l'F24 di aprile", vai: "lipe", periodo: 4 });
    expect(passo({ f24Iva: [...f24([8, 5], false), ...f24([1, 2, 3, 4, 6, 7, 9, 10], true)] })).toMatchObject({ dettaglio: "2 F24 IVA da pagare", azione: { etichetta: "Apri F24", vai: "f24", periodo: 5 } });
    expect(stati({ ...base, lipe: tutte, lipeRegistrate: 10, f24Iva: f24([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], true) })).toEqual({
      impostazioni: "fatto", ricezione: "fatto", documenti: "fatto", lipe: "fatto", contabilita: "fatto", f24: "fatto",
    });
    expect(passo({ f24Iva: null }).stato).toBe("fatto"); // registro non leggibile: nessuna affermazione
  });

  it("F24 a trimestri: il codice è 603x e il registro lo tiene nell'ultimo mese", () => {
    const trimestri = [{ dal: "2026-01-01", al: "2026-03-31", daVersare: true }, { dal: "2026-04-01", al: "2026-06-30", daVersare: true }];
    const passo = (f24Iva: DatiPercorsoIva["f24Iva"]) => percorsoIva({ ...base, periodicita: "trimestrale", lipe: trimestri, lipeRegistrate: 2, f24Iva }, 2026, OGGI).at(-1)!;
    expect(passo([{ codice: "6031", pagato: true }]).azione).toEqual({ etichetta: "Crea l'F24 del 2° trimestre", vai: "lipe", periodo: 2 });
    expect(passo([{ codice: "6031", pagato: true }, { codice: "6032", pagato: false }]).azione).toEqual({ etichetta: "Apri F24", vai: "f24", periodo: 6 });
    expect(percorsoIva({ ...base, periodicita: "trimestrale", lipe: trimestri, lipeRegistrate: 2, f24Iva: [] }, 2026, OGGI).find((p) => p.chiave === "lipe")?.azione)
      .toEqual({ etichetta: "Conferma 3° trimestre", vai: "lipe", periodo: 3 });
  });

  it("gli avvisi non fermano il percorso; senza permesso sulle LIPE il passo resta da fare", () => {
    const passi = percorsoIva({ ...base, senzaImporti: [{ data: "2026-02-01", lato: "ricevute" }], lipe: null }, 2026, OGGI);
    expect(passi.find((p) => p.chiave === "documenti")?.stato).toBe("avviso");
    expect(passoAttuale(passi)?.chiave).toBe("lipe");
  });
});
