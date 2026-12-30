import { materialiExcel } from "@/lib/planimetrie/materialiExcel";
import { aggiornaVoceStudio } from "@/lib/planimetrie/completaVoceStudio";
import {
  esitoSessione,
  presaInCarico,
} from "@/lib/planimetrie/render/esitoSessione";
import { CATALOGO } from "@/components/planimetrie/editor/catalogo";
import { daPlanimetria } from "@/components/planimetrie/editor/adattatore";
import {
  modificaLocale,
  aggiungiElemento,
  aggiungiApertura,
} from "@/components/planimetrie/editor/comandi";
import { anteprimaDaChatProgetto } from "@/lib/planimetrie/chatProgetto";
import { it, expect } from "vitest";
import {
  aggiungiStanzaDaMisure,
  aggiungiStanza,
} from "@/components/planimetrie/editor/comandi";
import {
  aggiungiLivello,
  aPlanimetria,
  duplicaProposta,
  piantaVuota,
} from "@/components/planimetrie/editor/adattatore";
import {
  validaPlanimetria,
  type Planimetria,
} from "../../../shared/planimetrie/modello";
import { fabbisognoMateriali } from "../../../shared/planimetrie/fabbisogno";
import { configuraPavimento } from "@/lib/planimetrie/fornituraPavimento";
import {
  riscontriPavimenti,
  studioVariante,
  computoStudio,
  importiLavorazioni,
} from "@/lib/planimetrie/studioImmobiliare";
import { lavoriDaPianta, euro } from "@/lib/planimetrie/primaEDopo";
import {
  righeDaLavori,
  totaleRighe,
  itemsPreventivo,
  leggiPrezzoEuro,
} from "@/lib/planimetrie/preventivoDaPianta";
import { misureDalProgetto } from "@/lib/computo/computoDallaPianta";
import {
  pianiDaPlanimetria,
  scenaEdificio,
} from "@/lib/planimetrie/tred/edificio";
import {
  vistaDaPlanimetria,
  esportaDxf,
  esportaSvg,
} from "@/lib/planimetrie/esporta";
import { densitaVista3D } from "@/components/planimetrie/tred/risoluzione";
import { conPrezziProposti } from "@/lib/planimetrie/prezziProposti";

