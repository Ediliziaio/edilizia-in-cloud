import { describe, expect, it } from "vitest";
import { aPlanimetria, daPlanimetria, type Pianta } from "@/components/planimetrie/editor/adattatore";
import { climaStanza, dotazioneCei, impiantoElettrico, riscaldamentoStanza } from "@/components/planimetrie/editor/arreda";
import * as C from "@/components/planimetrie/editor/comandi";
import { CATALOGO } from "@/components/planimetrie/editor/catalogo";
import { attraversamentiImpianto, btuConsigliati, metriConSfrido, percorsiDaElementi, percorsiImpianti } from "../../../shared/planimetrie/impianti.ts";
import { calcolaQuantita } from "../../../shared/planimetrie/quantita.ts";
import { nuovaPlanimetria, validaPlanimetria, type Apertura, type Elemento, type Muro, type Proposta, type TracciatoImpianto } from "../../../shared/planimetrie/modello.ts";
import { studioVariante } from "@/lib/planimetrie/studioImmobiliare";
import { daStatoPianta } from "@/lib/planimetrie/tred/adattatore";
import { meshImpianti } from "@/lib/planimetrie/tred/impianti3d";

const voce = (t: string) => CATALOGO.find((v) => v.tipo === t)!;
const el = (id: string, tipo: string, x: number, y: number) => ({ id, tipo, posizione: { x, y } });

function stanza(w: number, h: number, destinazione: "camera" | "bagno" | "soggiorno"): { p: Pianta; id: string } {
  const r = C.aggiungiStanza({ versione: 1, unita: "cm", muri: [], aperture: [], locali: [] }, C.rettangolo({ x: 0, y: 0 }, { x: w, y: h }));
  let p = C.modificaLocale(r.pianta, r.id, { destinazione });
  const muro = p.muri.find((m) => Math.abs(m.p1.y - h) < 1 && Math.abs(m.p2.y - h) < 1)!;
  p = C.aggiungiApertura(p, muro.id, "porta", 60).pianta;
  return { p, id: r.id };
}

