import { expect, it } from "vitest";
import esempio from "../../../shared/planimetrie/esempi/bilocale.json";
import type { Planimetria } from "../../../shared/planimetrie/modello";
import { distanza, areaPoligono } from "../../../shared/planimetrie/geometria";
import { calibraDaRilievo } from "@/lib/planimetrie/calibrazioneTavola";

it("scala il piano e tutte le varianti solo dopo due misure concordanti e conserva l'originale", () => {
  const doc = structuredClone(esempio) as unknown as Planimetria;
  const livello = doc.livelli[0];
  livello.proposte = [{...structuredClone(livello.fatto),id:"A",nome:"Proposta"}];
  const prima = structuredClone(doc);
  const misure = livello.fatto.muri.slice(0,2).map(m => ({ muroId: m.id, distanzaCm: distanza(m.p1,m.p2)*1.1 }));
  const r = calibraDaRilievo(doc, livello.id, misure);
  expect(r.documento).not.toBeNull();
  expect(r.fattore).toBeCloseTo(1.1);
  expect(doc).toEqual(prima);
  const nuovo = r.documento!.livelli[0];
  expect(distanza(nuovo.fatto.muri[0].p1, nuovo.fatto.muri[0].p2)).toBeCloseTo(misure[0].distanzaCm);
  expect(areaPoligono(nuovo.proposte[0].locali[0].contorno)).toBeCloseTo(areaPoligono(livello.proposte[0].locali[0].contorno)*1.21);
  expect(nuovo.riscontroScala).toMatchObject({stato:"confermata",muroId:misure[0].muroId});
});
it("lascia sospesa la calibrazione se la seconda misura indica una deformazione", () => {
  const doc = structuredClone(esempio) as unknown as Planimetria;
  const l = doc.livelli[0], [a,b] = l.fatto.muri;
  const r = calibraDaRilievo(doc,l.id,[{muroId:a.id,distanzaCm:distanza(a.p1,a.p2)},{muroId:b.id,distanzaCm:distanza(b.p1,b.p2)*1.3}]);
  expect(r.documento).toBeNull();
  expect(r.confronti[1].coerente).toBe(false);
  expect(() => calibraDaRilievo(doc,l.id,[{muroId:a.id,distanzaCm:400},{muroId:a.id,distanzaCm:400}])).toThrow(/distinte/);
});
it("conferma una scala già corretta senza degradare le misure o riscrivere le coordinate", () => {
  const doc=structuredClone(esempio) as unknown as Planimetria, l=doc.livelli[0];
  l.fatto.muri[0].origineMisure={lunghezza:"da_documento",spessore:"rilevata"};
  const prima=structuredClone(l.fatto);
  const risultato=calibraDaRilievo(doc,l.id,l.fatto.muri.slice(0,2).map(m=>({muroId:m.id,distanzaCm:distanza(m.p1,m.p2)})));
  expect(risultato.documento!.livelli[0].fatto).toEqual(prima);
  expect(risultato.documento!.livelli[0].riscontroScala?.stato).toBe("confermata");
});
