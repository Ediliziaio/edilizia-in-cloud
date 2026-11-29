import { describe, expect, it } from "vitest";
import { disegniDellaTavola, pianiProspetto, prospetto, prospettoQuotato, sezione, sezioneEdificio, sguardoProspetto, disegnoInSvg, disegnoInDxf, type Disegno2D, type Primitiva } from "@/lib/planimetrie/prospetti";
import { sezioniProgettoValide, taglioValido } from "../../../shared/planimetrie/proiezioni.ts";
import { nuovaPlanimetria, statoVuoto, type Muro, type StatoPianta, type Tetto } from "../../../shared/planimetrie/modello.ts";
const rett = (d: Disegno2D, stile: string) => d.primitive.filter((p): p is Extract<Primitiva, { tipo: "rett" }> => p.tipo === "rett" && p.stile === stile);
function stanza(): StatoPianta {
  const s = statoVuoto();
  const punti = [{ x: 1000, y: 2000 }, { x: 1600, y: 2000 }, { x: 1600, y: 2400 }, { x: 1000, y: 2400 }];
  s.muri = punti.map((p, i) => ({ id: `m${i}`, p1: p, p2: punti[(i + 1) % 4], spessore: 20, altezza: 280, tipo: "esterno", stato: "esistente", origine: "rilevata" }));
  s.locali = [{ id: "l", nome: "Soggiorno", destinazione: "soggiorno", altezza:280, contorno: punti, origine: "rilevata" }];
  s.aperture = [{ id: "f", muroId: "m0", tipo: "finestra", offset: 200, larghezza: 100, altezza: 120, davanzale: 90, manovra: "nessuna", stato: "esistente", origine: "rilevata" }];
  return s;
}
function ruota(s: StatoPianta, angolo: number): StatoPianta {
  const r = angolo * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), p = (p: { x: number; y: number }) => ({ x: p.x * c - p.y * sn, y: p.x * sn + p.y * c });
  return { ...s, muri: s.muri.map(m => ({ ...m, p1: p(m.p1), p2: p(m.p2) })), locali: s.locali.map(l => ({ ...l, contorno: l.contorno.map(p) })) };
}
const tetto: Tetto = { tipo: "due_falde", pendenza: 30, sporto: 30 };
describe("proiezioni geografiche e tagli liberi", () => {
  it.each([30, 90])("il nord a %s° ruota lo sguardo e conserva geometria, aperture e tetto", n => {
    const base = stanza(), rotata = ruota(base, n);
    const a = prospetto(base, "sud", tetto, { nord: 0 }), b = prospetto(rotata, "sud", tetto, { nord: n });
    expect(rett(b, "vetro")).toHaveLength(1);
    for (const stile of ["muro", "vetro"]) {
      const pa = rett(a, stile), pb = rett(b, stile); expect(pb).toHaveLength(pa.length);
      pb.forEach((p, i) => { expect(p.u1).toBeCloseTo(pa[i].u1, 5); expect(p.u2).toBeCloseTo(pa[i].u2, 5); expect(p.z2).toBeCloseTo(pa[i].z2, 5); });
    }
    const falde = (d: Disegno2D) => d.primitive.filter((p): p is Extract<Primitiva, { tipo: "poligono" }> => p.tipo === "poligono" && p.stile === "falda").flatMap(p => p.punti).sort((a, b) => a.u - b.u || a.z - b.z);
    const fa = falde(a), fb = falde(b); expect(fb).toHaveLength(fa.length); fb.forEach((q, i) => { expect(q.u).toBeCloseTo(fa[i].u, 5); expect(q.z).toBeCloseTo(fa[i].z, 5); });
  });
  it("pianiProspetto conserva il nord del documento e l'azimut libero equivale al cardinale", () => {
    const doc = nuovaPlanimetria(); doc.nord = 90; doc.livelli[0].fatto = stanza();
    const p = pianiProspetto(doc, "fatto"); expect(p[0].nord).toBe(90);
    expect(rett(prospettoQuotato(p, "sud"), "muro")).toEqual(rett(prospettoQuotato(p, { azimut: 180 }), "muro"));
    expect(sguardoProspetto("nord", 90).x).toBeCloseTo(1);
    expect(sguardoProspetto({ azimut: 450 }, 0)).toEqual(sguardoProspetto("est", 0));
  });
  it("la larghezza non dipende dalla distanza dall'origine del disegno", () => {
    const d = prospetto(stanza(), "sud", null, { nord: 0 });
    expect(d.primitive.some(p => p.tipo === "testo" && p.testo === "6,00 m")).toBe(true);
  });
  it("il taglio obliquo usa lo spessore reale e conserva i vani attraversati", () => {
    const s = stanza(); s.muri = [s.muri[0]]; s.locali = [];
    const taglio = { p1: { x: 1200, y: 1950 }, p2: { x: 1300, y: 2050 } };
    const d = sezione(s, taglio), tagli = rett(d, "taglio");
    expect(tagli.length).toBeGreaterThan(0);
    // Through the middle of the opening: sill and lintel, each 20/sin(45°) wide.
    expect(tagli).toHaveLength(2);
    for (const p of tagli) { expect(p.u2 - p.u1).toBeCloseTo(20 * Math.SQRT2, 5); expect(p.z2 <= 90 || p.z1 >= 210).toBe(true); }
  });
  it("un taglio obliquo a ridosso della spalletta mantiene il tratto pieno dentro il vano proiettato", () => {
    const s = stanza(); s.muri = [s.muri[0]]; s.locali = [];
    const d = sezione(s, { p1: { x: 1180, y: 1980 }, p2: { x: 1220, y: 2020 } });
    const pieno = rett(d, "taglio").filter(p => p.z1 === 0 && p.z2 === 280);
    expect(pieno).toHaveLength(1); expect(pieno[0].u2 - pieno[0].u1).toBeCloseTo(10 * Math.SQRT2, 5);
  });
  it("sezione e tetto restano invarianti ruotando pianta e taglio insieme", () => {
    const s = stanza(), r = Math.PI / 6, rot = (p: { x: number; y: number }) => ({ x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) });
    const taglio = { p1: { x: 950, y: 2100 }, p2: { x: 1650, y: 2300 } };
    const a = sezione(s, taglio, "Sezione A-A", tetto), b = sezione(ruota(s, 30), { p1: rot(taglio.p1), p2: rot(taglio.p2) }, "Sezione A-A", tetto);
    const aa = rett(a, "taglio"), bb = rett(b, "taglio"); expect(bb).toHaveLength(aa.length); bb.forEach((p, i) => { expect(p.u1).toBeCloseTo(aa[i].u1, 5); expect(p.u2).toBeCloseTo(aa[i].u2, 5); });
    expect(disegnoInSvg(b).svg).not.toContain("NaN");
  });
  it("sezioni multipiano riferite allo stesso zero, senza soletta inventata tra le quote", () => {
    const s = stanza(), piani = [{ id: "a", nome: "Interrato", quota: -300, stato: s }, { id: "b", nome: "Terra", quota: 0, stato: s }];
    const d = sezioneEdificio(piani, { asse: "orizzontale", valore: 2200 }, "Sezione B-B");
    expect(rett(d, "taglio").some(p => p.z1 === -300 && p.z2 === -20)).toBe(true);
    const testi = d.primitive.flatMap(p => p.tipo === "testo" ? [p.testo] : []); expect(testi).toContain("−3,00 Interrato"); expect(testi).toContain("±0,00 Terra");
    expect(rett(prospettoQuotato(piani, "sud"), "muro").some(p => p.z1 === -20 && p.z2 === 0)).toBe(false);
  });
  it("orientamento ignoto e quote stimate dichiarati anche negli export", () => {
    const s = stanza(); s.muri[0].origineMisure = { altezza: "stimata" }; const d = prospetto(s, "sud");
    expect(d.avvisi?.some(a => a.includes("Nord geografico non impostato"))).toBe(true);
    expect(d.avvisi?.some(a => a.includes("Misure stimate"))).toBe(true);
    expect(disegnoInSvg(d).svg).toContain("Misure stimate");
    expect(new TextDecoder().decode(disegnoInDxf(d))).toContain("Misure stimate");
    expect(prospetto(s, "sud", null, { nord: 0 }).avvisi?.some(a => a.includes("Nord geografico"))).toBe(false);
  });
  it("impianti esterni con posa e altezza esplicite: visibili davanti, occultati dietro, ignoti omessi", () => {
    const s = stanza();
    const e = { id: "ue", tipo: "unita_esterna", posizione: { x: 1300, y: 1900 }, rotazione: 0, larghezza: 80, profondita: 30, altezza: 60, quotaDaPavimento: 40, origine: "rilevata" as const };
    s.elementi = [e]; const davanti = prospetto(s, "sud", null, { nord: 0 }); expect(rett(davanti, "cassonetto")).toHaveLength(1); expect(rett(davanti, "cassonetto")[0].z1).toBe(40);
    s.elementi = [{ ...e, posizione: { x: 1300, y: 2500 } }]; expect(rett(prospetto(s, "sud", null, { nord: 0 }), "cassonetto")).toHaveLength(0);
    s.elementi = [{ ...e, quotaDaPavimento: undefined }]; const ignoto = prospetto(s, "sud", null, { nord: 0 }); expect(rett(ignoto, "cassonetto")).toHaveLength(0); expect(ignoto.avvisi?.some(a => a.includes("quota di posa"))).toBe(true);
  });
  it("i dettagli della finestra lontana precedono il muro vicino che li occlude", () => {
    const s = stanza(); const lontano: Muro = { ...s.muri[0], id: "lontano", p1: { x: 1000, y: 2500 }, p2: { x: 1600, y: 2500 } };
    s.muri = [s.muri[0], lontano]; s.locali = []; s.aperture = [{ ...s.aperture[0], muroId: "lontano" }];
    const p = prospettoQuotato([{ id: "p", nome: "", quota: 0, stato: s }], "sud", { nord: 0 }).primitive;
    const indiceVetro = p.findIndex(p => p.tipo === "rett" && p.stile === "vetro"), ultimoMuro = p.map(p => p.tipo === "rett" && p.stile === "muro").lastIndexOf(true);
    expect(indiceVetro).toBeGreaterThan(-1); expect(indiceVetro).toBeLessThan(ultimoMuro);
    expect(p.findIndex(p => p.tipo === "linea" && p.stile === "apertura")).toBeLessThan(ultimoMuro);
  });
  it("il balcone non nasconde la facciata a cui è addossato e non genera parapetti inventati", () => {
    const s=stanza();
    s.locali.push({id:"balcone",nome:"Balcone",destinazione:"balcone",altezza:0,origine:"rilevata",contorno:[{x:1100,y:1800},{x:1500,y:1800},{x:1500,y:2000},{x:1100,y:2000}]});
    const d=prospetto(s,"sud",undefined,{nord:0});
    expect(rett(d,"vetro")).toHaveLength(1);
    expect(rett(d,"cassonetto")).toHaveLength(0);
    expect(d.avvisi?.some(a=>a.includes("soletta e parapetti solo se modellati"))).toBe(true);
  });
  it("la tavola esporta tutte le sezioni nominate salvate e il nord anche su un solo piano", () => {
    const s=stanza();s.sezioniProgetto=[{id:"a",nome:"A-A",taglio:{p1:{x:1000,y:2050},p2:{x:1600,y:2350}}},{id:"b",nome:"B-B",taglio:{asse:"verticale",valore:1300}}];
    const disegni=disegniDellaTavola(s,undefined,undefined,{nord:90});
    expect(disegni.map(d=>d.titolo)).toEqual(["Prospetto sud","Prospetto nord","Prospetto est","Prospetto ovest","Sezione A-A","Sezione B-B"]);
    expect(rett(disegni[0],"muro")).toEqual(rett(prospettoQuotato([{id:"p",nome:"",quota:0,stato:s,nord:90}],"sud"),"muro"));
    expect(disegni[0].avvisi?.some(a=>a.includes("Nord geografico non impostato"))).toBe(false);
    expect(disegniDellaTavola(s,undefined,undefined,{tagli:[]})).toHaveLength(4);
  });
  it("rifiuta tagli degeneri e dati persistenti non validi", () => {
    expect(taglioValido({ p1: { x: 1, y: 2 }, p2: { x: 1, y: 2 } })).toBe(false);
    expect(() => sezione(stanza(), { p1: { x: 1, y: 2 }, p2: { x: 1, y: 2 } })).toThrow("due punti distinti");
    const s = { id: "a", nome: "A-A", taglio: { asse: "orizzontale", valore: 2100 } };
    expect(sezioniProgettoValide([s])).toBe(true); expect(sezioniProgettoValide([s, s])).toBe(false);
    expect(sezioniProgettoValide([{ ...s, taglio: { asse: "orizzontale", valore: NaN } }])).toBe(false);
  });
});
