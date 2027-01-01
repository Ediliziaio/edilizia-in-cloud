import { describe, expect, it } from "vitest";
import { creaDisegnoTetto, disponiModuliAutomaticamente, leggiDisegnoCommerciale, svgDisegnoCommerciale, type DisegnoCommercialeFv } from "../../../supabase/functions/_shared/fvDisegnoCommerciale";
import { ombreDelDisegno } from "../../../supabase/functions/_shared/fvOmbreTetto";
import { orientaFalda } from "../../../supabase/functions/_shared/fvSoleTetto";
import { resaMappaFv } from "../../../supabase/functions/_shared/fvMappa";
import { cambiaModalitaProgettazione } from "../../../supabase/functions/_shared/fvModalitaProgettazione";
import { cellaNasa, leggiClimaNasa, stimaDaClima, urlNasa } from "../../../supabase/functions/_shared/fvSoleNasa";
import { applicaOmbre, faldeDaStimare, ombraScrittaAMano, oreProvvisorie, resaRelativaDisegno, ritoccaDisegno } from "@/lib/fotovoltaico/soleDisegno";
import { conNomiRighe, datiDalDisegno, riconosciRigheDisegno } from "@/lib/fotovoltaico/disegnoPreventivo";
import { materialiFissaggio, righeFissaggio } from "@/lib/fotovoltaico/fissaggiTetto";
import { spostaPinTettoFv } from "@/lib/fotovoltaico/spostaPinTetto";
import { specModuloTipico } from "@/lib/fotovoltaico/catalogoProdotti";
import { inverterTipico, progettaStringhe } from "@/lib/fotovoltaico/stringhe";
import { azimutVistaTettoFv } from "../../../supabase/functions/_shared/fvAspettoTetto";
import { aggiornaPianoDaMappaFv, edificioDaMappaFv } from "@/components/fotovoltaico/tetto/mappaGeometria";
import { schemaDalDisegno } from "@/components/fotovoltaico/tetto/schema3d";
import { intornoAllaCasa } from "@/components/fotovoltaico/tetto/intornoAllaCasa";
import { dalDisegnoAlMondo, sagomeOstacoliEdificio, spostamentoSulloSchermo } from "@/components/fotovoltaico/tetto/tettoReale";
import { CAPANNONE_BASE, POSA_BASE, configuraCapannone, fonteCapannone } from "@/components/fotovoltaico/tetto/capannone";

const casa = (n = 6) => disponiModuliAutomaticamente(orientaFalda(creaDisegnoTetto("due_falde", 12, 10), "falda-2", 180), n);
const palazzo = { id: "v1", tipo: "edificio" as const, azimut: 180, distanza: 6, altezza: 20, larghezza: 25 };
const modulo = { corto: 1.134, lungo: 1.762, stimato: false };
const pesi = Array(12).fill(1 / 12) as number[];

describe("riaprire il preventivo non raddoppia le righe del disegno", () => {
  it("dal solo nome si ritrova la riga di prima", () => {
    const righe = righeFissaggio(materialiFissaggio(casa())).map((r, i) => ({ ...r, uid: `a-caso-${i}` }));
    const lette = riconosciRigheDisegno([...righe, { ...righe[0], uid: "doppia" }, { ...righe[0], uid: "listino", listino_id: "l1" }]);
    expect(lette.slice(0, righe.length).every((r) => r.uid.startsWith("fv-fissaggi-"))).toBe(true);
    expect(lette.slice(-2).map((r) => r.uid)).toEqual(["doppia", "listino"]);
  });
  it("riapplicare il capannone sostituisce struttura e inverter", () => {
    const p = { ...casa(), industriale: { ...POSA_BASE, posa: "aderente" as const, costi: { strutturaModulo: 35, inverterAggiuntivi: 1, prezzoInverter: 5000 } } };
    const prima = datiDalDisegno(p, 450, []).prodotti_extra!;
    const riletti = riconosciRigheDisegno(prima.map((r, i) => ({ ...r, uid: `db-${i}` })));
    expect(datiDalDisegno(p, 450, riletti).prodotti_extra).toHaveLength(2);
  });
});