describe("linee stimate degli impianti", () => {
  it("dal quadro alla presa: a squadra più le calate", () => {
    const r = percorsiDaElementi([el("q", "quadro_elettrico", 0, 0), el("p", "presa", 300, 400)]);
    expect(r.mancano).toEqual([]);
    // 300 + 400 orizzontali, 160 giù dal quadro, 30 su alla presa
    expect(r.percorsi).toEqual([expect.objectContaining({ linea: "elettrica", lunghezzaCm: 890 })]);
    expect(metriConSfrido(890)).toBe(9.8);
  });
  it("ricalcola la sola rete del tratto disegnato dopo il salvataggio, anche nel computo e nel 3D", () => {
    const doc = nuovaPlanimetria();
    const piano = doc.livelli[0];
    const muri: Muro[] = [{ id:"parete", p1:{x:150,y:-200}, p2:{x:150,y:200},
      spessore:20, altezza:270, tipo:"portante", stato:"esistente", origine:"rilevata" }];
    const aperture: Apertura[] = [{ id:"P1", muroId:"parete", tipo:"porta", offset:280, larghezza:60, altezza:210,
      davanzale:0, manovra:"battente", stato:"esistente", origine:"rilevata" }];
    const elementi: Elemento[] = [
      el("q","quadro_elettrico",0,0), el("p","presa",300,0), el("c","collettore",0,-100), el("l","lavabo",200,-100),
    ].map(p => ({ ...p, rotazione:0, larghezza:10, profondita:10, origine:"stimata", stato:"nuovo" }));
    const tracciato: TracciatoImpianto = { linea:"elettrica", daId:"q", aId:"p", vertici:[{x:0,y:100},{x:300,y:100}] };
    piano.fatto = { ...piano.fatto, muri, aperture };
    const proposta: Proposta = { ...piano.fatto, id:"A", nome:"Progetto", elementi };
    piano.proposte = [proposta];
    const prima = calcolaQuantita(doc);
    const pianta = daPlanimetria(doc,piano.id,"A");
    const editata: Pianta = { ...pianta, tracciatiImpianti:[{ ...tracciato, vertici:tracciato.vertici.map(p => ({ x:p.x, y:-p.y })) }] };
    const salvata = aPlanimetria(editata,doc,piano.id,"A");
    expect(validaPlanimetria(salvata).ok).toBe(true);
    expect(daPlanimetria(salvata,piano.id,"A").tracciatiImpianti).toEqual(editata.tracciatiImpianti);
    expect(salvata.livelli[0].fatto.tracciatiImpianti).toBeUndefined();
    const stato = salvata.livelli[0].proposte[0];
    expect(stato.tracciatiImpianti).toEqual([tracciato]);
    const linee = percorsiImpianti(stato).percorsi;
    const elettrico = linee.filter(p => p.linea === "elettrica");
    expect(elettrico).toMatchObject([{ daId:"q", aId:"p", lunghezzaCm:690 }]);
    expect(attraversamentiImpianto(elettrico[0],stato)).toEqual([{ muroId:"parete", tipoMuro:"portante", aperturaId:"P1", punto:{x:150,y:100} }]);
    expect(attraversamentiImpianto(elettrico[0],{ ...stato, muri:[{ ...muri[0], stato:"da_demolire" }] })).toEqual([]);
    const dopo = calcolaQuantita(salvata);
    expect(prima["progetto:A:impianti:elettrico.corrugato_ml"].valore).toBe(5.4);
    expect(dopo["progetto:A:impianti:elettrico.corrugato_ml"].valore).toBe(7.6);
    expect(dopo["progetto:A:impianti:acqua.tubo_ml"]).toEqual(prima["progetto:A:impianti:acqua.tubo_ml"]);
    expect(studioVariante(salvata,"A").righe).toContainEqual(expect.objectContaining({ descrizione:"Corrugato elettrico",
      quantita:7.6, criterio:expect.stringContaining("1 tratto disegnato") }));
    expect(meshImpianti(daStatoPianta(stato)).impianti).toContainEqual(expect.objectContaining({ linea:"elettrica", metri:7.6 }));
    const rimossa = aPlanimetria({ ...editata, elementi:editata.elementi?.filter(e=>e.id!=="p") },salvata,piano.id,"A");
    expect(rimossa.livelli[0].proposte[0].tracciatiImpianti).toEqual([]);
    const altrePartenze = percorsiDaElementi([...elementi,el("q2","quadro_elettrico",295,0)],[],[tracciato]);
    expect(altrePartenze.tracciatiDaRicollegare).toEqual([tracciato]);
    expect(altrePartenze.percorsi.find(p=>p.aId==="p")?.vertici).toBeUndefined();
  });
  it("ogni utenza va alla partenza più vicina; senza partenza la linea non si stima e si dice", () => {
    const r = percorsiDaElementi([el("q1", "quadro_elettrico", 0, 0), el("q2", "quadro_elettrico", 1000, 0), el("p", "presa", 900, 0), el("w", "wc", 0, 0), el("s", "split", 0, 0)]);
    expect(r.percorsi.find((x) => x.aId === "p")!.daId).toBe("q2");
    expect(r.mancano.sort()).toEqual(["collettore", "colonna_scarico", "recapito_condensa", "unita_esterna"]);
  });
  it("con le stanze: una dorsale per stanza, di punto in punto, più corta della stella", () => {
    const stanza = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 400 }, { x: 0, y: 400 }];
    const el2 = [el("q", "quadro_elettrico", -100, 0), el("a", "presa", 100, 0), el("b", "presa", 300, 0), el("c", "presa", 500, 0)];
    const stella = percorsiDaElementi(el2).percorsi.reduce((t, p) => t + p.lunghezzaCm, 0);
    const dorsale = percorsiDaElementi(el2, [stanza]);
    expect(dorsale.percorsi.map((p) => [p.daId, p.aId])).toEqual([["q", "a"], ["a", "b"], ["b", "c"]]);
    expect(dorsale.percorsi.reduce((t, p) => t + p.lunghezzaCm, 0)).toBeLessThan(stella);
  });
  it("i simboli da togliere non contano", () => {
    expect(percorsiDaElementi([el("q", "quadro_elettrico", 0, 0), { ...el("p", "presa", 100, 0), stato: "da_demolire" as const }]).percorsi).toHaveLength(0);
  });
  it("rispetta i quadri e le partenze di scarico delle singole unità", () => {
    const riquadro = (da: number, a: number) => [{ x: da, y: 0 }, { x: a, y: 0 }, { x: a, y: 200 }, { x: da, y: 200 }];
    const locali = [
      { unita: "A", contorno: riquadro(0, 200) },
      { unita: "B", contorno: riquadro(200, 400) },
      { unita: "Parti comuni", contorno: riquadro(400, 500) },
    ];
    const elementi = [el("quadroA", "quadro_elettrico", 190, 100), el("quadroB", "quadro_elettrico", 370, 100),
      el("presaB", "presa", 210, 100), el("sanitarioA", "wc", 185, 170), el("scaricoB", "colonna_scarico", 215, 165)];
    const reti = percorsiDaElementi(elementi, locali);
    expect(reti.percorsi.find(p => p.aId === "presaB")?.daId).toBe("quadroB");
    expect(reti.percorsi.some(p => p.aId === "sanitarioA" && p.linea === "scarico")).toBe(false);
    expect(reti.mancanoPerUnita).toContainEqual({ partenza: "colonna_scarico", unita: "A" });
    const comune = percorsiDaElementi([...elementi, el("scaricoComune", "colonna_scarico", 430, 165)], locali);
    expect(comune.percorsi.find(p => p.aId === "sanitarioA" && p.linea === "scarico")?.daId).toBe("scaricoComune");
    const fuori = percorsiDaElementi([...elementi, el("quadroFuori", "quadro_elettrico", 510, 100),
      el("presaFuori", "presa", 530, 100), el("luceFuori", "punto_luce", 540, 100)], locali);
    expect(fuori.puntiSenzaUnita).toEqual(["presaFuori", "luceFuori"]);
    expect(fuori.percorsi.some(p => p.daId === "quadroFuori" || p.aId === "presaFuori" || p.aId === "luceFuori")).toBe(false);
  });
  it("nel computo: corrugato, cavo ×3, tubi acqua ×2, scarico, rame ×2 e condensa, stimati", () => {
    let p: Pianta = { versione: 1, unita: "cm", muri: [], aperture: [], locali: [] };
    for (const [t, x, y] of [["quadro_elettrico", 0, 0], ["presa", 300, 0], ["collettore", 0, 500], ["lavabo", 200, 500], ["colonna_scarico", 400, 500], ["split", 0, 900], ["unita_esterna", 500, 900]] as const) {
      p = C.aggiungiElemento(p, voce(t), { x, y }).pianta;
    }
    const q = calcolaQuantita(aPlanimetria(p));
    expect(q["fatto:impianti:elettrico.corrugato_ml"]).toMatchObject({ unita: "ml", origine: "stimata" });
    expect(q["fatto:impianti:elettrico.cavo_ml"].valore).toBeCloseTo(q["fatto:impianti:elettrico.corrugato_ml"].valore * 3, 4);
    expect(q["fatto:impianti:acqua.tubo_ml"].valore).toBeGreaterThan(0);
    expect(q["fatto:impianti:scarico.tubo_ml"].valore).toBeGreaterThan(0);
    expect(q["fatto:impianti:clima.rame_ml"].valore).toBeGreaterThan(0);
    expect(q["fatto:impianti:clima.condensa_ml"].valore).toBeGreaterThan(0);
    expect(q["fatto:elementi:esistente:unita_esterna.numero"].valore).toBe(1);
  });
});

