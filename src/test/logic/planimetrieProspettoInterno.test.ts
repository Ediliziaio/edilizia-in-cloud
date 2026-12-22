import { describe, expect, it } from "vitest";
import { bagnoAElle, bagnoConRisvolto, bagnoObliquo, bagnoRettangolare } from "@/lib/planimetrie/esempiBagno";
import {
  alzatoElemento, QUOTE_STANDARD, elementoDaPunto, paretiDelLocale, prospettiDelLocale, puntiFuoriParete, rispettoAllaParete, spostaSullaParete,
} from "@/lib/planimetrie/prospettoInterno";
import { schedeMestiere, tavoleMestiere, vociDellaTavola } from "@/lib/planimetrie/schedeMestiere";
import { disegnoPiantaLocale, disegnoProspetto, disegnoInternoInSvg, riquadriTesti } from "@/lib/planimetrie/disegnoProspettoInterno";

const parete = (e: ReturnType<typeof bagnoRettangolare>, lettera: string) =>
  prospettiDelLocale(e.locale, e.stato).find(p => p.parete.lettera === lettera)!;

describe("pareti del locale", () => {
  it("parte dalla parete con la porta e gira in senso orario: A sud, B ovest, C nord, D est", () => {
    const { locale, stato } = bagnoRettangolare();
    const pareti = paretiDelLocale(locale, stato);
    expect(pareti.map(p => p.lettera)).toEqual(["A", "B", "C", "D"]);
    expect(pareti.map(p => p.muriId[0])).toEqual(["sud", "ovest", "nord", "est"]);
    expect(pareti.map(p => p.lunghezza)).toEqual([167, 232, 167, 232]);
    expect(pareti.every(p => p.altezza === 281 && !p.obliqua)).toBe(true);
    // Guardando da dentro, lo spigolo destro di una parete è il sinistro della successiva.
    pareti.forEach((p, i) => {
      const dopo = pareti[(i + 1) % pareti.length];
      expect(Math.hypot(p.b.x - dopo.a.x, p.b.y - dopo.a.y)).toBeLessThan(0.01);
    });
  });

  it("i nomi non cambiano se il contorno è dato al contrario o parte da un altro vertice", () => {
    const { locale, stato } = bagnoRettangolare();
    const base = paretiDelLocale(locale, stato).map(p => `${p.lettera}:${p.muriId[0]}`);
    const girato = { ...locale, contorno: [...locale.contorno].reverse() };
    const ruotato = { ...locale, contorno: [...locale.contorno.slice(2), ...locale.contorno.slice(0, 2)] };
    expect(paretiDelLocale(girato, stato).map(p => `${p.lettera}:${p.muriId[0]}`)).toEqual(base);
    expect(paretiDelLocale(ruotato, stato).map(p => `${p.lettera}:${p.muriId[0]}`)).toEqual(base);
  });

  it("una stanza a L ha sei pareti, una per lato del contorno", () => {
    const { locale, stato } = bagnoAElle();
    const pareti = paretiDelLocale(locale, stato);
    expect(pareti.map(p => p.lettera)).toEqual(["A", "B", "C", "D", "E", "F"]);
    expect(pareti.map(p => p.lunghezza)).toEqual([300, 260, 180, 110, 120, 150]);
    expect(pareti[0].muriId).toEqual(["m1"]);
  });

  it("riconosce le pareti oblique e ne misura la lunghezza vera", () => {
    const { locale, stato } = bagnoObliquo();
    const pareti = paretiDelLocale(locale, stato);
    expect(pareti.map(p => p.obliqua)).toEqual([false, true, true, false]);
    expect(pareti[2].lunghezza).toBeCloseTo(189.7, 1);
    const p = prospettiDelLocale(locale, stato)[2];
    expect(p.elementi[0]).toMatchObject({ id: "lavabo-o", diProfilo: false });
    expect(p.elementi[0].u2 - p.elementi[0].u1).toBeCloseTo(60, 1);
    expect(p.altezzaStimata).toBe(true);
  });
});