function casa(larghezze: number[], altezza = 500) {
  let pianta = piantaVuota();
  for (const [i, larghezza] of larghezze.entries())
    pianta = aggiungiStanzaDaMisure(pianta, larghezza, altezza, {
      nome: ["Soggiorno", "Camera", "Bagno", "Cucina", "Studio"][i],
      destinazione: (
        ["soggiorno", "camera", "bagno", "cucina", "studio"] as const
      )[i],
      stato: "esistente",
    }).pianta;
  if (larghezze.length === 1 && larghezze[0] === 200)
    pianta = modificaLocale(pianta, pianta.locali[0].id, {
      nome: "Bagno",
      destinazione: "bagno",
    });
  const d = aPlanimetria(pianta);
  const { documento, id } = duplicaProposta(d, d.livelli[0].id);
  const l = documento.livelli[0],
    proposta = l.proposte.find((p) => p.id === id)!;
  proposta.locali[0].finiture = {
    pavimento: "Parquet rovere",
    pavimentoSpecifico: true,
  };
  const posa = studioVariante(documento, id).righe.find((r) => r.pavimento)!;
  expect(posa).toBeDefined();
  return {
    doc: configuraPavimento(documento, id, posa, {
      sfrido: 10,
      materiale: 35,
      posa: 15,
    }),
    id,
    livelloId: l.id,
  };
}
function verifica(doc: Planimetria) {
  const riaperto: Planimetria = JSON.parse(JSON.stringify(doc));
  const esito = validaPlanimetria(riaperto);
  expect(esito.ok, JSON.stringify(esito.ok ? null : esito)).toBe(true);
  for (const l of riaperto.livelli) {
    const vista = vistaDaPlanimetria(riaperto, {
      livelloId: l.id,
      modo: "fatto",
    });
    expect(esportaDxf(vista).dati.length).toBeGreaterThan(200);
    expect(esportaSvg(vista).svg).not.toMatch(/NaN|Infinity/);
  }
  const scena = scenaEdificio(pianiDaPlanimetria(riaperto), {
    vista: "progetto",
    impianti: true,
  });
  expect(scena.mesh.length).toBeGreaterThan(0);
  expect(scena.mesh.every((m) => m.posizioni.every(Number.isFinite))).toBe(
    true,
  );
  return riaperto;
}
it("25 m², prezzo e posa distinti dal disegno alle righe del preventivo", () => {
  const { doc, id, livelloId } = casa([500]);
  const righe = studioVariante(verifica(doc), id).righe.filter(
    (r) => r.pavimento,
  );
  expect(righe.map((r) => r.quantita)).toEqual([25, 27.5]);
  expect(euro(righe[1].quantita! * righe[1].prezzo!.importo)).toBe("962,50 €");
  expect(importiLavorazioni(righe).importo).toBe(1337.5);
  const fonte = {
    planimetriaId: "11223344-2222-4111-8555-123456789012",
    versione: 1,
    varianteId: id,
  };
  const computo = computoStudio(fonte, "Prova", righe, true, false);
  expect(computo.voci.map((v) => v.prezzo)).toEqual(["15", "35"]);
  const misure = misureDalProgetto(doc, {
    id: fonte.planimetriaId,
    titolo: "Prova",
    livelloId,
    propostaId: id,
    versione: 1,
  });
  expect(misure.filter((m) => m.unita === "mq").map((m) => m.quantita)).toEqual(
    [25, 27.5],
  );
  expect(misure.every((m) => !m.prezzo)).toBe(true);
  const proposta = righeDaLavori(lavoriDaPianta(doc, livelloId, id)).filter(
    (r) => ["posa", "fornitura"].includes(r.genere),
  );
  expect(totaleRighe(proposta)).toBe(1337.5);
  expect(
    itemsPreventivo(proposta, 10).map((i) => [
      i.quantity,
      i.unit_price,
      i.item_type,
    ]),
  ).toEqual([
    [25, 15, "labor"],
    [27.5, 35, "product"],
  ]);
  expect(
    fabbisognoMateriali(doc, "progetto:" + id, { sfridoPavimento: 0.2 }).find(
      (r) => r.id === "pavimento_legno",
    )?.quantita,
  ).toBe(27.5);
});
it.each([
  ["A", [500, 400, 200], 55],
  ["B", [600, 500, 300, 600], 100],
  ["C", [700, 500, 300, 400, 300], 220],
  ["D", [200], 10],
] as const)(
  "%s • %s cm • modello e quantità dopo riapertura",
  (scenario, larghezze, mq) => {
    const iniziale = casa([...larghezze]);
    const id = iniziale.id;
    let doc = iniziale.doc;
    const piano = doc.livelli[0];
    let disegno = daPlanimetria(doc, piano.id, id);
    const elementi = {
      A: [
        ["divano", 220, 200],
        ["lavabo", 970, 55],
        ["doccia", 1060, 380],
      ],
      B: [
        ["quadro_elettrico", 55, 60],
        ["presa", 220, 45],
        ["split", 360, 45],
        ["punto_acqua", 1200, 55],
      ],
      C: [
        ["scala_u", 520, 220],
        ["pompa_calore", 830, 90],
        ["inverter", 930, 50],
        ["divano", 185, 260],
      ],
      D: [
        ["lavabo", 60, 55],
        ["doccia", 120, 400],
        ["punto_acqua", 60, 40],
      ],
    } as const;
    for (const [tipo, x, y] of elementi[scenario]) {
      const modello = CATALOGO.find((v) => v.tipo === tipo)!;
      expect(modello, tipo).toBeDefined();
      disegno = aggiungiElemento(
        disegno,
        modello,
        { x, y },
        { stato: "nuovo" },
      ).pianta;
    }
    const muro = disegno.muri.find(
      (m) => m.p1.y === m.p2.y && Math.abs(m.p1.x - m.p2.x) > 190,
    )!;
    disegno = aggiungiApertura(disegno, muro.id, "finestra", 100, {
      stato: "nuovo",
    }).pianta;
    doc = aPlanimetria(disegno, doc, piano.id, id);
    const variante = doc.livelli[0].proposte.find((pr) => pr.id === id)!;
    expect(variante.aperture.some((a) => a.stato === "nuovo")).toBe(true);
    expect(variante.elementi.filter((e) => e.stato === "nuovo")).toHaveLength(
      elementi[scenario].length,
    );
    if (scenario === "C")
      doc = aggiungiLivello(doc, {
        nome: "Primo",
        quota: 320,
        base: "identico",
        daLivelloId: doc.livelli[0].id,
      }).documento;
    const r = verifica(doc);
    const area = r.livelli
      .flatMap((l) => l.fatto.locali)
      .reduce(
        (sum, l) =>
          sum +
          Math.abs(
            l.contorno.reduce((s, p, i) => {
              const q = l.contorno[(i + 1) % l.contorno.length];
              return s + p.x * q.y - q.x * p.y;
            }, 0),
          ) /
            20000,
        0,
      );
    expect(area).toBeCloseTo(mq);
    const studio = studioVariante(r, id);
    expect(studio.righe.length).toBeGreaterThan(0);
    expect(
      studio.righe.some(
        (r) => r.pavimento?.tipo === "fornitura" && r.prezzo?.importo === 35,
      ),
    ).toBe(true);
    const preventivo = righeDaLavori(lavoriDaPianta(r, piano.id, id));
    expect(itemsPreventivo(preventivo, 10).length).toBeGreaterThanOrEqual(3);
  },
);
it("E • due scenari senza modificare la versione approvata", () => {
  const { doc, id } = casa([500]);
  const prima = studioVariante(doc, id).righe.filter((r) => r.pavimento);
  const nuova = configuraPavimento(doc, id, prima[0], {
    sfrido: 8,
    materiale: 26,
    posa: 15,
  });
  expect(
    importiLavorazioni(
      studioVariante(nuova, id).righe.filter((r) => r.pavimento),
    ).importo,
  ).toBeLessThan(1100);
  expect(
    importiLavorazioni(studioVariante(doc, id).righe.filter((r) => r.pavimento))
      .importo,
  ).toBeGreaterThan(1100);
});
it("F • contorno obliquo e riapertura", () => {
  const p = aggiungiStanza(piantaVuota(), [
    { x: 0, y: 0 },
    { x: 430, y: 0 },
    { x: 510, y: 380 },
    { x: 10, y: 440 },
  ]).pianta;
  verifica(aPlanimetria(p));
});
it("G • materiale cambiato, prezzi sospesi, percentuali e input non validi", () => {
  const { doc, id } = casa([500]);
  const p = doc.livelli[0].proposte.find((p) => p.id === id)!;
  p.locali[0].finiture!.pavimento = "Gres";
  const righe = conPrezziProposti(
    studioVariante(doc, id).righe.filter((r) => r.pavimento),
  );
  expect(righe).toHaveLength(2);
  expect(righe.every((r) => !r.prezzo && r.pavimento?.cambiato)).toBe(true);
  p.forniturePavimenti![p.locali[0].id].sfrido = -2;
  expect(validaPlanimetria(doc).ok).toBe(false);
  expect(
    ["35.50", "35,50", "1.235,50", "1e5", "-2", "", "1.200"].map(
      leggiPrezzoEuro,
    ),
  ).toEqual([35.5, 35.5, 1235.5, null, null, null, null]);
});
it("limita il carico dell'anteprima anche su display ad alta densità", () => {
  for (const [w, h] of [
    [1440, 900],
    [390, 844],
    [820, 1180],
    [3840, 2160],
  ]) {
    const d = densitaVista3D(w, h, 3, false);
    expect(w * h * d * d).toBeLessThanOrEqual(1800001);
    expect(densitaVista3D(w, h, 3, true)).toBeLessThanOrEqual(d);
  }
});

