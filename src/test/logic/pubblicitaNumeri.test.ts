import { describe, expect, it } from "vitest";
import { format, addDays } from "date-fns";
import { calcolaNumeri, campagnaDelContatto, giudicaCosto, periodoPrecedente, settimane, spendeSenzaContatti, spesaMassimaCent, type CampagnaDaContare, type ContattoInserzione, type RigaSpesa } from "@/lib/ads/numeriInserzioni";
import { cosaManca, dividiBudget, linkConCampagna, leggiRisposte, RISPOSTE_VUOTE, salvaRisposte, testiProposti } from "@/lib/ads/creazioneGuidata";
import { spiegaErroreFacebook } from "@/lib/ads/erroriFacebook";

const g = (n: number) => format(addDays(new Date(), n), "yyyy-MM-dd");
const periodo = { da: g(-29), a: g(0) };
const c = (id: string, extra: Partial<CampagnaDaContare> = {}): CampagnaDaContare => ({ id, nome: `Campagna ${id}`, piattaforma: "meta", codice: `fb-${id}`, inCorso: true, pubblicata: true, pubblicataIl: "2026-01-01T00:00:00Z", ...extra });
const spesa = (campagna: string, giorni: number[], cent = 1000): RigaSpesa[] => giorni.map((d): RigaSpesa => ({ piattaforma: "meta", campagna, nome: null, giorno: g(d), cent }));
const contatto = (id: string, codice: string, giorno = -1): ContattoInserzione => ({ id, created_at: `${g(giorno)}T10:00:00`, attr_campaign: codice });

describe("i numeri della Pubblicità", () => {
  it("contano solo il periodo, non tutto lo storico", () => {
    const n = calcolaNumeri({ campagne: [c("a")], spese: spesa("a", [-1, -2, -100]), contatti: [contatto("1", "fb-a"), contatto("2", "fb-a", -90)], periodo });
    expect(n.totale).toMatchObject({ spesaCent: 2000, contatti: 1, costoCent: 2000 });
  });

  it("una spesa non letta è vuota, mai zero, e un totale a cui manca una parte non si mostra", () => {
    const n = calcolaNumeri({ campagne: [c("a"), c("b")], spese: spesa("a", [-1]), contatti: [], periodo });
    expect(n.perCampagna.get("b")).toMatchObject({ spesaCent: null, motivo: "non_letta" });
    expect(n.totale.spesaCent).toBeNull();
    expect(n.senzaSpesa).toEqual(["b"]);
    expect(calcolaNumeri({ campagne: [c("a")], spese: null, contatti: null, periodo }).totale).toMatchObject({ spesaCent: null, contatti: null, costoCent: null });
  });

  it("zero contatti: il costo per contatto non esiste", () => {
    expect(calcolaNumeri({ campagne: [c("a")], spese: spesa("a", [-1]), contatti: [], periodo }).totale).toMatchObject({ contatti: 0, costoCent: null });
  });

  it("un contatto sta in una campagna sola: conta il codice o il nome identico, non «contiene»", () => {
    const campagne = [c("a", { nome: "Bagni" }), c("b", { nome: "Bagni Monza" })];
    expect(campagnaDelContatto(contatto("1", "Bagni Monza"), campagne)).toBe("b");
    expect(campagnaDelContatto(contatto("1", "Bagni Monza estate"), campagne)).toBeNull();
    expect(campagnaDelContatto(contatto("1", "Bagni"), [c("a", { nome: "Bagni" }), c("b", { nome: "bagni" })])).toBeNull();
  });

  it("il confronto usa gli stessi giorni subito prima, e solo se sono stati letti", () => {
    expect(periodoPrecedente({ da: "2026-12-01", a: "2026-12-10" })).toEqual({ da: "2026-11-21", a: "2026-11-30" });
    const poco = calcolaNumeri({ campagne: [c("a")], spese: spesa("a", [-1, -35]), contatti: [], periodo });
    expect(poco.totale.spesaPrimaCent).toBeNull();
    const tutto = calcolaNumeri({ campagne: [c("a")], spese: spesa("a", [-1, -35, -59, -60]), contatti: [], periodo });
    expect(tutto.totale.spesaPrimaCent).toBe(2000);
  });

  it("su pochi contatti non si dà nessun giudizio", () => {
    expect(giudicaCosto({ contatti: 4, costoCent: 99_900 }, 3000)).toBe("pochi");
    expect(giudicaCosto({ contatti: 5, costoCent: 5000 }, 3000)).toBe("alto");
    expect(giudicaCosto({ contatti: 5, costoCent: 4000 }, 3000)).toBe("in_linea");
    expect(giudicaCosto({ contatti: 9, costoCent: 4000 })).toBeNull();
    expect(spendeSenzaContatti({ spesaCent: 14_999, contatti: 0 }, 3000)).toBe(false);
    expect(spendeSenzaContatti({ spesaCent: 15_000, contatti: 0 }, 3000)).toBe(true);
    expect(spendeSenzaContatti({ spesaCent: 15_000, contatti: null }, 3000)).toBe(false);
  });

  it("le settimane coprono tutto il periodo una volta sola", () => {
    expect(settimane({ da: "2026-12-01", a: "2026-12-10" })).toEqual([{ da: "2026-12-04", a: "2026-12-10" }, { da: "2026-12-01", a: "2026-12-03" }]);
  });
});

