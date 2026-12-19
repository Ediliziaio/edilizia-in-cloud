import { describe, expect, it } from "vitest";
import {
  fasciaMargine,
  fineFinestraGiorni,
  giornoLocale,
  margine,
  marginePercentuale,
  mediaPesata,
  percentuale,
  rapporto,
  scaduto,
  tassiCommerciali,
  tassoSuiTotali,
  variazionePercentuale,
} from "@/lib/kpi/definizioniComuni";

describe("Definizioni comuni dei KPI", () => {
  it("il caso commerciale fatto a mano", () => {
    const t = tassiCommerciali({
      lead: 100,
      appuntamentiFissati: 30,
      appuntamentiSvolti: 24,
      contratti: 6,
      spesa: 1000,
      valoreContratti: 60000,
      margineContratti: 15000,
      contattati: 70,
    });
    expect(t.costoPerLead).toBe(10);
    expect(t.tassoFissaggio).toBe(30);
    expect(t.showRate).toBe(80);
    expect(t.tassoChiusura).toBe(25);
    expect(t.conversioneLeadContratto).toBe(6);
    expect(t.costoPerContratto).toBeCloseTo(166.67, 2);
    expect(t.costoPerAppuntamento).toBeCloseTo(33.33, 2);
    expect(t.tassoContatto).toBe(70);
    expect(t.ticketMedio).toBe(10000);
    expect(t.roas).toBe(60);
    expect(t.roi).toBe(1400);
  });

  it("senza dati il tasso è «nessun dato», non zero", () => {
    const t = tassiCommerciali({ lead: 0, appuntamentiFissati: 0, appuntamentiSvolti: 0, contratti: 0, spesa: 0 });
    for (const v of Object.values(t)) expect(v).toBeNull();
    expect(rapporto(5, 0)).toBeNull();
    expect(rapporto(null, 10)).toBeNull();
    expect(percentuale(0, 10)).toBe(0); // zero vero: dieci fissati, nessuno svolto
  });

  it("il ROI senza margine noto non si inventa dal fatturato", () => {
    expect(tassiCommerciali({ spesa: 1000, valoreContratti: 5000, contratti: 1 }).roi).toBeNull();
  });

  it("la variazione su base zero non è +100%", () => {
    expect(variazionePercentuale(50, 0)).toBeNull();
    expect(variazionePercentuale(125, 100)).toBe(25);
    expect(variazionePercentuale(60, 100)).toBe(-40);
    expect(variazionePercentuale(-50, -100)).toBe(50);
    expect(variazionePercentuale(null, 100)).toBeNull();
  });

  it("un tasso su più righe si calcola sui totali, non come media dei tassi", () => {
    const venditori = [
      { svolti: 1, contratti: 1 }, // 100%
      { svolti: 99, contratti: 9 }, // 9,09%
      { svolti: 0, contratti: 0 }, // nessun dato: non pesa
    ];
    // media dei tassi: (100 + 9,09) / 2 = 54,5 — sbagliata
    expect(tassoSuiTotali(venditori, (v) => v.contratti, (v) => v.svolti)).toBe(10);
    expect(tassoSuiTotali([], () => 1, () => 1)).toBeNull();
  });

  it("la media pesata pesa sul numero di contratti", () => {
    const r = [
      { ticket: 1000, contratti: 1 },
      { ticket: 2000, contratti: 3 },
      { ticket: 99999, contratti: 0 },
    ];
    expect(mediaPesata(r, (x) => x.ticket, (x) => x.contratti)).toBe(1750);
  });

  it("margine e fasce con le stesse soglie ovunque", () => {
    expect(margine(1000, 800)).toBe(200);
    expect(marginePercentuale(1000, 800)).toBe(20);
    expect(marginePercentuale(0, 800)).toBeNull();
    expect(margine(1000, null)).toBeNull();
    expect(fasciaMargine(-0.1)).toBe("perdita");
    expect(fasciaMargine(0)).toBe("basso");
    expect(fasciaMargine(9.99)).toBe("basso");
    expect(fasciaMargine(10)).toBe("medio");
    expect(fasciaMargine(24.99)).toBe("medio");
    expect(fasciaMargine(25)).toBe("buono");
    expect(fasciaMargine(null)).toBeNull();
  });

  it("scaduto: solo ciò che scadeva prima di oggi, sul residuo", () => {
    const voci = [
      { residuo: 100, scadenza: "2026-12-17" },
      { residuo: 200, scadenza: "2026-12-18" }, // scade oggi: non è scaduta
      { residuo: 300, scadenza: "2026-12-01T10:00:00Z" },
      { residuo: 0, scadenza: "2026-11-01" }, // già incassata
      { residuo: 400, scadenza: null }, // senza scadenza
    ];
    expect(scaduto(voci, "2026-12-18")).toEqual({ importo: 400, quante: 2 });
  });

  it("«prossimi 7 giorni» sono oggi più i sei successivi, anche a cavallo d'anno", () => {
    expect(fineFinestraGiorni("2026-12-18", 7)).toBe("2026-12-24");
    expect(fineFinestraGiorni("2026-12-28", 7)).toBe("2027-01-03");
    expect(fineFinestraGiorni("2026-12-18", 1)).toBe("2026-12-18");
  });

  it("il giorno locale non è quello UTC", () => {
    expect(giornoLocale(new Date(2026, 11, 18, 0, 30))).toBe("2026-12-18");
  });
});
