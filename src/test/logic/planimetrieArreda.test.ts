import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { aPlanimetria, daPlanimetria, type Pianta } from "@/components/planimetrie/editor/adattatore";
import { arredaStanza, ARREDI_SOVRAPPONIBILI, posaCucinaLineare } from "@/components/planimetrie/editor/arreda";
import { vociCatalogoArredi } from "@/components/planimetrie/editor/catalogo";
import * as C from "@/components/planimetrie/editor/comandi";
import { validaPlanimetria, type Planimetria } from "../../../shared/planimetrie/modello.ts";

const carica = (nome: string): Planimetria => JSON.parse(readFileSync(join(process.cwd(), "shared/planimetrie/esempi", nome), "utf8"));

function box(e: { centro: { x: number; y: number }; larghezza: number; profondita: number; rotazione: number }) {
  const r = (e.rotazione % 180) === 0;
  const w = r ? e.larghezza : e.profondita, d = r ? e.profondita : e.larghezza;
  return { x0: e.centro.x - w / 2, x1: e.centro.x + w / 2, y0: e.centro.y - d / 2, y1: e.centro.y + d / 2 };
}
const sopra = (a: ReturnType<typeof box>, b: ReturnType<typeof box>) => a.x0 < b.x1 - 0.5 && b.x0 < a.x1 - 0.5 && a.y0 < b.y1 - 0.5 && b.y0 < a.y1 - 0.5;

/** Una stanza rettangolare di prova, con una porta su un lato. */
function stanza(w: number, h: number, destinazione: "bagno" | "camera" | "cucina" | "soggiorno" | "studio"): { p: Pianta; id: string } {
  const r = C.aggiungiStanza({ versione: 1, unita: "cm", muri: [], aperture: [], locali: [] }, C.rettangolo({ x: 0, y: 0 }, { x: w, y: h }));
  let p = C.modificaLocale(r.pianta, r.id, { destinazione });
  const muroBasso = p.muri.find((m) => Math.abs(m.p1.y - h) < 1 && Math.abs(m.p2.y - h) < 1)!;
  p = C.aggiungiApertura(p, muroBasso.id, "porta", 60).pianta;
  return { p, id: r.id };
}

it("posa la cucina lineare sulla parete vicina senza entrare nella stanza accanto", () => {
  const { p } = stanza(400, 450, "soggiorno");
  const esito = posaCucinaLineare(p, { x: 398, y: 220 }, "progetto");
  const cucina = esito?.pianta.elementi?.find(e => e.id === esito.aggiunti[0]);
  expect(cucina).toMatchObject({ tipo: "cucina", rotazione: 90, stato: "nuovo" });
  expect(box(cucina!).x1).toBeLessThan(400);
  expect(box(cucina!).x1).toBeGreaterThan(380);
});

it("trova le forme per nome usando le dimensioni proprie prima della posa", () => {
  const modelli = vociCatalogoArredi("piantana arco", false);
  expect(modelli).toHaveLength(1);
  expect(modelli[0]).toMatchObject({tipo:"lampada_piantana", modello:"arco_metallo", larghezza:168, profondita:42});
  expect(vociCatalogoArredi("pouf rettangolare", false)[0]).toMatchObject({modello:"rettangolare_imbottito", larghezza:72});
  const tutte = vociCatalogoArredi("", true);
  expect(new Set(tutte.map(v => v.tipo + "/" + (v.modello ?? ""))).size).toBe(tutte.length);
});

