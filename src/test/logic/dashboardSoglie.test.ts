/**
 * Dashboard Studio — soglie di colore e obiettivo dei widget numerici (tappa 6).
 * Tiene ferme le tre regole di soglie.ts: un valore che non c'è resta neutro, le soglie
 * valgono solo se sono due e in ordine, la percentuale esiste solo con un obiettivo > 0.
 */
import { describe, expect, it } from "vitest";
import {
  controllaSoglie,
  esitoSoglie,
  fasciaDelValore,
  obiettivoValido,
  percentualeObiettivo,
  piuBassoMeglio,
  soglieDaSalvare,
} from "@/lib/dashboardBuilder/soglie";

describe("fascia dal valore", () => {
  const soglie = { low: 10, high: 25 };

  it("più alto è meglio: sotto la prima male, dalla seconda bene, in mezzo attenzione", () => {
    expect(fasciaDelValore(9.99, soglie)).toBe("male");
    expect(fasciaDelValore(10, soglie)).toBe("attenzione");
    expect(fasciaDelValore(24.99, soglie)).toBe("attenzione");
    expect(fasciaDelValore(25, soglie)).toBe("bene");
    expect(fasciaDelValore(-3, soglie)).toBe("male");
  });

  it("più basso è meglio: fino alla prima bene, sopra la seconda male", () => {
    expect(fasciaDelValore(0, soglie, true)).toBe("bene");
    expect(fasciaDelValore(10, soglie, true)).toBe("bene");
    expect(fasciaDelValore(10.01, soglie, true)).toBe("attenzione");
    expect(fasciaDelValore(25, soglie, true)).toBe("attenzione");
    expect(fasciaDelValore(25.01, soglie, true)).toBe("male");
  });

  it("due soglie uguali: solo male e bene", () => {
    expect(fasciaDelValore(49, { low: 50, high: 50 })).toBe("male");
    expect(fasciaDelValore(50, { low: 50, high: 50 })).toBe("bene");
  });

  it("valore assente o non finito: nessuna fascia, mai verde", () => {
    for (const v of [null, undefined, NaN, Infinity, -Infinity]) {
      expect(fasciaDelValore(v, soglie)).toBeNull();
      expect(fasciaDelValore(v, soglie, true)).toBeNull();
    }
  });

  it("zero è un valore vero: prende la sua fascia", () => {
    expect(fasciaDelValore(0, soglie)).toBe("male");
  });

  it("soglie assenti, a metà o rovesciate: nessuna fascia", () => {
    expect(fasciaDelValore(30, undefined)).toBeNull();
    expect(fasciaDelValore(30, {})).toBeNull();
    expect(fasciaDelValore(30, { low: 10 })).toBeNull();
    expect(fasciaDelValore(30, { high: 25 })).toBeNull();
    expect(fasciaDelValore(30, { low: 25, high: 10 })).toBeNull();
    expect(fasciaDelValore(30, { low: NaN, high: 10 })).toBeNull();
  });
});

describe("controllo delle soglie", () => {
  it("vuote: niente da dire", () => {
    expect(controllaSoglie(undefined)).toEqual({ ok: false, vuote: true });
    expect(controllaSoglie({ lowerIsBetter: true })).toEqual({ ok: false, vuote: true });
  });
  it("in ordine: valide", () => {
    expect(controllaSoglie({ low: 0, high: 0 }).ok).toBe(true);
    expect(controllaSoglie({ low: -5, high: 12.5 }).ok).toBe(true);
  });
  it("una sola, rovesciate, non finite: si dice perché", () => {
    expect(controllaSoglie({ low: 3 }).errore).toMatch(/tutte e due/);
    expect(controllaSoglie({ high: 3 }).errore).toMatch(/tutte e due/);
    expect(controllaSoglie({ low: 9, high: 3 }).errore).toMatch(/più bassa/);
    expect(controllaSoglie({ low: Infinity, high: 3 }).errore).toMatch(/numeri/);
    expect(controllaSoglie({ low: 1, high: NaN }).errore).toMatch(/numeri/);
  });
});