it("una modifica del materiale proposta da Silvio segnala il riesame senza toccare l’originale", () => {
  const { doc, id, livelloId } = casa([500]);
  const originale = structuredClone(doc);
  const prova = anteprimaDaChatProgetto(
    doc,
    {
      ambito: "progetto:" + id,
      livelloId,
      localeId: doc.livelli[0].proposte.find((p) => p.id === id)!.locali[0].id,
    },
    { testo: "Marmo", modifiche: [{ tipo: "pavimento", valore: "marmo" }] },
    "Prova il marmo",
  );
  expect(
    prova?.modifiche.some((m) => m.etichetta === "Computo pavimento"),
  ).toBe(true);
  expect(doc).toEqual(originale);
  expect(
    studioVariante(prova!.documento, prova!.ambito.slice(9))
      .righe.filter((r) => r.pavimento)
      .map((r) => r.prezzo),
  ).toEqual([undefined, undefined]);
});

it("G • esito render legato alla sessione e nessun rimborso presunto", () => {
  expect(
    presaInCarico({ success: true, accepted: true, session_id: "q" }, "q"),
  ).toBe(true);
  expect(
    presaInCarico({ success: true, accepted: true, session_id: "altro" }, "q"),
  ).toBe(false);
  expect(presaInCarico(null, "q")).toBe(false);
  expect(presaInCarico({ success: true, session_id: "q" }, "q")).toBe(false);
  for (const status of ["completed", "failed", "cancelled"]) {
    const r = esitoSessione({ status, result_urls: [] });
    expect(r.stato).toBe("fallito");
    expect(r.errore).not.toMatch(/restituito|rimborsato/);
  }
  expect(
    esitoSessione({ status: "completed", result_urls: ["", "/valido.png"] }),
  ).toMatchObject({ stato: "pronto", url: "/valido.png" });
});