describe("arreda con un clic", () => {
  it.each([
    ["bagno", 220, 250],
    ["camera", 380, 400],
    ["cucina", 350, 300],
    ["soggiorno", 500, 420],
  ] as const)("%s %i×%i: mobili dentro la stanza, senza sovrapporsi e lontano dalla porta", (dest, w, h) => {
    const { p, id } = stanza(w, h, dest);
    const r = arredaStanza(p, id, "fatto");
    expect(r.aggiunti.length).toBeGreaterThan(0);
    const nuovi = r.pianta.elementi!.filter((e) => r.aggiunti.includes(e.id));
    for (const e of nuovi) {
      const b = box(e);
      expect(b.x0, e.tipo).toBeGreaterThanOrEqual(0);
      expect(b.y0, e.tipo).toBeGreaterThanOrEqual(0);
      expect(b.x1, e.tipo).toBeLessThanOrEqual(w);
      expect(b.y1, e.tipo).toBeLessThanOrEqual(h);
      // la porta è sul lato basso, centrata a 60 cm dall'inizio del muro: davanti resta libero
      const porta = r.pianta.aperture[0];
      const muro = r.pianta.muri.find((m) => m.id === porta.muroId)!;
      const cx = muro.p1.x + Math.sign(muro.p2.x - muro.p1.x) * porta.posizione;
      expect(sopra(b, { x0: cx - porta.larghezza / 2, x1: cx + porta.larghezza / 2, y0: h - 90, y1: h }), `${e.tipo} davanti alla porta`).toBe(false);
    }
    for (const a of nuovi) for (const b of nuovi) if (a !== b && !ARREDI_SOVRAPPONIBILI.has(a.tipo) && !ARREDI_SOVRAPPONIBILI.has(b.tipo)) expect(sopra(box(a), box(b)), `${a.tipo} su ${b.tipo}`).toBe(false);
    expect(validaPlanimetria(aPlanimetria(r.pianta)).ok).toBe(true);
  });

  it("colloca un solo portarotolo a portata del WC e conserva gli accessori scelti", () => {
    const { p, id } = stanza(320, 295, "bagno");
    const wc = vociCatalogoArredi("WC", false).find(v => v.tipo === "wc" && !v.modello)!;
    const manuale = C.aggiungiElemento(p, wc, { x: 55, y: 33 }, { stato: "nuovo", rotazione: 0 }).pianta;
    const prima = arredaStanza(manuale, id, "progetto").pianta;
    const rotolo = prima.elementi!.filter(e => e.tipo === "portarotolo");
    expect(rotolo).toHaveLength(1);
    expect(Math.hypot(rotolo[0].centro.x - 55, rotolo[0].centro.y - 54)).toBeLessThanOrEqual(65);
    const ripetuta = arredaStanza(prima, id, "progetto").pianta;
    expect(ripetuta.elementi!.filter(e => e.tipo === "portarotolo")).toEqual(rotolo);
    expect(prima.elementi!.some(e => ["appendino", "portasciugamani"].includes(e.tipo))).toBe(false);
  });

  it("allinea la cappa alla piastra su un mobile ruotato e rispetta i pensili", () => {
    const {p,id} = stanza(500,400,"cucina");
    const cucina = vociCatalogoArredi("",false).find(v=>v.tipo==="cucina")!;
    const prova = (modello: string) => {
      const base = C.aggiungiElemento(p,{...cucina,modello},{x:463,y:195},{stato:"nuovo",rotazione:90}).pianta;
      return arredaStanza(base,id,"progetto");
    };
    const prima = prova("attrezzata");
    const cappa = prima.pianta.elementi!.find(e=>e.tipo==="cappa");
    expect(cappa).toMatchObject({rotazione:90,altezza:222});
    expect(cappa!.centro.y).toBe(Math.round(195+240*.245));
    expect(arredaStanza(prima.pianta,id,"progetto").pianta.elementi!.filter(e=>e.tipo==="cappa")).toEqual([cappa]);
    const pensili = prova("rovere_nicchie");
    expect(pensili.pianta.elementi!.some(e=>e.tipo==="cappa")).toBe(false);
    expect(pensili.pianta.elementi?.filter(e => e.tipo === "cappa_integrata")).toHaveLength(1);
  });

  it("il cestello resta sul muro dentro la doccia e si conserva alla seconda posa", () => {
    const {p,id} = stanza(320,295,"bagno");
    const doccia = vociCatalogoArredi("",false).find(v=>v.tipo==="doccia")!;
    const prova = (x:number,y:number) => arredaStanza(C.aggiungiElemento(p,{...doccia,larghezza:110,profondita:85},
      {x,y},{stato:"nuovo",rotazione:0}).pianta,id,"progetto");
    const prima = prova(62,49);
    const cestello = prima.pianta.elementi!.find(e=>e.tipo==="cestello_doccia")!;
    expect(cestello).toBeDefined();
    expect(cestello.centro.x).toBeLessThan(117);
    expect(cestello.centro.y).toBeLessThan(92);
    expect(arredaStanza(prima.pianta,id,"progetto").pianta.elementi!.filter(e=>e.tipo==="cestello_doccia")).toEqual([cestello]);
    expect(prova(160,145).pianta.elementi!.some(e=>e.tipo==="cestello_doccia")).toBe(false);
  });

  it("dispone la sedia operativa davanti alla scrivania e riutilizza quella già presente", () => {
    const { p, id } = stanza(420, 400, "studio");
    const opzioni = { stile: "organico" } as const;
    const prima = arredaStanza(p, id, "progetto", undefined, opzioni).pianta;
    const tavolo = prima.elementi!.find(e => e.modello === "rovere_monitor")!;
    const sedia = prima.elementi!.find(e => e.modello === "operativa_rete")!;
    expect((sedia.rotazione - tavolo.rotazione + 360) % 360).toBe(180);
    expect(sopra(box(sedia), box(tavolo))).toBe(false);
    const ripetuta = arredaStanza(prima, id, "progetto", undefined, opzioni).pianta;
    expect(ripetuta.elementi!.filter(e => e.tipo === "sedia")).toHaveLength(1);
  });

  it("nella camera organica posa le lampade sui comodini e il comò nello spazio disponibile", () => {
    const { p, id } = stanza(480, 480, "camera");
    const r = arredaStanza(p, id, "fatto", undefined, { stile: "organico" });
    const arredi = r.pianta.elementi!;
    expect(arredi).toContainEqual(expect.objectContaining({ tipo: "comodino", modello: "quercia_globo", altezza: 81 }));
    const como = arredi.find(e => e.tipo === "cassettiera");
    expect(como).toMatchObject({ modello: "rovere_tre_cassetti", larghezza: 110 });
    expect(arredi.filter(e => e !== como && !ARREDI_SOVRAPPONIBILI.has(e.tipo)).every(e => !sopra(box(e), box(como!)))).toBe(true);
    expect(validaPlanimetria(aPlanimetria(r.pianta)).ok).toBe(true);
  });

  it("la camera ha il letto con lo schienale al muro e almeno un comodino accanto", () => {
    const { p, id } = stanza(380, 400, "camera");
    const r = arredaStanza(p, id, "fatto");
    const tipi = r.pianta.elementi!.map((e) => e.tipo);
    expect(tipi).toContain("letto_matrimoniale");
    // il secondo comodino può cadere davanti alla porta: allora si salta
    expect(tipi.filter((t) => t === "comodino").length).toBeGreaterThanOrEqual(1);
    const letto = r.pianta.elementi!.find((e) => e.tipo === "letto_matrimoniale")!;
    // la testata (lato «in alto» del simbolo ruotato) tocca un muro
    const a = (letto.rotazione * Math.PI) / 180;
    const testata = { x: letto.centro.x + Math.sin(a) * (letto.profondita / 2), y: letto.centro.y - Math.cos(a) * (letto.profondita / 2) };
    const alMuro = Math.min(testata.x, testata.y, 380 - testata.x, 400 - testata.y);
    expect(alMuro).toBeLessThan(15);
  });

  it("nel progetto i mobili sono nuovi; quelli che ci sono già non si duplicano", () => {
    const { p, id } = stanza(220, 250, "bagno");
    const una = arredaStanza(p, id, "progetto");
    expect(una.pianta.elementi!.every((e) => e.stato === "nuovo")).toBe(true);
    const due = arredaStanza(una.pianta, id, "progetto");
    expect(due.aggiunti).toHaveLength(0);
    expect(due.giaPresenti.length).toBeGreaterThan(0);
  });

  it("arreda un open space a L lasciando libero il collegamento tra le portefinestre", () => {
    const contorno = [
      { x: 0, y: 0 }, { x: 490, y: 0 }, { x: 490, y: 120 }, { x: 950, y: 120 },
      { x: 950, y: 580 }, { x: 480, y: 580 }, { x: 480, y: 400 }, { x: 0, y: 400 },
    ];
    const p: Pianta = {
      versione: 1,
      unita: "cm",
      muri: [
        { id: "nord", p1: { x: 0, y: -15 }, p2: { x: 490, y: -15 }, spessore: 30, altezza: 270, tipo: "esterno", stato: "esistente", origine: "da_documento" },
        { id: "sud", p1: { x: 0, y: 415 }, p2: { x: 480, y: 415 }, spessore: 30, altezza: 270, tipo: "esterno", stato: "esistente", origine: "da_documento" },
      ],
      aperture: [],
      locali: [{ id: "giorno", nome: "Cucina e soggiorno", destinazione: "soggiorno", contorno, altezza: 270, alFiloInterno: true, stato: "esistente", origine: "da_documento" }],
    };
    const nord = C.aggiungiApertura(p, "nord", "portafinestra", 200).pianta;
    const disegno = C.aggiungiApertura(nord, "sud", "portafinestra", 200).pianta;
    const r = arredaStanza(disegno, "giorno", "progetto");
    const arredi = r.pianta.elementi ?? [];
    expect(arredi.map((e) => e.tipo)).toEqual(expect.arrayContaining(["cucina", "divano", "tavolo"]));
    expect(arredi.filter((e) => e.tipo === "sedia")).toHaveLength(4);
    const semiluce = Math.min(...disegno.aperture.map((a) => a.larghezza)) / 2;
    const passaggio = { x0: 200 - semiluce, x1: 200 + semiluce, y0: 0, y1: 400 };
    for (const arredo of arredi) {
      expect(sopra(box(arredo), passaggio), arredo.tipo).toBe(false);
      for (const altro of arredi) if (arredo !== altro && !ARREDI_SOVRAPPONIBILI.has(arredo.tipo) && !ARREDI_SOVRAPPONIBILI.has(altro.tipo)) expect(sopra(box(arredo), box(altro)), `${arredo.tipo} su ${altro.tipo}`).toBe(false);
    }
  });

  it("nel piccolo bagno di servizio riserva lo spazio a WC e lavabo e conserva una doccia esplicitamente richiesta", () => {
    const { p, id } = stanza(175, 155, "bagno");
    const piccolo = C.modificaLocale(p, id, {nome: "Bagno ospiti"});
    const esito = arredaStanza(piccolo, id, "fatto", undefined, {senzaContorno: true});
    const tipi = esito.pianta.elementi!.map(e => e.tipo);
    expect(tipi).toContain("wc");
    expect(tipi).toContain("lavabo");
    expect(tipi).not.toContain("doccia");
    const doccia = arredaStanza(C.modificaLocale({...p, aperture: []}, id, {nome:"Bagno con doccia"}), id, "fatto", undefined, {senzaContorno: true});
    expect(doccia.pianta.elementi!.some(e => e.tipo === "doccia")).toBe(true);
  });

  it.each([["contemporaneo", "walk_in", "incasso_rovere"], ["organico", "spa", "ciotola_rovere"]] as const)(
    "nel bagno %s lascia spazio davanti ai sanitari e allinea lo specchio al mobile", (stile, doccia, vanity) => {
      const { p, id } = stanza(310, 320, "bagno");
      const r = arredaStanza(p, id, "progetto", undefined, { stile });
      const arredi = r.pianta.elementi!;
      expect(arredi.map(e => e.tipo)).toEqual(expect.arrayContaining(["doccia", "wc", "lavabo", "bidet", "scaldasalviette", "specchio_parete"]));
      expect(arredi.find(e => e.tipo === "doccia")?.modello).toBe(doccia);
      const v = arredi.find(e => e.tipo === "lavabo")!, specchio = arredi.find(e => e.tipo === "specchio_parete")!;
      expect(v.modello).toBe(vanity);
      expect(specchio.rotazione).toBe(v.rotazione);
      const rad = v.rotazione*Math.PI/180;
      const dx = specchio.centro.x-v.centro.x, dy = specchio.centro.y-v.centro.y;
      expect(Math.abs(dx*Math.cos(rad)+dy*Math.sin(rad))).toBeLessThan(2);
      expect(dx*Math.sin(rad)-dy*Math.cos(rad)).toBeGreaterThan(v.profondita/2 - 6);
      for (const e of arredi.filter(a => ["wc", "lavabo", "bidet"].includes(a.tipo))) {
        const r = e.rotazione * Math.PI/180, d=(e.profondita+52)/2;
        const accesso=box({ ...e, centro:{ x:e.centro.x-Math.sin(r)*d, y:e.centro.y+Math.cos(r)*d },
          larghezza:Math.max(44,Math.min(60,e.larghezza)), profondita:52 });
        expect(arredi.filter(a=>a!==e && a.tipo!=="specchio_parete").every(a=>!sopra(accesso,box(a)))).toBe(true);
      }
      expect(arredaStanza(r.pianta,id,"progetto",undefined,{stile}).aggiunti).toHaveLength(0);
    });
  it("il bagno con vasca usa il modello selezionabile da catalogo, anche senza doccia", () => {
    const { p, id } = stanza(350, 390, "bagno");
    const r = arredaStanza(C.modificaLocale(p,id,{nome:"Bagno con vasca"}),id,"fatto",undefined,{stile:"organico"});
    expect(r.pianta.elementi).toContainEqual(expect.objectContaining({tipo:"vasca",modello:"ovale_piedistallo"}));
    expect(r.pianta.elementi?.some(e=>e.tipo==="doccia")).toBe(false);
  });

  it("affianca una TV compatta alla seduta manuale quando l'unico tratto frontale misura 140 cm", () => {
    const { p, id } = stanza(550, 425, "soggiorno");
    const arredi = [{ id:"divano-manuale", tipo:"divano", centro:{x:275,y:350}, rotazione:180, larghezza:195, profondita:85 },
      {id:"sx",tipo:"armadio",centro:{x:101,y:40},rotazione:0,larghezza:200,profondita:60},
      {id:"dx",tipo:"armadio",centro:{x:449,y:40},rotazione:0,larghezza:200,profondita:60}]
      .map(e=>({...e,stato:"esistente" as const,origine:"rilevata" as const}));
    const disegno = {...p, elementi:arredi};
    const r = arredaStanza(disegno,id,"fatto",undefined,{senzaContorno:true});
    expect(r.pianta.elementi!.slice(0,3)).toEqual(arredi);
    const tv = r.pianta.elementi!.find(e=>e.tipo==="mobile_tv");
    expect(tv).toMatchObject({modello:"sospeso",larghezza:120,rotazione:0});
    expect(Math.abs(tv!.centro.x - arredi[0].centro.x)).toBeLessThan(8);
    expect(arredaStanza(r.pianta,id,"fatto",undefined,{senzaContorno:true}).aggiunti).toEqual([]);
  });

  it("orienta un divano già disegnato verso la TV della stessa stanza", () => {
    const { p } = stanza(700, 500, "soggiorno");
    const base = {rotazione:180, larghezza:100, profondita:50, stato:"esistente" as const, origine:"rilevata" as const};
    const sofa = {...base, tipo:"divano", id:"d", centro:{x:530,y:230}};
    const tv = {...base, tipo:"mobile_tv", id:"tv", centro:{x:100,y:230}};
    const fuori = {...tv, id:"esterna", centro:{x:725,y:230}};
    const disegno = {...p, elementi:[sofa, fuori, tv]};
    const bersaglio = C.bersaglioArredo(disegno, sofa, "fatto");
    expect(bersaglio).toEqual({tipo:"mobile_tv", rotazione:90});
    const girato = C.modificaElemento(disegno, sofa.id, {rotazione:bersaglio!.rotazione});
    expect(girato.elementi?.[0]).toEqual({...sofa,rotazione:90});
    expect(C.bersaglioArredo({...p,elementi:[sofa,fuori]},sofa,"fatto")).toBeUndefined();
  });
  it("sceglie le forme richieste e affaccia il divano e lo schermo uno verso l’altro", () => {
    const {p, id} = stanza(850, 650, "soggiorno");
    const r = arredaStanza(p, id, "fatto", "soggiorno", {stile: "organico"});
    const mobili = r.pianta.elementi!;
    const tv = mobili.find(e => e.tipo === "mobile_tv")!;
    const divano = mobili.find(e => e.tipo.startsWith("divano"))!;
    const tavolo = mobili.find(e => e.tipo === "tavolo")!;
    const verso = (a: typeof tv, b: typeof tv) => {
      const dx = b.centro.x - a.centro.x, dy = b.centro.y - a.centro.y, angolo = a.rotazione * Math.PI/180;
      return (-Math.sin(angolo)*dx + Math.cos(angolo)*dy)/Math.hypot(dx,dy);
    };
    expect(verso(tv, divano)).toBeGreaterThan(.85);
    expect(verso(divano, tv)).toBeGreaterThan(.85);
    expect(tavolo.modello).toBe("ovale_rovere");
    for (const sedia of mobili.filter(e => e.tipo === "sedia")) {
      expect(sedia.modello).toBe("guscio_curvo");
      expect(verso(sedia, tavolo)).toBeGreaterThan(.7);
    }
    expect(mobili).toEqual(expect.arrayContaining([expect.objectContaining({tipo:"lampada_piantana", modello:"stelo_paralume"})]));
    expect(arredaStanza(r.pianta, id, "fatto", "soggiorno", {stile:"organico"}).aggiunti).toEqual([]);
  });

  it("sul trilocale d'esempio arreda le stanze che sa arredare senza rompere il documento", () => {
    const doc = carica("trilocale.json");
    let p = daPlanimetria(doc);
    let messi = 0;
    for (const l of p.locali) {
      const r = arredaStanza(p, l.id, "fatto");
      p = r.pianta;
      messi += r.aggiunti.length;
    }
    expect(messi).toBeGreaterThan(3);
    expect(validaPlanimetria(aPlanimetria(p, doc)).ok).toBe(true);
  });
});