describe("la creazione guidata", () => {
  it("il budget diviso fra i due pubblici è sempre quello scelto", () => {
    for (let b = 10; b <= 500; b++) {
      const [x, y] = dividiBudget(b);
      expect(x + y).toBe(b);
      expect(Math.min(x, y)).toBeGreaterThanOrEqual(4);
    }
    expect(spesaMassimaCent(1500)).toBe(45_000);
  });

  it("dice cosa manca, domanda per domanda", () => {
    expect(cosaManca("budget", { ...RISPOSTE_VUOTE, budget: 9 }, 1)).toMatch(/fra 10 e 500/);
    expect(cosaManca("destinazione", { ...RISPOSTE_VUOTE, arrivo: "http://demo.invalid", privacy: "" }, 1)).toMatch(/pagina dove arriva/);
    const ok = { ...RISPOSTE_VUOTE, arrivo: "https://www.demo.it/preventivo", privacy: "https://www.demo.it/privacy" };
    expect(cosaManca("destinazione", ok, 1)).toBeNull();
    expect(cosaManca("destinazione", ok, 2)).toBe("Scegli la pagina Facebook.");
    const testi = testiProposti({ lavoro: "Rifacimento bagno", offerta: "Sopralluogo gratuito.", zona: "Bergamo" });
    expect(cosaManca("annuncio", { ...RISPOSTE_VUOTE, testi }, 1)).toBeNull();
  });

  it("il link porta il nome della campagna senza toccare quello che c'era", () => {
    const u = new URL(linkConCampagna("https://www.demo.it/p?id=3&utm_source=mia", "Bagni - Lecco"));
    expect([u.searchParams.get("id"), u.searchParams.get("utm_source"), u.searchParams.get("utm_campaign")]).toEqual(["3", "mia", "Bagni - Lecco"]);
  });

  it("le risposte restano per azienda", () => {
    salvaRisposte("az-1", { ...RISPOSTE_VUOTE, lavoro: "Tetto" }, 3);
    expect(leggiRisposte("az-1")).toMatchObject({ passo: 3, risposte: { lavoro: "Tetto" } });
    expect(leggiRisposte("az-2")).toBeNull();
  });

  it("gli errori di Facebook diventano una frase; quelli sconosciuti restano com'erano", () => {
    expect(spiegaErroreFacebook("(#100) Invalid parameter: privacy policy url missing")).toMatch(/informativa privacy/);
    expect(spiegaErroreFacebook("Error validating access token: Session has expired")).toMatch(/ricollegato/);
    expect(spiegaErroreFacebook("Qualcosa di mai visto")).toBeNull();
  });
});

describe("Precisione del costo per contatto", () => {
  it("somma le frazioni di centesimo prima di arrotondare anche fra campagne", () => {
    const campagne = ["a", "b"].map(id => c(id, { piattaforma: "google", codice: id }));
    const spese = campagne.map(r => ({ campagna: r.id, nome: r.nome, piattaforma: r.piattaforma, giorno: g(-1), cent: 0, micros: 4900 }));
    const n = calcolaNumeri({ campagne, spese, contatti: [contatto("1", "a"), contatto("2", "b")], periodo });
    expect(n.totale).toMatchObject({ spesaCent: 1, costoCent: 0, contatti: 2 });
  });
  it("un costo manuale con due campagne omonime non viene conteggiato due volte", () => {
    const campagne = [c("a", { nome: "Bagni" }), c("b", { nome: "Bagni" })];
    const n = calcolaNumeri({ campagne, spese: [{ campagna: null, piattaforma: "meta", giorno: g(-1), nome: "Bagni", cent: 10000 }], contatti: [], periodo });
    expect(n.totale.spesaCent).toBeNull();
  });
  it("un contatto senza spesa leggibile su una campagna sospesa non riduce il costo aziendale", () => {
    const campagne = [c("a"), c("b", { inCorso: false })];
    const n = calcolaNumeri({ campagne, spese: spesa("a", [-1]), contatti: [contatto("1", "a"), contatto("2", "b")], periodo });
    expect(n.totale.costoCent).toBeNull();
  });
});

it("non divide la sola spesa Meta per contatti di entrambe le piattaforme", () => {
  const contatti = [contatto("1", "fb-a"), { ...contatto("2", ""), source: "Google Ads", gclid: "clic" }];
  const n = calcolaNumeri({ campagne: [c("a")], spese: spesa("a", [-1]), contatti, periodo });
  expect(n.totale).toMatchObject({ contatti: 2, spesaCent: null, costoCent: null });
  expect(n.perCampagna.get("a")?.costoCent).toBe(1000);
});