it("la posa confermata governa la fornitura e sopravvive al cambio dello sfrido", () => {
  const { doc, id } = casa([500]);
  const r = studioVariante(doc, id).righe.find(
    (r) => r.pavimento?.tipo === "posa",
  )!;
  const confermata = aggiornaVoceStudio(doc, id, "integrazione", r, {
    misura: { quantita: 24, motivo: "Rilievo effettivo" },
  });
  const aggiornato = configuraPavimento(confermata, id, r, {
    sfrido: 12,
    posa: 15,
    materiale: 35,
  });
  const righe = studioVariante(aggiornato, id).righe.filter((r) => r.pavimento);
  expect(righe.map((r) => r.quantita)).toEqual([24, 26.88]);
  const ambito = "progetto:" + id;
  const lista = fabbisognoMateriali(
    aggiornato,
    ambito,
    {},
    { misurePavimenti: riscontriPavimenti(aggiornato, ambito) },
  );
  expect(lista.find((r) => r.id === "pavimento_legno")?.quantita).toBe(26.88);
  expect(righe[0].misuraConfermata?.motivo).toBe("Rilievo effettivo");
  expect(lavoriDaPianta(doc, "inesistente", id).righe).toBe(0);
  expect(lavoriDaPianta(doc, r.livelloId, "inesistente").righe).toBe(0);
});

it("Excel riaperto con quantità numeriche per stanza e senza prezzi", async () => {
  const { doc, id } = casa([500]);
  const righe = fabbisognoMateriali(doc, "progetto:" + id);
  const ExcelJS = (await import("exceljs")).default;
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await materialiExcel(righe, "progetto:" + id));
  expect(libro.worksheets.map((f) => f.name)).toEqual([
    "Materiali",
    "Per stanza",
  ]);
  for (const foglio of libro.worksheets) {
    const parquet = foglio.getColumn(2).values.indexOf("Parquet rovere");
    expect(foglio.getCell(parquet, 3).value).toBe(27.5);
    expect(foglio.getRow(3).values).not.toContain("Prezzo");
  }
});