describe("ombre", () => {
  it("rifatto il tetto dalla mappa restano palazzi e dati delle schede", () => {
    const prima: DisegnoCommercialeFv = { ...casa(), vicini: [palazzo], ombre: "calcolata", elettrico: { inverterId: "i", pannelloId: "p", vMaxDc: 1000 } };
    const p = [{ x: -6, y: -4 }, { x: 6, y: -4 }, { x: 6, y: 4 }, { x: -6, y: 4 }], origine = { lat: 45, lng: 9 };
    const dopo = aggiornaPianoDaMappaFv({ versione: 1, origine, ricerca: { indirizzo: "x", posizione: origine }, distanzaOstacoli: .3, falde: [{ id: "a", nome: "A", punti: p, azimut: 180, inclinazione: 20, inclinazioneStimata: false }] } as never, prima);
    expect(dopo.vicini).toEqual([palazzo]);
    expect(dopo.elettrico).toEqual(prima.elettrico);
    expect(dopo.ombre).toBe("calcolata");
  });
  it("spariti gli ostacoli sparisce la perdita, anche se il disegno nuovo non ricorda da dove veniva", () => {
    const prima: DisegnoCommercialeFv = { ...casa(), vicini: [palazzo], ombre: "calcolata" };
    expect(applicaOmbre(casa(), .3, 42, prima)).toMatchObject({ perdita: 0 });
    expect(applicaOmbre(casa(), .3, 42, casa()).perdita).toBe(.3);
  });
  it("un valore scritto a mano resta quando si aggiunge un camino; si passa al calcolo solo chiedendolo", () => {
    const con = { ...casa(), vicini: [palazzo] };
    expect(ombraScrittaAMano(con, .08)).toBe(true);
    const r = applicaOmbre(con, .08, 42, casa());
    expect(r).toMatchObject({ perdita: .08, piano: { ombre: "manuale" } });
    expect(applicaOmbre({ ...r.piano, ombre: "calcolata" }, .08, 42, casa()).perdita).toBeGreaterThan(.1);
  });
  it("su tre o quattro falde disegnate a mano non inventa un numero, qualunque sia la prima", () => {
    const base = creaDisegnoTetto("due_falde", 12, 10);
    const quattro = { ...disponiModuliAutomaticamente({ ...base, falde: [...base.falde, ...base.falde.map((f) => ({ ...f, id: f.id + "b", punti: f.punti.map((p) => ({ x: p.x + 14, y: p.y })) }))].map((f, i) => ({ ...f, azimut: i * 90 })) }, 4), vicini: [palazzo] };
    expect(ombreDelDisegno(quattro, 42)).toBeNull();
    expect(applicaOmbre({ ...quattro, ombre: "calcolata" }, .3, 42).perdita).toBe(0);
  });
});