describe("clima e impianto elettrico con un clic", () => {
  it("BTU: 14 mq a 2,70 m ≈ 4.760 → taglia 7.000; 80 mq → più split", () => {
    const quadrato = (lato: number) => [{ x: 0, y: 0 }, { x: lato, y: 0 }, { x: lato, y: lato }, { x: 0, y: lato }];
    expect(btuConsigliati({ contorno: quadrato(374.17), altezza: 270 })).toMatchObject({ taglia: 7000, split: 1 });
    expect(btuConsigliati({ contorno: quadrato(600), altezza: 270 })).toMatchObject({ taglia: 18000, split: 1 });
    expect(btuConsigliati({ contorno: quadrato(900), altezza: 270 }).split).toBeGreaterThan(1);
  });
  it("dotazione CEI livello 1: camera 15 mq = 4 prese e 2 punti luce", () => {
    expect(dotazioneCei("camera", 15)).toEqual({ prese: 4, luci: 2 });
    expect(dotazioneCei("cucina", 9)).toEqual({ prese: 5, luci: 2 });
  });
  it("mette prese, luci e interruttori che mancano, e una seconda volta non duplica", () => {
    const { p, id } = stanza(380, 400, "camera");
    const r = impiantoElettrico(p, id, "fatto", "camera");
    const tipi = r.pianta.elementi!.map((e) => e.tipo);
    expect(tipi.filter((t) => t === "presa")).toHaveLength(4);
    expect(tipi.filter((t) => t === "punto_luce")).toHaveLength(2);
    expect(tipi.filter((t) => t === "interruttore").length).toBeGreaterThanOrEqual(1);
    expect(validaPlanimetria(aPlanimetria(r.pianta)).ok).toBe(true);
    expect(impiantoElettrico(r.pianta, id, "fatto", "camera").aggiunti.length).toBeLessThanOrEqual(1);
  });
  it("lo split porta la taglia scritta sopra", () => {
    const { p, id } = stanza(400, 450, "soggiorno");
    const r = climaStanza(p, id, "fatto", "soggiorno", { taglia: 12000, split: 1 });
    const s = r.pianta.elementi!.find((e) => e.tipo === "split")!;
    expect(s.etichetta).toBe("12.000 BTU");
  });
});