it("considera da quotare un prezzo che non corrisponde all’unità della voce", () => {
  const {doc,id} = casa([500]);
  const r = studioVariante(doc,id).righe.find(v => v.pavimento && v.prezzo)!;
  expect(importiLavorazioni([{...r, prezzo: {...r.prezzo!, unita: "m"}}]))
    .toEqual({ importo: null, daQuotare: 1, daMisurare: 0 });
});

it("riapre il computo Excel numerico ed esclude le colonne riservate senza permessi", async () => {
  const {doc,id}=casa([500]);
  const {preparaComputoPlanimetria}=await import("@/lib/planimetrie/computoPlanimetriaExport");
  const {computoExcel}=await import("@/lib/planimetrie/computoExcel");
  const ExcelJS=(await import("exceljs")).default;
  for (const includiPrezzi of [true,false]) {
    const dati=preparaComputoPlanimetria(doc,{varianteId:id, versione:2, includiPrezzi});
    const libro=new ExcelJS.Workbook();
    await libro.xlsx.load((await computoExcel(dati)).buffer);
    expect(libro.worksheets.map(s=>s.name)).toEqual(["Riepilogo","Computo","Ambienti","Verifiche","Per ambiente"]);
    const riepilogo = libro.getWorksheet("Per ambiente")!;
    expect(riepilogo.columnCount).toBe(includiPrezzi ? 8 : 6);
    // Posa, fornitura e battiscopa ancora da quotare.
    expect(riepilogo.getCell("E4").value).toBe(3);
    if (includiPrezzi) expect(riepilogo.getCell("G4").value).toBe(1);
    if (includiPrezzi) expect(riepilogo.getCell("H4").value).toBe(1337.5);
    const foglio=libro.getWorksheet("Computo")!;
    expect(foglio.columnCount).toBe(includiPrezzi?16:12);
    expect(foglio.getColumn(8).values).toContain(27.5);
    expect(libro.getWorksheet("Ambienti")!.getCell("D4").value).toBe(25);
    if(includiPrezzi) {
      expect(foglio.getColumn(14).values).toContain(962.5);
      expect(libro.worksheets[0].getColumn(5).values).toContain(1337.5);
    } else {
      expect(libro.worksheets[0].columnCount).toBe(3);
      expect(JSON.stringify(libro.worksheets.map(w=>w.getSheetValues()))).not.toContain("962.5");
    }
  }
});

it("distingue il contorno inserito dalle altezze e dagli spessori iniziali anche dopo riapertura",async()=>{
  const {stanzaGuidataDaLati,rinominaStanza}=await import("@/components/planimetrie/editor/comandi");
  const {origineMisura}=await import("../../../shared/planimetrie/modello");
  const {id,pianta}=stanzaGuidataDaLati(piantaVuota(),500,500,{nome:"Sala",destinazione:"soggiorno"});
  const d=aPlanimetria(pianta);
  const conMateriale=rinominaStanza(pianta,id,pianta.locali[0],{finiture:{pavimento:"Parquet rovere",pavimentoSpecifico:true}},"progetto");
  const variante=aPlanimetria(conMateriale,d,undefined,undefined,pianta);
  verifica(variante);
  const primoSalvataggio = aPlanimetria(conMateriale,undefined,undefined,undefined,piantaVuota());
  expect(origineMisura(primoSalvataggio.livelli[0].proposte[0].locali[0],"contorno")).toBe("rilevata");
  expect(studioVariante(primoSalvataggio,primoSalvataggio.livelli[0].proposte[0].id).scalaIncerta).toBe(false);
  const riletta=daPlanimetria(variante);
  const livello=aPlanimetria(riletta,variante).livelli[0];
  expect(livello.fatto.locali[0].finiture?.pavimento).toBeUndefined();
  expect(livello.proposte[0].locali[0].finiture?.pavimento).toBe("Parquet rovere");
  for(const stato of [livello.fatto,livello.proposte[0]]) {
    expect(origineMisura(stato.locali[0],"contorno")).toBe("rilevata");
    expect(origineMisura(stato.locali[0],"altezza")).toBe("stimata");
    expect(stato.muri.every(m=>m.funzioneDaVerificare && origineMisura(m,"spessore")==="stimata")).toBe(true);
  }
});

