import { describe, expect, it } from "vitest";
import { leggiSuperficiLegenda, confrontaSuperficiLegenda } from "@/lib/planimetrie/superficiLegenda";
import { bagnoDaVerificare } from "../fixtures/bagnoDaVerificare";
import { controlliDalDocumento } from "../../../shared/planimetrie/letturaDocumento";
import { validaPlanimetria } from "../../../shared/planimetrie/modello";
import type { PlanText } from "@/lib/preventivi/planReading";

const riga = (text: string, y = 0.22, confidence = 1): PlanText => ({ text, confidence, bbox: [0.115, y, 0.12, 0.01] });
describe("superfici riportate in legenda", () => {
  it("recupera le tre righe lette da Vision sull’Unità 5 con l’incertezza dell’unità", () => {
    const righe = ["Appartamento 140.89 mg","Autorimessa 46.50 mg","Portico 15.60 mg"].map((t,i) => riga(t, 0.217 + i * 0.013));
    expect(leggiSuperficiLegenda(righe)).toMatchObject([
      { nome: "Appartamento", mq: 140.89, unitaIncerta: true },
      { nome: "Autorimessa", mq: 46.5, unitaIncerta: true },
      { nome: "Portico", mq: 15.6, unitaIncerta: true },
    ]);
    expect(leggiSuperficiLegenda(righe)[1].zona).toMatchObject({ x: .115, larghezza: .12 });
  });
  it("scarta quote lineari, unità dubbie isolate, aree nulle e letture poco affidabili", () => {
    expect(leggiSuperficiLegenda([riga("Cucina 50 mg"), riga("Sala 80/210"), riga("Bagno 12 ml"),
      riga("Camera 3,45 mq", 0.8, 0.2), riga("Bagno 0 mq")])).toEqual([]);
  });
  it("registra la superficie distinta con nome univoco e confronta il contorno dopo la riapertura", () => {
    const p = bagnoDaVerificare();
    const locale = p.livelli[0].fatto.locali[0];
    locale.nome = "Bagno 1";
    p.letturaDocumento!.superficiScritteMq = {};
    const aggiornata = confrontaSuperficiLegenda(p, leggiSuperficiLegenda([riga("Bagno 1: 5,42 m²"), riga("Appartamento 140,89 mq")]));
    const riaperta = JSON.parse(JSON.stringify(aggiornata));
    expect(validaPlanimetria(riaperta).ok).toBe(true);
    expect(riaperta.livelli).toEqual(p.livelli);
    expect(riaperta.letturaDocumento.superficiScritteMq).toEqual({[locale.id]: 5.42});
    expect(controlliDalDocumento(riaperta).join(" ")).toContain("5,42");
    expect(riaperta.letturaDocumento.verifiche.at(-1).descrizione).toContain("netta o lorda");
    expect(p.letturaDocumento!.superficiScritteMq).toEqual({});
  });
  it("conserva valori discordanti e impedisce di attribuire una superficie omonima al primo locale", () => {
    const p = bagnoDaVerificare(), locale = p.livelli[0].fatto.locali[0];
    locale.nome = "Bagno";
    p.letturaDocumento!.superficiScritteMq = { [locale.id]: 6 };
    const diverse = confrontaSuperficiLegenda(p, leggiSuperficiLegenda([riga("Bagno 8 mq")]));
    expect(diverse.letturaDocumento!.superficiScritteMq[locale.id]).toBe(6);
    expect(diverse.letturaDocumento!.verifiche!.at(-1)?.riferimento?.oggettoId).toBe(locale.id);
    p.livelli[0].fatto.locali.push({...locale, id: "secondo"});
    const omonime = confrontaSuperficiLegenda(p, leggiSuperficiLegenda([riga("Bagno 8 mq")]));
    expect(omonime.letturaDocumento!.verifiche!.at(-1)?.riferimento).toBeUndefined();
  });
});

it("Foto 3, una riga OCR con SF si converte in metri quadrati e una cifra priva di unità resta esclusa", () => {
  const aree = leggiSuperficiLegenda([riga("BATHROOM 55.49 SF"), riga("BEDROOM 165.89 SF"), riga("Kitchen 37,2")]);
  expect(aree).toHaveLength(2);
  expect(aree[0].mq).toBeCloseTo(55.49 * 0.09290304, 6);
  expect(aree[1]).toMatchObject({ nome: "BEDROOM", unitaIncerta: false });
});

it("associa due righe distinte solo con un nome univoco sopra l’area e conserva la scritta SF", () => {
  const nome = { ...riga("CORRIDOR"), bbox: [.501, .315, .061, .009] as PlanText["bbox"] };
  const area = { ...riga("62.51 SF"), bbox: [.503, .332, .038, .008] as PlanText["bbox"] };
  const [letta] = leggiSuperficiLegenda([nome, area]);
  expect(letta).toMatchObject({ nome: "CORRIDOR", scrittaImperiale: "62.51 SF" });
  expect(letta.mq).toBeCloseTo(5.80737, 4);
  expect(leggiSuperficiLegenda([nome, { ...nome, text: "BEDROOM" }, area])).toEqual([]);
  expect(leggiSuperficiLegenda([nome, { ...area, confidence: .46 }])).toEqual([]);
});

it("Foto 3 reale, associa tutte le superfici lette da Apple Vision locale con i riquadri arrotondati a quattro decimali", () => {
  const righe: Array<[string, number, number, number, number]> = [
    ["BATHROOM",.4805,.1762,.0736,.0149], ["55.49 SF",.4874,.1911,.0437,.0124],
    ["LIVING",.3562,.2104,.0416,.0134], ["ROOM",.3540,.2233,.0437,.0124], ["DINING",.3540,.2382,.0437,.0124],
    ["ROOM",.3563,.2531,.0391,.0124], ["204.28 SF",.3586,.2680,.0483,.0124],
    ["CORRIDOR",.4988,.3125,.0667,.0152], ["62.51 SF",.5011,.3300,.0437,.0124],
    ["ENTRANCE",.4161,.4640,.0667,.0149], ["48.94 SF",.4391,.4814,.0437,.0124],
    ["KITCHEN",.2620,.4886,.0553,.0129], ["77.37 SF",.2644,.5037,.0437,.0124],
    ["PANTRY",.3471,.4888,.0506,.0149], ["12.39 SF",.3494,.5037,.0414,.0124],
    ["BOILER",.5448,.4664,.0483,.0127], ["ROOM",.5494,.4789,.0391,.0149], ["52.45 SF",.5540,.4963,.0414,.0149],
    ["BEDROOM",.7103,.1489,.0621,.0124], ["165.89 SF",.7103,.1638,.0483,.0124],
    ["BEDROOM",.6621,.3970,.0644,.0124], ["158.30 SF",.6621,.4144,.0460,.0124],
  ];
  const aree = leggiSuperficiLegenda(righe.map(([text, ...bbox]) => ({ text, bbox, confidence: 1 })));
  expect(aree.map(a => [a.nome, a.scrittaImperiale])).toEqual([
    ["BATHROOM","55.49 SF"], ["LIVING ROOM DINING ROOM","204.28 SF"], ["CORRIDOR","62.51 SF"],
    ["ENTRANCE","48.94 SF"], ["KITCHEN","77.37 SF"], ["PANTRY","12.39 SF"], ["BOILER ROOM","52.45 SF"],
    ["BEDROOM","165.89 SF"], ["BEDROOM","158.30 SF"],
  ]);
  expect(aree[1].mq).toBeCloseTo(18.9782, 3);
});