describe("prospetto della parete", () => {
  it("porta netta 67,5 e finestra a ribalta con davanzale 147 larga 72,5", () => {
    const e = bagnoRettangolare();
    expect(parete(e, "A").aperture[0]).toMatchObject({ tipo: "porta", u1: 9.5, u2: 77, z1: 0, z2: 210 });
    const f = parete(e, "C").aperture[0];
    expect(f).toMatchObject({ tipo: "finestra", sistema: "anta_ribalta", u1: 47, u2: 119.5, z1: 147 });
    expect(f.u2 - f.u1).toBe(72.5);
  });

  it("proietta sanitari e mobili con ingombro e quote da pavimento", () => {
    const e = bagnoRettangolare();
    const d = parete(e, "D");
    expect(d.elementi.map(x => [x.id, x.u1, x.u2, x.z1, x.z2])).toEqual([
      ["lavabo", 42, 122, 35, 85], ["specchio", 47, 117, 110, 190], ["termoarredo", 152, 202, 70, 190],
    ]);
    const b = parete(e, "B");
    expect(b.elementi.map(x => x.id)).toEqual(["bidet", "wc", "doccia"]);
    // I sospesi senza quota prendono l'altezza standard, e si dice che è stimata.
    expect(b.elementi[0]).toMatchObject({ z1: 10, z2: 42, quotaStimata: true });
    expect(b.elementi[2]).toMatchObject({ u1: 142, u2: 232, z1: 0, z2: 200, quotaStimata: false });
    expect(b.muretti[0]).toMatchObject({ id: "muretto-doccia", u1: 132, u2: 142, altezza: 120, stato: "nuovo" });
    // La doccia si vede anche dalla parete d'angolo.
    expect(parete(e, "C").elementi[0]).toMatchObject({ id: "doccia", u1: 0, u2: 80 });
  });

  it("i punti messi in pianta sono misure, gli attacchi dedotti dai sanitari sono stimati", () => {
    const e = bagnoRettangolare();
    const d = parete(e, "D");
    const fredda = d.punti.find(p => p.id === "fredda-lavabo")!;
    expect(fredda).toMatchObject({ tipo: "acqua_fredda", u: 89.5, z: 55, uStimata: false, zStimata: false });
    expect(d.punti.find(p => p.id === "presa-lavabo")).toMatchObject({ u: 27, z: 110, zStimata: false });
    expect(d.punti.find(p => p.id === "luce-specchio")).toMatchObject({ u: 82, z: 205 });
    // Il punto messo a mano sostituisce quello dedotto della stessa famiglia: niente doppioni.
    expect(d.punti.filter(p => p.tipo === "acqua_fredda")).toHaveLength(1);
    const calda = d.punti.find(p => p.id === "lavabo:acqua_calda")!;
    expect(calda).toMatchObject({ dedottoDa: "lavabo", u: 74.5, z: 55, uStimata: true, zStimata: true });
    // L'interruttore non ha la quota: quella di `impianti.ts`, segnata come stimata.
    expect(parete(e, "A").punti[0]).toMatchObject({ id: "interruttore", z: QUOTE_STANDARD.interruttore, zStimata: true });
    expect(puntiFuoriParete(e.locale, e.stato).map(p => p.id)).toEqual(["luce-soffitto"]);
  });

  it("con `soloPuntiEspliciti` restano i soli simboli della pianta", () => {
    const e = bagnoRettangolare();
    const tutti = prospettiDelLocale(e.locale, e.stato, { soloPuntiEspliciti: true }).flatMap(p => p.punti);
    expect(tutti.map(p => p.id).sort()).toEqual(["fredda-lavabo", "interruttore", "luce-specchio", "presa-lavabo"]);
  });

  it("rivestimento: fascia a 220, metri quadri netti tolte aperture e zone a parte", () => {
    const e = bagnoRettangolare();
    const a = parete(e, "A").rivestimento[0];
    expect(a).toMatchObject({ id: "fascia", z2: 220, mqLordi: 3.67 });
    // 167 x 220 meno la porta 67,5 x 210.
    expect(a.mqNetti).toBeCloseTo((167 * 220 - 67.5 * 210) / 1e4, 2);
    const c = parete(e, "C").rivestimento[0];
    expect(c.mqNetti).toBeCloseTo((167 * 220 - 72.5 * (220 - 147)) / 1e4, 2);
    const [fascia, doccia] = parete(e, "B").rivestimento;
    expect(doccia).toMatchObject({ id: "riv-doccia", u1: 142, u2: 232, z2: 240, formatoCm: [60, 120], fugaMm: 2, mqNetti: 2.16 });
    expect(fascia.mqNetti).toBeCloseTo((232 * 220 - 90 * 220) / 1e4, 2);
    expect(parete(e, "D").rivestimento[0].mqNetti).toBe(5.1);
    const piu = prospettiDelLocale(e.locale, e.stato, { altezzaRivestimentoCm: 120 });
    expect(piu[3].altezzaRivestimento).toBe(120);
  });
});