describe("pareti curve", () => {
  it("l'arco passa per la cima della freccia e la stanza lo segue", () => {
    const r0 = C.aggiungiStanza({ versione: 1, unita: "cm", muri: [], aperture: [], locali: [] }, C.rettangolo({ x: 0, y: 0 }, { x: 400, y: 300 }));
    const sopra = r0.pianta.muri.find((m) => m.p1.y === 0 && m.p2.y === 0)!;
    const prima = aPlanimetria(r0.pianta);
    const r = C.curvaParete(r0.pianta, sopra.id, 80);
    expect(r.ok).toBe(true);
    const archi = r.pianta.muri.filter((m) => m.spessore === sopra.spessore && (m.p1.y < 0 || m.p2.y < 0 || m.id === sopra.id));
    expect(archi.length).toBeGreaterThanOrEqual(8);
    // cima: a metà corda, 80 cm fuori (sopra o sotto la corda: la stanza cambia di superficie)
    const ys = r.pianta.locali[0].contorno.map((p) => p.y);
    expect(Math.max(Math.abs(Math.min(...ys)), Math.max(...ys) - 300)).toBeCloseTo(80, 0);
    const dopo = aPlanimetria(r.pianta);
    expect(validaPlanimetria(dopo).ok).toBe(true);
    const mq = (d: ReturnType<typeof aPlanimetria>) => calcolaQuantita(d)["fatto:pianta.pavimento_mq"].valore;
    expect(Math.abs(mq(dopo) - mq(prima))).toBeGreaterThan(1.5);
  });
  it("con una porta sopra non si curva", () => {
    const r0 = C.aggiungiStanza({ versione: 1, unita: "cm", muri: [], aperture: [], locali: [] }, C.rettangolo({ x: 0, y: 0 }, { x: 400, y: 300 }));
    const m = r0.pianta.muri[0];
    const p = C.aggiungiApertura(r0.pianta, m.id, "porta", 100).pianta;
    expect(C.curvaParete(p, m.id, 50).ok).toBe(false);
  });
});

describe("pareti curve: casi da rifiutare", () => {
  it("una parete che fa da lato a due stanze non si curva", () => {
    let p: Pianta = { versione: 1, unita: "cm", muri: [], aperture: [], locali: [] };
    p = C.aggiungiStanza(p, C.rettangolo({ x: 0, y: 0 }, { x: 300, y: 300 })).pianta;
    p = C.aggiungiStanza(p, C.rettangolo({ x: 300, y: 0 }, { x: 600, y: 300 })).pianta;
    const lungo = p.muri.find((m) => Math.abs(m.p1.y - m.p2.y) < 1 && Math.abs(m.p1.x - m.p2.x) > 500);
    if (lungo) expect(C.curvaParete(p, lungo.id, 50).ok).toBe(false);
  });
});