describe("secondo giro del revisore", () => {
  it("una riga rinominata si ritrova riaprendo il preventivo e non si aggiunge due volte", () => {
    const righe = righeFissaggio(materialiFissaggio(casa())).map((r) => r.uid === "fv-fissaggi-binari" ? { ...r, descrizione: "Binari rinforzati K2" } : r);
    const salvato = leggiDisegnoCommerciale(JSON.parse(JSON.stringify(conNomiRighe(casa(), righe))))!;
    expect(salvato.nomiRighe).toEqual({ "fv-fissaggi-binari": "Binari rinforzati K2" });
    const riletti = riconosciRigheDisegno(righe.map((r, i) => ({ ...r, uid: `db-${i}` })), salvato.nomiRighe);
    expect(riletti.map((r) => r.uid)).toEqual(righe.map((r) => r.uid));
    // Rimesso il nome di prima, o tolta la riga, non resta traccia.
    expect(conNomiRighe(salvato, righeFissaggio(materialiFissaggio(casa()))).nomiRighe).toBeUndefined();
    expect(leggiDisegnoCommerciale({ ...casa(), nomiRighe: { altro: "x", "fv-fissaggi-giunti": 3 } })?.nomiRighe).toBeUndefined();
  });
  it("col disegno escluso dal PDF il valore a mano arriva al disegno, che resta escluso", () => {
    const escluso = cambiaModalitaProgettazione({ ...casa(), vicini: [palazzo], ombre: "calcolata" }, true);
    const dopo = ritoccaDisegno(escluso, (p) => ({ ...p, ombre: "manuale" }));
    expect(dopo).toMatchObject({ modalita: "senza_mappa", piano_precedente: { ombre: "manuale" } });
    expect(ritoccaDisegno(null, (p) => p)).toBeNull();
    expect(applicaOmbre(cambiaModalitaProgettazione(dopo, false) as DisegnoCommercialeFv, .05, 42, null).perdita).toBe(.05);
  });
  it("una stima generica su un tetto a nord si riporta alla direzione vera", () => {
    const nord = orientaFalda(casa(), "falda-2", 0);
    const p = { ...nord, pannelli: nord.pannelli.map((m) => ({ ...m, faldaId: "falda-2" })) };
    expect(oreProvvisorie(p, { layout_overlay: p, ore_sole_annue: 1700, fonte_dati_tetto: "pvgis" }, 42)!).toBeLessThan(1400);
  });
  it("spostato il segnaposto senza mappa, l'ombra calcolata sparisce e quella a mano resta", () => {
    const pin = { posizione: { lat: 45, lng: 9 } } as never, base = { fonte_dati_tetto: "pvgis", ore_sole_annue: 1300, perdita_ombreggiamento_pct: .2 };
    expect(spostaPinTettoFv({ ...base, layout_overlay: { ...casa(), ombre: "calcolata" } } as never, pin).perdita_ombreggiamento_pct).toBe(0);
    expect(spostaPinTettoFv({ ...base, layout_overlay: { ...casa(), ombre: "manuale" } } as never, pin).perdita_ombreggiamento_pct).toBe(.2);
  });
  it("un palazzo toglie anche luce del cielo: conta pure a nord, dove il sole diretto non arriva", () => {
    expect(ombreDelDisegno({ ...casa(), vicini: [{ ...palazzo, azimut: 0 }] }, 42)!.perdita).toBeGreaterThan(0);
  });
});

describe("resa", () => {
  it("passare da piano a inclinato non gira tutte le falde a sud", () => {
    const inclinato = casa(), tettoPiano = { ...inclinato, schema3d: { altezza: 8, pendenza: 0 } };
    expect(faldeDaStimare(tettoPiano)).toHaveLength(2);
    const senza = { ...creaDisegnoTetto("due_falde", 12, 10), schema3d: { altezza: 8, pendenza: 0 } };
    expect(faldeDaStimare(senza).map((f) => f.inclinazione)).toEqual([0, 0]);
    expect(faldeDaStimare({ ...senza, schema3d: { altezza: 8, pendenza: 30 } })).toEqual([]);
  });
  it("il capannone usa l'inclinazione dei supporti, non un tetto a sud di 30°", () => {
    const crea = (posa: "sud" | "est_ovest" | "aderente", copertura: "piano" | "due_falde" = "piano") =>
      configuraCapannone(fonteCapannone({ ...CAPANNONE_BASE, copertura }), modulo, { ...POSA_BASE, posa }, 100);
    expect(faldeDaStimare(crea("sud"))).toEqual([{ id: "falda-1", azimut: 180, inclinazione: 15 }]);
    expect(faldeDaStimare(crea("est_ovest"))).toEqual([{ id: "falda-1", azimut: 90, inclinazione: 15, opposta: true }]);
    expect(faldeDaStimare(crea("aderente"))[0].inclinazione).toBe(0);
    expect(faldeDaStimare(crea("aderente", "due_falde")).map((f) => [f.azimut, f.inclinazione])).toEqual([[180, 12], [0, 12]]);
    expect(resaRelativaDisegno(crea("est_ovest"), 42)!).toBeLessThan(resaRelativaDisegno(crea("sud"), 42)!);
    const p = crea("est_ovest"), letto = leggiDisegnoCommerciale(JSON.parse(JSON.stringify({ ...p, soleFalde: [{ faldaId: "falda-1", ore: 1450, pesiMensili: pesi, azimut: 90, inclinazione: 15 }] })));
    expect(resaMappaFv(letto)?.ore).toBeCloseTo(1450);
    expect(resaMappaFv(letto)?.profiloSolare.ovest).toEqual(Array(12).fill(0));
    expect(resaMappaFv({ ...letto, industriale: { ...letto!.industriale, posa: "sud" } })).toBeNull();
  });
  it("escluso dal PDF, il disegno non fa scalare due volte la direzione", () => {
    const nord = orientaFalda(casa(), "falda-2", 0), soleFalde = nord.falde.map((f) => ({ faldaId: f.id, ore: 900, pesiMensili: pesi, azimut: f.azimut!, inclinazione: 20 }));
    const layout = cambiaModalitaProgettazione({ ...nord, soleFalde }, true);
    expect(oreProvvisorie(nord, { layout_overlay: layout, ore_sole_annue: 900 }, 42)).toBeCloseTo(900);
  });
  it("le ore scritte a mano restano spostando il segnaposto; quelle calcolate si rifanno", () => {
    const pin = { posizione: { lat: 45, lng: 9 } } as never;
    expect(spostaPinTettoFv({ fonte_dati_tetto: "manuale", ore_sole_annue: 1300 } as never, pin).ore_sole_annue).toBe(1300);
    expect(spostaPinTettoFv({ fonte_dati_tetto: "pvgis", ore_sole_annue: 1300 } as never, pin).ore_sole_annue).toBeNull();
  });
});