describe("casi di confine", () => {
  it("senza porta la parete A è quella più in alto in pianta, e il resto non cambia", () => {
    const e = bagnoRettangolare();
    const stato = { ...e.stato, aperture: e.stato.aperture.filter(a => a.tipo !== "porta") };
    const pareti = paretiDelLocale(e.locale, stato);
    expect(pareti.map(p => p.muriId[0])).toEqual(["nord", "est", "sud", "ovest"]);
    expect(prospettiDelLocale(e.locale, stato).flatMap(p => p.punti).length).toBeGreaterThan(10);
  });

  it("uno scarico messo sotto il termoarredo non diventa «scarico termoarredo»", () => {
    const e = bagnoRettangolare();
    const pareti = paretiDelLocale(e.locale, e.stato);
    e.stato.elementi!.push(elementoDaPunto({ parete: "D", tipo: "scarico", distanzaCm: 180, quotaCm: 40 }, pareti, e.locale.id, "scarico-x")!);
    e.stato.elementi!.push(elementoDaPunto({ parete: "D", tipo: "scarico", distanzaCm: 80, quotaCm: 48 }, pareti, e.locale.id, "scarico-lavabo")!);
    const punti = prospettiDelLocale(e.locale, e.stato)[3].punti;
    expect(punti.find(p => p.id === "scarico-x")!.servizio).toBeUndefined();
    expect(punti.find(p => p.id === "scarico-lavabo")!.servizio).toBe("lavabo");
    // Lo scarico messo a mano sotto il lavabo toglie quello dedotto.
    expect(punti.some(p => p.id === "lavabo:scarico")).toBe(false);
  });

  it("gli elementi di un'altra stanza non entrano nei prospetti", () => {
    const e = bagnoRettangolare();
    e.stato.elementi!.push({ id: "wc-altrove", tipo: "wc", posizione: { x: 400, y: 100 }, rotazione: 0, larghezza: 38, profondita: 55, stato: "esistente" } as never);
    expect(prospettiDelLocale(e.locale, e.stato).flatMap(p => [...p.elementi, ...p.punti]).some(x => x.id.startsWith("wc-altrove"))).toBe(false);
  });
});