describe("percentuale sull'obiettivo", () => {
  it("valore su obiettivo, anche oltre il 100%", () => {
    expect(percentualeObiettivo(41000, 50000)).toBe(82);
    expect(percentualeObiettivo(60000, 50000)).toBe(120);
    expect(percentualeObiettivo(0, 50000)).toBe(0);
  });
  it("obiettivo zero, negativo, assente o non finito: null, mai Infinity", () => {
    for (const o of [0, -10, null, undefined, NaN, Infinity]) {
      expect(percentualeObiettivo(100, o)).toBeNull();
      expect(obiettivoValido(o)).toBe(false);
    }
  });
  it("valore assente: null", () => {
    expect(percentualeObiettivo(null, 100)).toBeNull();
    expect(percentualeObiettivo(undefined, 100)).toBeNull();
    expect(percentualeObiettivo(NaN, 100)).toBeNull();
  });
});

describe("verso del widget", () => {
  it("non scelto: segue il senso della metrica nel registro", () => {
    expect(piuBassoMeglio({ metric: "overdue_receivables" })).toBe(true);
    expect(piuBassoMeglio({ metric: "payments_real" })).toBe(true);
    expect(piuBassoMeglio({ metric: "revenue_real" })).toBe(false);
    expect(piuBassoMeglio({ formula: "{a} / {b}" })).toBe(false);
    expect(piuBassoMeglio(undefined)).toBe(false);
  });
  it("scelto nel pannello: vince sul registro", () => {
    expect(piuBassoMeglio({ metric: "overdue_receivables", thresholds: { lowerIsBetter: false } })).toBe(false);
    expect(piuBassoMeglio({ metric: "revenue_real", thresholds: { lowerIsBetter: true } })).toBe(true);
  });
});

describe("esito per la scheda", () => {
  it("configurazione senza campi nuovi: tutto neutro", () => {
    expect(esitoSoglie(1234, { metric: "revenue_real" })).toMatchObject({
      fascia: null, percentuale: null, barra: null, obiettivo: null, sogliaSuperata: null,
    });
    expect(esitoSoglie(1234, undefined).fascia).toBeNull();
  });
  it("valore assente con soglie e obiettivo: tutto neutro", () => {
    const cfg = { metric: "revenue_real", target: 1000, thresholds: { low: 10, high: 20 } };
    expect(esitoSoglie(null, cfg)).toMatchObject({ fascia: null, percentuale: null, barra: null, sogliaSuperata: null });
  });
  it("in fascia male dice quale soglia è stata passata", () => {
    expect(esitoSoglie(5, { thresholds: { low: 10, high: 20 } }).sogliaSuperata).toBe(10);
    expect(esitoSoglie(30, { thresholds: { low: 10, high: 20, lowerIsBetter: true } }).sogliaSuperata).toBe(20);
    expect(esitoSoglie(15, { thresholds: { low: 10, high: 20 } }).sogliaSuperata).toBeNull();
  });
  it("lo scaduto sopra la seconda soglia è male anche senza scegliere il verso", () => {
    expect(esitoSoglie(9000, { metric: "overdue_receivables", thresholds: { low: 1000, high: 5000 } }).fascia).toBe("male");
    expect(esitoSoglie(500, { metric: "overdue_receivables", thresholds: { low: 1000, high: 5000 } }).fascia).toBe("bene");
  });
  it("la barretta resta fra 0 e 100, la percentuale no", () => {
    expect(esitoSoglie(150, { target: 100 })).toMatchObject({ percentuale: 150, barra: 100 });
    expect(esitoSoglie(-20, { target: 100 })).toMatchObject({ percentuale: -20, barra: 0 });
  });
});

describe("cosa si salva", () => {
  it("campi vuoti spariscono; senza niente il campo non c'è", () => {
    expect(soglieDaSalvare({})).toBeUndefined();
    expect(soglieDaSalvare({ low: undefined, high: undefined })).toBeUndefined();
    expect(soglieDaSalvare({ low: NaN })).toBeUndefined();
    expect(soglieDaSalvare({ low: 0, high: undefined })).toEqual({ low: 0 });
    expect(soglieDaSalvare({ low: 1, high: 2, lowerIsBetter: false })).toEqual({ low: 1, high: 2, lowerIsBetter: false });
  });
});