describe("sagome a lati dritti", () => {
  it.each(["bovindo", "nicchia"] as const)("conserva fronte, profondità, pareti e contorno per %s", forma => {
    const { p } = stanza(400, 300, "soggiorno");
    const m = p.muri.find(x => x.p1.y === 0 && x.p2.y === 0)!;
    const r = C.sagomaParete(p, m.id, 65, forma, 160);
    expect(r.ok).toBe(true);
    const fronte = r.pianta.muri.find(x => Math.abs(x.p1.y) === 65 && x.p1.y === x.p2.y)!;
    expect(Math.abs(fronte.p1.x - fronte.p2.x)).toBe(160);
    expect(r.pianta.locali[0].contorno).toContainEqual(fronte.p1);
    expect(r.pianta.locali[0].contorno).toContainEqual(fronte.p2);
    expect(validaPlanimetria(aPlanimetria(r.pianta)).ok).toBe(true);
    expect(r.pianta.aperture).toEqual(p.aperture);
    expect(r.pianta.muri.length - p.muri.length).toBe(forma === "bovindo" ? 2 : 4);
  });

  it("segue un muro obliquo in entrambi i versi", () => {
    const a = {x: 60, y: 20}, b = {x: 360, y: 420};
    for (const profondita of [70, -70]) {
      const [p1, p2] = C.puntiSagomaParete(a, b, profondita, "bovindo", 180);
      expect(Math.hypot(p2.x-p1.x, p2.y-p1.y)).toBeCloseTo(180);
      expect((p1.x+p2.x)/2).toBeCloseTo(210+0.8*profondita);
      expect((p1.y+p2.y)/2).toBeCloseTo(220-0.6*profondita);
    }
  });

  it("allinea al muro della vista con la rotazione più breve", () => {
    const { p } = stanza(400, 300, "soggiorno");
    const base = p.muri[0];
    const obliquo = {...base, p1: {x: 0,y: 0}, p2: {x: 120,y: 60}};
    const vicino = {...base, id: "nuovo", stato: "nuovo" as const, p1: {x: 0,y: 44}, p2: {x: 120,y: 44}};
    const pianta = {...p, muri: [obliquo, vicino]};
    const sedia = {id: "s", tipo: "sedia", centro: {x: 80, y: 43}, rotazione: 197, larghezza: 50, profondita: 51, stato: "esistente" as const, origine: "stimata" as const};
    expect(C.orientamentoParete(pianta, sedia, "fatto")).toBeCloseTo(206.565);
    expect(C.orientamentoParete(pianta, sedia, "progetto")).toBe(180);
    expect(C.orientamentoParete({...p, muri: []}, sedia, "progetto")).toBeUndefined();
  });

  it("rifiuta fronte fuori misura, ostacoli e quote agganciate senza cambiare la pianta", () => {
    const { p } = stanza(400, 300, "soggiorno");
    const m = p.muri.find(x => x.p1.y === 0 && x.p2.y === 0)!;
    expect(C.sagomaParete(p, m.id, 50, "nicchia", 410).pianta).toBe(p);
    expect(C.sagomaParete(p, m.id, m.p2.x > m.p1.x ? -340 : 340, "bovindo", 100).pianta).toBe(p);
    const quotata: Pianta = {...p, quote: [{id: "q", p1: m.p1, p2: m.p2, scostamento: 10, riferimenti: {p2: {tipo: "medio", muroId: m.id}}}]};
    expect(C.sagomaParete(quotata, m.id, 50, "nicchia", 110).pianta).toBe(quotata);
  });
});

describe("riscaldamento", () => {
  it("dal generatore ai termosifoni; senza caldaia né pompa di calore lo dice", () => {
    expect(percorsiDaElementi([el("t", "termosifone", 0, 0)]).mancano).toEqual(["generatore"]);
    const r = percorsiDaElementi([el("pdc", "pompa_calore", 0, 0), el("c", "caldaia", 2000, 0), el("t", "termosifone", 300, 0)]);
    expect(r.mancano).toEqual(["quadro_elettrico"]); // pompa e caldaia sono anche utenze elettriche
    // dalla pompa di calore (più vicina): 300 + 30 + 15
    expect(r.percorsi.find((x) => x.linea === "riscaldamento")).toEqual(expect.objectContaining({ daId: "pdc", aId: "t", lunghezzaCm: 345 }));
  });
  it("un termosifone sotto la finestra, con la potenza scritta; la seconda volta non ne aggiunge", () => {
    const { p, id } = stanza(400, 400, "camera");
    const muro = p.muri.find((m) => Math.abs(m.p1.y) < 1 && Math.abs(m.p2.y) < 1)!;
    const conFinestra = C.aggiungiApertura(p, muro.id, "finestra", 200).pianta;
    const r = riscaldamentoStanza(conFinestra, id, "progetto");
    expect(r.aggiunti).toHaveLength(1);
    const t = r.pianta.elementi!.find((e) => e.id === r.aggiunti[0])!;
    expect(t.tipo).toBe("termosifone");
    expect(Math.abs(t.centro.x - 200)).toBeLessThan(5);
    expect(t.etichetta).toMatch(/W$/);
    expect(riscaldamentoStanza(r.pianta, id, "progetto").aggiunti).toHaveLength(0);
  });
});