it("se manca la variante scelta sul piano, la vista 2D usa lo stato di fatto come il 3D",()=>{
  const {doc,livelloId}=casa([500]);
  const fatto=vistaDaPlanimetria(doc,{livelloId,modo:"fatto"});
  const vista=vistaDaPlanimetria(doc,{livelloId,modo:"progetto",propostaId:"assente"});
  expect(vista).toEqual(fatto);
});

import { offertaVariante } from "@/lib/planimetrie/offertaVariante";
it("due bagni su piani diversi, importi e righe senza duplicazioni",()=>{
  const {doc,id,livelloId} = casa([200]);
  const secondo = casa([200],300).doc.livelli[0];
  secondo.id="primo";
  secondo.nome="Piano primo";
  secondo.proposte[0].id=id;
  doc.livelli.push(secondo);
  const voci = studioVariante(doc,id).righe.filter(v=>v.pavimento);
  const nomi = new Map<string,string>();
  const bagno = doc.livelli[0].proposte[0].locali[0].id;
  const stanza = offertaVariante(voci,{livelloId,localeId:bagno},nomi);
  const piano = offertaVariante(voci,{livelloId:"primo"},nomi);
  const tutto = offertaVariante(voci,{},nomi);
  expect(stanza.totale).toBe(535);
  expect(piano.totale).toBe(321);
  expect(tutto.totale).toBe(856);
  expect(tutto.totale).toBe(importiLavorazioni(voci).importo);
  expect(stanza.fuori).toBe(2);
  expect(offertaVariante(voci,{livelloId,localeId:"inesistente"},nomi).righe).toHaveLength(0);
  const r=voci[0];
  const parziale=offertaVariante([r,r,{...r,id:"x",aParte:true},{...r,id:"z",riscontroScaduto:true},
    {...r,id:"n",quantita:null},{...r,id:"nuovo",prezzo:undefined}],{},nomi);
  const fine=offertaVariante([{...r,quantita:100,prezzo:{...r.prezzo!,importo:12.345}}],{},nomi);
  expect(fine.arrotondamento).toBe(0.5);
  const decimali = offertaVariante([{...r,quantita:10,prezzo:{...r.prezzo!,importo:1.005}}],{},nomi);
  expect(decimali.totale).toBe(10.1);
  expect(decimali.arrotondamento).toBe(0.05);
  expect(parziale.mancanti).toBe(1);
  expect(parziale.escluse).toHaveLength(4);
  expect(parziale.righe).toHaveLength(2);
});

import { avvioStanza } from "@/lib/planimetrie/avvioStanza";
it("mantiene il rilievo iniziale e confronta tre finiture senza tariffe fittizie",()=>{
  const doc=verifica(avvioStanza(250,400,"Bagno","bagno",["rovere","gres_legno","cemento"],10));
  const l=doc.livelli[0];
  expect(l.fatto.locali[0].finiture?.pavimento).toBeUndefined();
  expect(new Set(l.proposte.map(p=>p.locali[0].finiture?.pavimento)).size).toBe(3);
  for(const p of l.proposte){
    expect(p.locali[0].contorno).toEqual(l.fatto.locali[0].contorno);
    const righe=studioVariante(doc,p.id).righe.filter(r=>r.pavimento);
    expect(righe.map(r=>r.quantita)).toEqual([10,11]);
    expect(righe.every(r=>!r.prezzo)).toBe(true);
    expect(scenaEdificio(pianiDaPlanimetria(doc,p.id),{vista:"progetto",impianti:true}).mesh.length).toBeGreaterThan(0);
  }
  expect(()=>avvioStanza(200,300,"Bagno","bagno",["rovere","rovere"],0)).toThrow();
  expect(()=>avvioStanza(200,300,"Bagno","bagno",["rovere"],101)).toThrow();
});
