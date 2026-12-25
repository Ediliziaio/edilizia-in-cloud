import { describe, expect, it } from "vitest";
import {
  appartieneAllaVista, contaPerStato, eBozzaVuota, eDaSeguire, etichettaEta, giorniDa, situazionePreventivo, vistaDaTesto,
} from "@/lib/preventivi/elencoPreventivi";

const ADESSO = new Date("2026-10-02T12:00:00Z");
const giorniFa = (n: number) => new Date(ADESSO.getTime() - n * 86_400_000).toISOString();
const riga = (stato_unif: string, totale: number | null, data = giorniFa(0)) => ({ stato_unif, totale, data });

describe("bozze vuote", () => {
  it("è vuota la bozza senza importo, a zero o negativo", () => {
    expect(eBozzaVuota(riga("bozza", null))).toBe(true);
    expect(eBozzaVuota(riga("bozza", 0))).toBe(true);
    expect(eBozzaVuota(riga("bozza", -5))).toBe(true);
  });
  it("una bozza con importo, o un altro stato, non lo è", () => {
    expect(eBozzaVuota(riga("bozza", 335.5))).toBe(false);
    expect(eBozzaVuota(riga("in_corso", 0))).toBe(false);
    expect(eBozzaVuota(riga("perso", null))).toBe(false);
  });
});

describe("da seguire", () => {
  it("solo i preventivi in corso fermi da almeno 7 giorni", () => {
    expect(eDaSeguire(riga("in_corso", 100, giorniFa(7)), ADESSO)).toBe(true);
    expect(eDaSeguire(riga("in_corso", 100, giorniFa(6)), ADESSO)).toBe(false);
    expect(eDaSeguire(riga("bozza", 100, giorniFa(30)), ADESSO)).toBe(false);
    expect(eDaSeguire(riga("vinto", 100, giorniFa(30)), ADESSO)).toBe(false);
  });
  it("una data non valida non finisce tra quelli da seguire", () => {
    expect(eDaSeguire(riga("in_corso", 100, "boh"), ADESSO)).toBe(false);
  });
  it("la vista filtra come dichiarato", () => {
    const v = riga("in_corso", 10, giorniFa(20));
    expect(appartieneAllaVista(v, "tutte", ADESSO)).toBe(true);
    expect(appartieneAllaVista(v, "da_seguire", ADESSO)).toBe(true);
    expect(appartieneAllaVista(v, "bozze_vuote", ADESSO)).toBe(false);
  });
  it("testo sconosciuto nell'indirizzo = tutte", () => {
    expect(vistaDaTesto("da_seguire")).toBe("da_seguire");
    expect(vistaDaTesto("zzz")).toBe("tutte");
    expect(vistaDaTesto(null)).toBe("tutte");
  });
});

describe("quanto tempo fa", () => {
  it.each([
    [0, "oggi"], [1, "ieri"], [3, "3 giorni fa"], [13, "13 giorni fa"],
    [14, "2 sett. fa"], [45, "6 sett. fa"], [90, "3 mesi fa"], [400, "1 anno fa"], [800, "2 anni fa"],
  ])("%i giorni → %s", (g, atteso) => {
    expect(etichettaEta(giorniFa(g), ADESSO)).toBe(atteso);
  });
  it("data non valida → null; data nel futuro → oggi", () => {
    expect(etichettaEta("boh", ADESSO)).toBeNull();
    expect(giorniDa("boh", ADESSO)).toBeNull();
    expect(etichettaEta(giorniFa(-3), ADESSO)).toBe("oggi");
  });
});

describe("conteggi per stato", () => {
  it("la somma degli stati, «altro» compreso, torna col totale", () => {
    const c = contaPerStato([riga("bozza", 0), riga("bozza", 1), riga("in_corso", 1), riga("altro", 1)]);
    expect(c.all).toBe(4);
    expect((c.bozza ?? 0) + (c.in_corso ?? 0) + (c.vinto ?? 0) + (c.perso ?? 0) + (c.altro ?? 0)).toBe(c.all);
  });
});