describe("riserva quando PVGIS non risponde", () => {
  const M = "JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC".split(" ");
  const serie = (v: number[]) => Object.fromEntries(M.map((m, i) => [m, v[i]]));
  // Medie NASA vere di una zona del Centro Italia.
  const json = { properties: { parameter: {
    ALLSKY_SFC_SW_DWN: serie([1.72, 2.6, 3.77, 5.03, 6.07, 7, 7.24, 6.31, 4.6, 3.14, 1.9, 1.51]),
    ALLSKY_SFC_SW_DNI: serie([2.84, 3.51, 3.79, 4.28, 4.9, 6.37, 7.45, 6.73, 4.95, 3.97, 2.84, 2.77]),
    ALLSKY_SFC_SW_DIFF: serie([.79, 1.14, 1.73, 2.31, 2.69, 2.52, 2.12, 1.94, 1.78, 1.33, .9, .67]),
  } } };
  it("orizzontale torna con la misura a terra, sud 30° rende di più, nord molto meno", () => {
    const c = leggiClimaNasa(json), ore = (i: number, a: number) => stimaDaClima(c, 42, 1, i, a).ore_sole_annue_equivalenti;
    expect(Math.abs(ore(0, 180) / 1552 - 1)).toBeLessThan(.03);
    expect(ore(30, 180)).toBeGreaterThan(1650); expect(ore(30, 180)).toBeLessThan(1800);
    expect(ore(30, 0) / ore(30, 180)).toBeLessThan(.67);
    const s = stimaDaClima(c, 42, 6, 30, 180);
    expect(s.produzione_mensile_kwh).toHaveLength(12);
    expect(s.fonte).toBe("nasa");
  });
  it("risposta incompleta: errore, mai un numero; la posizione esatta non esce", () => {
    expect(() => leggiClimaNasa({ properties: { parameter: {} } })).toThrow();
    expect(cellaNasa(45.46421)).toBe(45.5);
    expect(urlNasa(45.46421, 9.18998)).not.toContain("45.46421");
  });
});