describe("correzioni dal prospetto verso la pianta", () => {
  it("spostare un punto cambia solo distanza dallo spigolo e quota, e rileggendo si ritrova", () => {
    const e = bagnoRettangolare();
    const p = parete(e, "D");
    const el = e.stato.elementi!.find(x => x.id === "presa-lavabo")!;
    const prima = rispettoAllaParete(p.parete, el.posizione);
    const esito = spostaSullaParete(el, p.parete, { u: 40, z: 95 });
    expect(esito.quotaDaPavimento).toBe(95);
    const dopo = rispettoAllaParete(p.parete, esito.posizione!);
    expect(dopo.u).toBeCloseTo(40, 6);
    expect(dopo.d).toBeCloseTo(prima.d, 6);
    Object.assign(el, esito);
    expect(parete(e, "D").punti.find(x => x.id === "presa-lavabo")).toMatchObject({ u: 40, z: 95, zStimata: false });
    // Fuori dalla parete non si va.
    expect(rispettoAllaParete(p.parete, spostaSullaParete(el, p.parete, { u: 999 }).posizione!).u).toBeCloseTo(232, 6);
    expect(spostaSullaParete(el, p.parete, { z: 999 }).quotaDaPavimento).toBe(281);
  });

  it("un punto dato a parole (parete, distanza, quota) diventa un elemento della pianta, anche su una parete obliqua", () => {
    const e = bagnoObliquo();
    const pareti = paretiDelLocale(e.locale, e.stato);
    const nuovo = elementoDaPunto({ parete: "c", tipo: "acqua_fredda", distanzaCm: 30, da: "dx", quotaCm: 62 }, pareti, e.locale.id, "nuovo-1")!;
    expect(nuovo).toMatchObject({ id: "nuovo-1", localeId: e.locale.id, quotaDaPavimento: 62, origine: "da_documento" });
    e.stato.elementi!.push(nuovo);
    const punto = prospettiDelLocale(e.locale, e.stato)[2].punti.find(p => p.id === "nuovo-1")!;
    expect(punto.tipo).toBe("acqua_fredda");
    expect(punto.u).toBeCloseTo(pareti[2].lunghezza - 30, 1);
    expect(punto).toMatchObject({ z: 62, zStimata: false });
    expect(elementoDaPunto({ parete: "Z", tipo: "presa", distanzaCm: 10 }, pareti, e.locale.id, "x")).toBeNull();
  });
});