describe("offerte in scadenza (31/10/2026)", () => {
  const traGiorni = (n: number) => new Date(ADESSO.getTime() + n * 86_400_000).toISOString();
  const conScadenza = (stato: string, n: number | null) => ({ ...riga(stato, 1000), scadenza: n == null ? null : traGiorni(n) });
  it("dice quanto manca, o da quanto è scaduta", async () => {
    const { etichettaScadenza, giorniAllaScadenza } = await import("@/lib/preventivi/elencoPreventivi");
    expect(giorniAllaScadenza(conScadenza("in_corso", 5), ADESSO)).toBe(5);
    expect(etichettaScadenza(conScadenza("in_corso", 0), ADESSO)).toBe("scade oggi");
    expect(etichettaScadenza(conScadenza("in_corso", 1), ADESSO)).toBe("scade domani");
    expect(etichettaScadenza(conScadenza("in_corso", 9), ADESSO)).toBe("scade tra 9 giorni");
    expect(etichettaScadenza(conScadenza("in_corso", -1), ADESSO)).toBe("scaduto ieri");
    expect(etichettaScadenza(conScadenza("in_corso", -12), ADESSO)).toBe("scaduto da 12 giorni");
    expect(etichettaScadenza(conScadenza("in_corso", null), ADESSO)).toBeNull();
  });
  it("in scadenza: solo i preventivi in corso, entro 7 giorni o già scaduti", async () => {
    const { eInScadenza } = await import("@/lib/preventivi/elencoPreventivi");
    expect(eInScadenza(conScadenza("in_corso", 3), ADESSO)).toBe(true);
    expect(eInScadenza(conScadenza("in_corso", -4), ADESSO)).toBe(true);
    expect(eInScadenza(conScadenza("in_corso", 20), ADESSO)).toBe(false);
    expect(eInScadenza(conScadenza("vinto", 3), ADESSO)).toBe(false);
    expect(eInScadenza(conScadenza("in_corso", null), ADESSO)).toBe(false);
    expect(appartieneAllaVista(conScadenza("in_corso", 2), "in_scadenza", ADESSO)).toBe(true);
    expect(vistaDaTesto("in_scadenza")).toBe("in_scadenza");
  });
});

describe("stato leggibile e prossima cosa da fare", () => {
  const t = (f: string, v?: Record<string, string | number>) => f.replace(/\{(\w+)\}/g, (_, k) => String(v?.[k]));
  const dice = (r: Parameters<typeof situazionePreventivo>[0]) => situazionePreventivo(r, t, ADESSO);
  const tra = (n: number) => giorniFa(-n);

  it("una bozza si completa se è vuota, si manda se ha un importo", () => {
    expect(dice(riga("bozza", 0)).cosa).toBe("Completa le voci");
    expect(dice(riga("bozza", 100))).toEqual({ stato: null, urgente: false, cosa: "Invia al cliente", perche: null });
  });
  it("inviato, visto, da richiamare, scaduto", () => {
    const inviato = { ...riga("in_corso", 100), fase: "inviato" };
    expect(dice(inviato)).toMatchObject({ stato: null, cosa: "Aspetta la risposta" });
    expect(dice({ ...inviato, apertoIl: giorniFa(1) })).toMatchObject({ stato: "Visto dal cliente", urgente: false });
    expect(dice({ ...inviato, data: giorniFa(12) })).toEqual({ stato: "Da richiamare", urgente: true, cosa: "Richiama il cliente", perche: "fermo da 12 giorni" });
    expect(dice({ ...inviato, scadenza: tra(1) })).toMatchObject({ stato: "Da richiamare", perche: "scade domani" });
    expect(dice({ ...inviato, scadenza: tra(-5) })).toEqual({ stato: "Scaduto", urgente: true, cosa: "Rinnova la validità", perche: "scaduto da 5 giorni" });
    expect(dice({ ...inviato, scaduto: true })).toMatchObject({ stato: "Scaduto", perche: null });
  });
  it("una fase scelta a mano resta scritta; un preventivo mai mandato si manda, non si richiama", () => {
    expect(dice({ ...riga("in_corso", 100, giorniFa(20)), fase: "trattativa" })).toMatchObject({ stato: null, urgente: true, cosa: "Richiama il cliente" });
    expect(dice({ ...riga("in_corso", 100, giorniFa(20)), fase: "pronto" })).toMatchObject({ stato: null, urgente: true, cosa: "Invia al cliente" });
  });
  it("accettato: la commessa, se manca; perso: niente", () => {
    expect(dice({ ...riga("vinto", 100), daTrasformare: true }).cosa).toBe("Crea la commessa");
    expect(dice(riga("vinto", 100)).cosa).toBeNull();
    expect(dice(riga("perso", 100, giorniFa(90)))).toEqual({ stato: null, urgente: false, cosa: null, perche: null });
  });
});