describe("corrente", () => {
  it("il pannello grande ha più ampere e meno volt", () => {
    const g = specModuloTipico(600, { corto: 1.303, lungo: 2.172, stimato: false }), n = specModuloTipico(440, modulo);
    expect(g.voc).toBeGreaterThan(40); expect(g.voc).toBeLessThan(44);
    expect(g.isc!).toBeGreaterThan(16.5);
    expect(n.voc).toBeGreaterThan(39); expect(n.voc).toBeLessThan(42);
    // Celle più piccole: dieci file sul lato lungo, non nove.
    for (const [w, corto, lungo] of [[375, 1.038, 1.765], [330, 1.002, 1.685], [320, .992, 1.65]]) expect(specModuloTipico(w, { corto, lungo, stimato: false }).voc).toBeGreaterThan(40.5);
    expect(specModuloTipico(600, { corto: 1.134, lungo: 1.762, stimato: true }).voc).toBeCloseTo(55.2);
  });
  it("oltre il corto ammesso avvisa del guasto, oltre la corrente di lavoro della produzione persa", () => {
    const m = specModuloTipico(600, { corto: 1.303, lungo: 2.172, stimato: false }), inv = inverterTipico(6), g = [{ nome: "Sud", pannelli: 10 }];
    expect(progettaStringhe(g, m, { ...inv, iscMax: 15 }).problemi.map((p) => p.tipo)).toEqual(["corto"]);
    expect(progettaStringhe(g, m, inv).problemi.map((p) => p.tipo)).toEqual(["corrente"]);
    expect(progettaStringhe(g, specModuloTipico(440, modulo), inv).problemi).toEqual([]);
  });
  it("due file in parallelo solo se l'ingresso ne regge la corrente", () => {
    const m = specModuloTipico(440, modulo), inv = { ...inverterTipico(10), vMaxDc: 500 }, g = [{ nome: "Sud", pannelli: 20 }];
    expect(progettaStringhe(g, m, inv).ingressiUsati).toBe(1);
    expect(progettaStringhe(g, m, { ...inv, iscMax: 20 }).ingressiUsati).toBe(2);
  });
});