describe("schede per mestiere", () => {
  it("elenca gli attacchi uno per uno con distanza dallo spigolo più vicino e quota", () => {
    const { locale, stato } = bagnoRettangolare();
    const s = schedeMestiere(locale, stato);
    const testi = (m: string, par?: string) => s.voci.filter(v => v.mestiere === m && v.parete === par).map(v => v.testo);
    expect(testi("idraulico", "D")).toEqual([
      "Acqua calda lavabo: ~74,5 da spigolo sx, H ~55",
      "Scarico lavabo: ~82 da spigolo sx, H ~50",
      "Acqua fredda lavabo: 89,5 da spigolo sx, H 55",
      "Attacco termoarredo: ~77,5 da spigolo dx, H ~12",
      "Attacco termoarredo: ~32,5 da spigolo dx, H ~12",
    ]);
    expect(testi("elettricista", "D")).toEqual(["Presa: 27 da spigolo sx, H 110", "Punto luce: 82 da spigolo sx, H 205"]);
    expect(s.riepiloghi.idraulico[2]).toMatch(/^4 attacchi acqua fredda: .*lavabo \(D\) a 89,5 da spigolo sx, H 55$/);
    expect(s.riepiloghi.elettricista).toContain("1 presa: parete (D) a 27 da spigolo sx, H 110");
    // Stimata = tilde nel testo e segnalata nella voce.
    expect(s.voci.filter(v => v.testo.includes("~")).every(v => v.stimata)).toBe(true);
    // La numerazione riparte per mestiere e parete: è quella dei bollini sul disegno.
    expect(s.voci.filter(v => v.mestiere === "idraulico" && v.parete === "B").map(v => v.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("piastrellista: pavimento e rivestimento per parete con formato, verso, fuga e metri quadri netti", () => {
    const { locale, stato } = bagnoRettangolare();
    const s = schedeMestiere(locale, stato);
    expect(s.pavimentoMq).toBeCloseTo(1.67 * 2.32, 2);
    expect(s.rivestimentoNettoMq).toBeCloseTo(2.26 + 3.12 + 2.16 + 3.14 + 5.1, 1);
    const voci = s.voci.filter(v => v.mestiere === "piastrellista").map(v => v.testo);
    expect(voci).toContain("Rivestimento doccia: da 142 a 232 da spigolo sx, da H 0 a H 240: 2,16 m² netti. Gres cannettato, formato 60x120 cm, posa orizzontale, fuga 2 mm");
    expect(voci).toContain("Rivestimento fino a H 220: 2,26 m² netti (3,67 lordi, tolte aperture e zone a parte). Gres effetto pietra");
    expect(voci).toContain("Pavimento: 3,87 m². Gres effetto pietra, formato 60x120 cm, posa verticale, fuga 2 mm");
  });

  it("muratore: il muretto da costruire con le sue misure", () => {
    const { locale, stato } = bagnoRettangolare();
    const s = schedeMestiere(locale, stato);
    expect(s.murature).toEqual([{ id: "muretto-doccia", stato: "nuovo", lunghezza: 80, altezza: 120, spessore: 10 }]);
    expect(s.voci.filter(v => v.mestiere === "muratore").map(v => v.testo)).toContain("Muretto da costruire: lunghezza 80, H 120, spessore 10");
  });

  it("una tavola per mestiere e zona, solo dove quel mestiere ha qualcosa da fare", () => {
    const { locale, stato } = bagnoRettangolare();
    const s = schedeMestiere(locale, stato);
    const tavole = tavoleMestiere(s);
    expect(tavole.map(t => t.titolo)).toEqual([
      "Zona doccia e sanitari - Idraulico", "Zona lavabo - Idraulico", "Pianta - Elettricista", "Parete A - Elettricista",
      "Zona lavabo - Elettricista", "Pianta - Muratore", "Zona doccia e sanitari - Muratore", "Pianta - Piastrellista",
      "Zona doccia e sanitari - Piastrellista", "Zona doccia - Piastrellista", "Zona lavabo - Piastrellista",
      "Zona doccia e sanitari - Montatori", "Zona lavabo - Montatori",
      // Niente «Zona doccia - Montatori»: la doccia ad angolo si monta dalla parete a cui è appoggiata.
    ]);
    for (const t of tavole) expect(vociDellaTavola(s, t.mestieri, t.parete).length).toBeGreaterThan(0);
    const insieme = tavoleMestiere(s, [["idraulico", "elettricista"]]);
    expect(insieme.some(t => t.mestieri.length === 2 && t.parete === "D")).toBe(true);
    expect(insieme.length).toBeLessThan(tavole.length);
    // A L: due pareti della stessa doccia non prendono lo stesso nome.
    const elle = bagnoAElle();
    expect(schedeMestiere(elle.locale, elle.stato).zone.map(z => z.nome)).toEqual(["Zona doccia (parete B)", "Zona doccia (parete C)", "Zona sanitari", "Zona lavabo"]);
  });
});

describe("disegni quotati", () => {
  const sovrapposti = (r: ReturnType<typeof riquadriTesti>) => {
    const coppie: string[] = [];
    for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) {
      const a = r[i], b = r[j], t = 0.3;
      if (a.u1 < b.u2 - t && b.u1 < a.u2 - t && a.z1 < b.z2 - t && b.z1 < a.z2 - t) coppie.push(`${a.testo} / ${b.testo}`);
    }
    return coppie;
  };

  it.each([["rettangolare", bagnoRettangolare], ["a L", bagnoAElle], ["obliquo", bagnoObliquo]] as const)("bagno %s: nessuna quota del prospetto ne copre un'altra", (_n, esempio) => {
    const { locale, stato } = esempio();
    for (const p of prospettiDelLocale(locale, stato)) {
      const d = disegnoProspetto(p);
      const quote = riquadriTesti(d).filter(r => /^~?\d+(,\d)?$/.test(r.testo));
      expect(sovrapposti(quote), `parete ${p.parete.lettera}`).toEqual([]);
      for (const s of d.segni) if (s.t === "testo") {
        expect(s.u).toBeGreaterThanOrEqual(d.minU); expect(s.u).toBeLessThanOrEqual(d.maxU);
        expect(s.z).toBeGreaterThanOrEqual(d.minZ); expect(s.z).toBeLessThanOrEqual(d.maxZ);
      }
    }
  });

  it("la catena in basso somma alla lunghezza della parete e riporta altezza e rivestimento", () => {
    const e = bagnoRettangolare();
    const testi = (l: string) => disegnoProspetto(parete(e, l)).segni.flatMap(s => s.t === "testo" ? [s.testo] : []);
    const c = testi("C");
    expect(c).toEqual(expect.arrayContaining(["47", "72,5", "47,5", "167", "281", "220", "147"]));
    const a = testi("A");
    expect(a).toEqual(expect.arrayContaining(["9,5", "67,5", "90", "210"]));
    // Le misure stimate portano la tilde anche sul disegno.
    expect(testi("B").some(t => t.startsWith("~"))).toBe(true);
  });

  it("la scheda di un mestiere colora solo i suoi punti e li numera come nell'elenco", () => {
    const e = bagnoRettangolare();
    const s = schedeMestiere(e.locale, e.stato);
    const p = s.pareti.find(x => x.parete.lettera === "D")!;
    const voci = vociDellaTavola(s, ["idraulico"], "D");
    const d = disegnoProspetto(p, { mestieri: ["idraulico"], voci });
    // Pieno il punto misurato, vuoto e tratteggiato quello stimato: tutti nel colore dell'idraulico.
    const blu = d.segni.filter(x => (x.t === "cerchio" || x.t === "rett") && x.bordo?.colore === "#0284c7" && x.rif && voci.some(v => v.rif.id === x.rif));
    expect(new Set(blu.map(x => x.rif)).size).toBe(voci.length);
    expect(blu.filter(x => (x.t === "cerchio" || x.t === "rett") && x.riempi === "#0284c7").map(x => x.rif)).toEqual(["fredda-lavabo"]);
    expect(d.segni.some(x => (x.t === "cerchio" || x.t === "rett") && (x.riempi === "#15803d" || x.bordo?.colore === "#15803d"))).toBe(false);
    expect(d.segni.filter(x => x.rif === "fredda-lavabo").length).toBeGreaterThan(0);
  });

  it("muratore e piastrellista hanno il richiamo scritto sul disegno, con la linea fino all'oggetto", () => {
    const e = bagnoRettangolare();
    const s = schedeMestiere(e.locale, e.stato);
    const b = s.pareti.find(x => x.parete.lettera === "B")!;
    const testi = (m: "muratore" | "piastrellista") => disegnoProspetto(b, { mestieri: [m], voci: vociDellaTavola(s, [m], "B") }).segni.flatMap(x => x.t === "testo" ? [x] : []);
    const muratore = testi("muratore").find(x => x.testo === "1 · MURETTO DA COSTRUIRE H 120 SP 10")!;
    expect(muratore).toMatchObject({ colore: "#dc2626", grassetto: true });
    expect(muratore.z).toBeGreaterThan(281);
    const pias = testi("piastrellista").map(x => x.testo);
    expect(pias).toContain("1 · RIVESTIMENTO H 220");
    expect(pias).toContain("2 · RIVESTIMENTO DOCCIA H 240 · 60x120 ORIZZONTALE");
    // Nel prospetto generale non c'è nessun richiamo.
    expect(disegnoProspetto(b).segni.some(x => x.t === "testo" && x.testo.includes("MURETTO"))).toBe(false);
  });

  it("pianta del piastrellista: trama del pavimento nel verso di posa e rivestimento lungo le pareti", () => {
    const e = bagnoRettangolare();
    const s = schedeMestiere(e.locale, e.stato);
    const d = disegnoPiantaLocale(e.locale, e.stato, s.pareti, { mestieri: ["piastrellista"], voci: vociDellaTavola(s, ["piastrellista"]) });
    const trama = d.segni.filter(x => x.t === "linea" && x.tratto.colore === "#c026d3" && x.tratto.spessore === 0.1);
    // 60x120 in verticale su 167x232: fughe a x = 60 e 120, a y = 120.
    expect(trama.map(x => x.t === "linea" ? (x.a[0] === x.b[0] ? `x${x.a[0]}` : `y${x.a[1]}`) : "").sort()).toEqual(["x120", "x60", "y120"]);
    expect(d.segni.some(x => x.t === "linea" && x.rif === "riv-doccia" && x.tratto.spessore === 0.9)).toBe(true);
    const testi = d.segni.flatMap(x => x.t === "testo" ? [x.testo] : []);
    expect(testi).toContain("1 · PAVIMENTO · 60x120 VERTICALE");
    expect(testi).toContain("RIVESTIMENTO DOCCIA H 240 · 60x120 ORIZZONTALE");
  });

  it("le lettere delle pareti non finiscono sopra un sanitario", () => {
    for (const esempio of [bagnoRettangolare, bagnoAElle, bagnoObliquo]) {
      const e = esempio();
      const d = disegnoPiantaLocale(e.locale, e.stato, prospettiDelLocale(e.locale, e.stato));
      const bollini = d.segni.filter(x => x.t === "cerchio" && x.riempi === "#0f172a");
      const ingombri = e.stato.elementi!.filter(x => ["wc", "bidet", "lavabo"].includes(x.tipo));
      for (const b of bollini) if (b.t === "cerchio") for (const el of ingombri) {
        expect(Math.hypot(b.u - el.posizione.x, b.z - el.posizione.y), `${el.id}`).toBeGreaterThan(Math.min(el.larghezza, el.profondita) / 2);
      }
    }
  });

  it("la pianta porta le lettere delle pareti e produce un SVG in scala", () => {
    const e = bagnoObliquo();
    const pr = prospettiDelLocale(e.locale, e.stato);
    const d = disegnoPiantaLocale(e.locale, e.stato, pr);
    const testi = d.segni.flatMap(s => s.t === "testo" ? [s.testo] : []);
    expect(testi).toEqual(expect.arrayContaining(["A", "B", "C", "D", "228", "189,7"]));
    const svg = disegnoInternoInSvg(d, 20);
    expect(svg.svg.startsWith("<svg")).toBe(true);
    expect(svg.larghezzaMm).toBeCloseTo((d.maxU - d.minU) / 2, 3);
  });
});

describe("doccia in un angolo con un risvolto corto", () => {
  it("gli attacchi vanno sulla parete lunga su cui poggia, non sul risvolto da 22 cm", () => {
    const { locale, stato } = bagnoConRisvolto();
    const prospetti = prospettiDelLocale(locale, stato);
    const conAttacchi = prospetti.filter(p => p.punti.some(x => x.dedottoDa === "doccia-r"));
    expect(conAttacchi).toHaveLength(1);
    expect(conAttacchi[0].parete.lunghezza).toBeGreaterThan(100);
    expect(prospetti.find(p => Math.abs(p.parete.lunghezza - 22) < 0.5)!.punti).toHaveLength(0);
  });
  it("bagno senza altezza del rivestimento: la scheda del piastrellista lo dice", () => {
    const { locale, stato } = bagnoConRisvolto();
    const senza = { ...locale, finiture: { ...locale.finiture, rivestimento: undefined as never } };
    expect(schedeMestiere(senza, stato).riepiloghi.piastrellista.join(" ")).toMatch(/non indicata/);
  });
  it("il risvolto da 22 cm non diventa una zona né una tavola", () => {
    const { locale, stato } = bagnoConRisvolto();
    const s = schedeMestiere(locale, stato);
    const risvolto = s.pareti.find(p => Math.abs(p.parete.lunghezza - 22) < 0.5)!.parete.lettera;
    expect(s.zone.some(z => z.lettera === risvolto)).toBe(false);
    expect(tavoleMestiere(s).some(t => t.parete === risvolto)).toBe(false);
  });
});

it("una base confermata non rende certa una quota superiore standard", () => {
  for (const tipo of ["wc", "lavabo", "vasca", "doccia", "termosifone", "scaldasalviette"] as const) {
    const e = { tipo, larghezza: 60 };
    expect(alzatoElemento(e).stimata, tipo).toBe(true);
    expect(alzatoElemento({ ...e, quotaDaPavimento: 10 }).stimata, tipo).toBe(true);
    expect(alzatoElemento({ ...e, quotaDaPavimento: 10, altezza: 80 }).stimata, tipo).toBe(false);
  }
});
