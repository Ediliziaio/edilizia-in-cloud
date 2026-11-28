import { expect, it } from "vitest";
import { ARREDI_CATALOGO } from "../../../../shared/planimetrie/catalogoArredi";
import { formeSimbolo, TIPI_CON_FORME } from "../esporta/simboli";
import { contornoTavolinoOrganico } from "../../../../shared/planimetrie/formeLiving";
import { modelloArredo } from "../../../../shared/planimetrie/modelliArredo";
import { costruisciScena, limitiDi } from "./scena";
import type { Mesh3D } from "./tipi";

function scenaArredo(tipo: string, modello: string, rotazione: number, larghezza: number, profondita: number, altezza: number, colore?: string) {
  const centro = { x: 272, y: -195 };
  return costruisciScena({ muri: [], aperture: [], locali: [], elementi: [{ id: "living", tipo, modello, centro, rotazione, larghezza, profondita, altezza, colore }] });
}

function verticiLocali(m: Mesh3D, rotazione: number) {
  const r = rotazione * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return Array.from({ length: m.posizioni.length / 3 }, (_, i) => {
    const x = m.posizioni[i * 3] - 2.72, z = m.posizioni[i * 3 + 2] + 1.95;
    return { x: x * c + z * s, y: -x * s + z * c, h: m.posizioni[i * 3 + 1] };
  });
}

it.each([0, 37, 90, 178])("il tavolino a %s° riproduce il contorno 2D e il piedistallo arretrato", rotazione => {
  expect(modelloArredo("tavolino", "pietra_organico")?.misure?.altezza).toBe(36);
  const scena = scenaArredo("tavolino", "pietra_organico", rotazione, 130, 72, 38);
  const pietra = scena.mesh.find(m => m.materiale === "piano_travertino")!;
  const sostegno = scena.mesh.find(m => m.materiale === "bordo_travertino")!;
  const punti = verticiLocali(pietra, rotazione), profilo = contornoTavolinoOrganico(1.3, .72);
  for (const v of profilo) expect(punti.some(p => Math.hypot(p.x - v.x, p.y - v.y) < 1e-7)).toBe(true);
  expect(profilo.some(p => !profilo.some(v => Math.abs(v.x + p.x) < 1e-4 && Math.abs(v.y + p.y) < 1e-4))).toBe(true);
  expect(verticiLocali(sostegno, rotazione).every(p => Math.abs(p.x) <= .35 && Math.abs(p.y) <= .22)).toBe(true);
  expect(limitiDi([sostegno]).max[1]).toBeCloseTo(limitiDi([pietra]).min[1]);
  expect(scena.limiti.max[1]).toBeCloseTo(.38);
  expect(scena.materiali.piano_travertino.tessitura?.trama).toBe("travertino");
});

it("il tappeto ovale ha un bordo tessile separato e accetta la tinta sul solo campo centrale", () => {
  expect(modelloArredo("tappeto", "ovale_tessuto")).toBeDefined();
  const scena = scenaArredo("tappeto", "ovale_tessuto", 28, 210, 150, 2, "#b58869");
  const bordo = scena.mesh.find(m => m.materiale === "tessuto_divano")!;
  const interno = scena.mesh.find(m => m.materiale === "arredo:tessuto:#b58869")!;
  expect(scena.materiali[interno.materiale].tessitura?.trama).toBe("tessuto");
  const punti = verticiLocali(bordo, 28);
  expect(Math.max(...punti.map(p => p.x))).toBeCloseTo(1.05);
  expect(Math.max(...punti.map(p => p.y))).toBeCloseTo(.75);
  expect(punti.every(p => (p.x / 1.05) ** 2 + (p.y / .75) ** 2 <= 1.00001)).toBe(true);
  expect(Math.max(...verticiLocali(interno, 28).map(p => p.x))).toBeCloseTo(1.05 - .045);
  expect(scena.limiti.max[1]).toBeCloseTo(.02);
});

it("i complementi con altezza assente nei disegni precedenti restano visibili e colorabili", () => {
  const tavolino = scenaArredo("tavolino", "pietra_organico", 0, 118, 72, 0, "#b99570");
  expect(tavolino.materiali["arredo:piano_travertino:#b99570"].tessitura?.trama).toBe("travertino");
  expect(tavolino.limiti.max[1]).toBeGreaterThan(.30);
  expect(scenaArredo("tappeto", "ovale_tessuto", 0, 210, 150, 0).limiti.max[1]).toBeCloseTo(.02);
});

it.each(["tondo_tessuto", "rettangolare_imbottito"])("il pouf %s mantiene il contorno del simbolo tecnico e la quota di catalogo", modello => {
  expect(ARREDI_CATALOGO.some(v => v.tipo === "pouf")).toBe(true);
  expect(TIPI_CON_FORME.has("pouf")).toBe(true);
  const misure = modelloArredo("pouf", modello)!.misure!;
  const { larghezza, profondita, altezza } = misure;
  const scena = scenaArredo("pouf", modello, 38, larghezza, profondita, altezza, "#ad776c");
  const mesh = scena.mesh.find(m => m.materiale === "arredo:tessuto:#ad776c")!;
  expect(scena.materiali[mesh.materiale].tessitura?.trama).toBe("tessuto");
  const punti = verticiLocali(mesh, 38);
  const forme = formeSimbolo("pouf", larghezza, profondita, undefined, modello);
  for (const v of forme[0].punti) expect(punti.some(p => Math.hypot(100 * p.x - v.x, 100 * p.y - v.y) < 1e-5)).toBe(true);
  const angolo = forme[0].punti[Math.floor(forme[0].punti.length / 8)];
  expect(Math.hypot(2 * angolo.x / larghezza, 2 * angolo.y / profondita)).toBeCloseTo(modello === "tondo_tessuto" ? 1 : 2 ** .31);
  expect(limitiDi([mesh]).max[1]).toBeCloseTo(altezza / 100);
  const zoccolo = scena.mesh.find(m => m.materiale === "rovere_chiaro")!;
  expect(zoccolo).toBeDefined();
  expect(limitiDi([zoccolo]).min[1]).toBe(0);
});