describe("pianta e 3D guardano la casa dallo stesso lato", () => {
  it("camino a sud-est e palazzo a est: nel 3D stanno a sud-est e a est", () => {
    const camino = { id: "o1", x: 10, y: 8, w: 1, h: 1, tipo: "camino" as const, altezza: 1 };
    const piano: DisegnoCommercialeFv = { ...orientaFalda(creaDisegnoTetto("due_falde", 12, 10), "falda-2", 180), ostacoli: [camino], vicini: [{ ...palazzo, azimut: 90 }] };
    const { runtime, piano: tavola } = schemaDalDisegno(piano), { sud, vicini } = intornoAllaCasa(piano, runtime.edificio);
    const punti = sagomeOstacoliEdificio(runtime.edificio, tavola)[0].vertici;
    const c = { x: punti.reduce((n, p) => n + p.x, 0) / 4, y: punti.reduce((n, p) => n + p.y, 0) / 4 };
    // Visto dall'alto l'est sta un quarto di giro in senso antiorario dal sud.
    const est = { x: -sud!.y, y: sud!.x }, lungo = (p: { x: number; y: number }, d: { x: number; y: number }) => p.x * d.x + p.y * d.y;
    expect(lungo(c, sud!)).toBeGreaterThan(1);
    expect(lungo(c, est)).toBeGreaterThan(1);
    expect(lungo(vicini[0], est)).toBeGreaterThan(6);
    expect(runtime.edificio.facce.find((f) => f.id === "falda-2")!.azimut).toBeCloseTo(180, 0);
  });
  it("capannoni e tetti dalla mappa: la tavola si gira, le scritte restano dritte", () => {
    const p = configuraCapannone(fonteCapannone(CAPANNONE_BASE), modulo, POSA_BASE, 20, 1.2);
    const svg = svgDisegnoCommerciale(p);
    expect(svg).toMatch(/<g transform="matrix\(1 0 0 -1 0 /);
    expect(svg).toMatch(/<text [^>]*transform="matrix\(1 0 0 -1 0 [^>]*text-anchor/);
    expect(svgDisegnoCommerciale(casa())).not.toContain("matrix(");
  });
});

describe("quello che si vede e quello che si sposta", () => {
  it("sulla foto le frecce muovono dove indicano, da qualunque parte guardi la falda", () => {
    const origine = { lat: 45, lng: 9 }, punti = [{ x: -6, y: -4 }, { x: 6, y: -4 }, { x: 6, y: 4 }, { x: -6, y: 4 }];
    for (const azimut of [0, 20, 90, 180, 200, 270]) {
      const p = aggiornaPianoDaMappaFv({ versione: 1, origine, ricerca: { indirizzo: "x", posizione: origine }, distanzaOstacoli: .3, falde: [{ id: "a", nome: "A", punti, azimut, inclinazione: 25, inclinazioneStimata: false }] } as never, null as never);
      const ed = edificioDaMappaFv(p.mappa!, 8), v = p.falde[0].punti, da = { x: (v[0].x + v[2].x) / 2, y: (v[0].y + v[2].y) / 2 };
      for (const f of [{ x: 0, y: .05 }, { x: 0, y: -.05 }, { x: .05, y: 0 }, { x: -.05, y: 0 }]) {
        const d = spostamentoSulloSchermo(ed, "a", da, f), a = dalDisegnoAlMondo(ed, "a", da), b = dalDisegnoAlMondo(ed, "a", { x: da.x + d.x, y: da.y + d.y });
        expect(Math.hypot(d.x, d.y)).toBeCloseTo(.05, 6);
        expect(((b.x - a.x) * f.x + (b.y - a.y) * f.y) / .05 / Math.hypot(b.x - a.x, b.y - a.y), `falda ${azimut}`).toBeGreaterThan(.85);
      }
    }
  });
  it("in 3D le frecce seguono lo schermo da qualunque lato si guardi, anche sui tetti poco pendenti", () => {
    const origine = { lat: 45, lng: 9 }, punti = [{ x: -6, y: -4 }, { x: 6, y: -4 }, { x: 6, y: 4 }, { x: -6, y: 4 }];
    const frecce = [{ x: 0, y: .05 }, { x: 0, y: -.05 }, { x: .05, y: 0 }, { x: -.05, y: 0 }], viste = [0, 25, 70, 115, 160, 205, 250, 295, 340];
    // Quanto lo spostamento nel mondo va dove indica la freccia, con `su` in alto sullo schermo.
    const va = (d: { x: number; y: number }, su: { x: number; y: number }, f: { x: number; y: number }) =>
      ((d.x * su.y - d.y * su.x) * f.x + (d.x * su.x + d.y * su.y) * f.y) / .05 / Math.hypot(d.x, d.y);
    for (const g of viste) for (const f of frecce) {
      const su = { x: Math.sin(g * Math.PI / 180), y: Math.cos(g * Math.PI / 180) };
      const foglio = spostamentoSulloSchermo({ facce: [] } as never, null, { x: 1, y: 1 }, f, su);
      expect(va({ x: foglio.x, y: -foglio.y }, su, f), `foglio, vista ${g}`).toBeGreaterThan(.7);
      for (const inclinazione of [0, 3, 5, 25]) for (const azimut of [0, 90, 180]) {
        const p = aggiornaPianoDaMappaFv({ versione: 1, origine, ricerca: { indirizzo: "x", posizione: origine }, distanzaOstacoli: .3, falde: [{ id: "a", nome: "A", punti, azimut, inclinazione, inclinazioneStimata: false }] } as never, null);
        const ed = edificioDaMappaFv(p.mappa!, 8), v = p.falde[0].punti, da = { x: (v[0].x + v[2].x) / 2, y: (v[0].y + v[2].y) / 2 };
        const d = spostamentoSulloSchermo(ed, "a", da, f, su), a = dalDisegnoAlMondo(ed, "a", da), b = dalDisegnoAlMondo(ed, "a", { x: da.x + d.x, y: da.y + d.y });
        expect(va({ x: b.x - a.x, y: b.y - a.y }, su, f), `falda ${azimut}, ${inclinazione} gradi, vista ${g}`).toBeGreaterThan(.7);
      }
    }
  });
  it("il capannone piano si apre da sud, il tetto inclinato dalla sua falda", () => {
    expect(azimutVistaTettoFv([{ id: "a", azimut: 0, area: 10, pendenza: 0 }], [])).toBe(205);
    expect(azimutVistaTettoFv([{ id: "a", azimut: 0, area: 10, pendenza: 2 }], [])).toBe(205);
    expect(azimutVistaTettoFv([{ id: "a", azimut: 0, area: 10, pendenza: 25 }], [])).toBe(25);
  });
});
