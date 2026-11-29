import { expect, it } from "vitest";
import { aPlanimetria, capovolgi, daPlanimetria, datiVista } from "@/components/planimetrie/editor/adattatore";
import { correggiContornoPavimento } from "@/components/planimetrie/editor/comandi";
import { annulla, esegui, nuovaStoria, ripeti } from "@/components/planimetrie/editor/storia";
import { contestoCalcoliCasa, risultatiCalcoliCasa } from "@/lib/planimetrie/dimensionamentoCasa";
import { areaPoligono } from "../../../shared/planimetrie/geometria";
import { origineMisura, validaPlanimetria } from "../../../shared/planimetrie/modello";
import { contornoRettificato, documentoContornoPavimento } from "../fixtures/contornoPavimento";

it("rettifica solo il pavimento della proposta attiva, conserva rilievo e altre proposte, ricalcola quantità e firma dei calcoli", () => {
  const doc = documentoContornoPavimento(), lid = doc.livelli[0].id;
  doc.livelli[0].proposte[0].dimensionamentoCasa = { schema: 1, fonte: "Fixture sintetica", aggiornatoIl: "2026-11-29",
    firmaModello: contestoCalcoliCasa(doc, lid, "A").firma };
  const prima = structuredClone(doc);
  const p = daPlanimetria(doc, lid, "A"), locali = datiVista(p, doc, "progetto", lid, "A").locali;
  const r = correggiContornoPavimento(p, "zona", contornoRettificato.map(capovolgi), "progetto", locali);
  expect(r.errore).toBeUndefined();
  expect(r.pianta.muri).toBe(p.muri); expect(r.pianta.aperture).toBe(p.aperture); expect(r.pianta.locali).toBe(p.locali);
  const dopo = aPlanimetria(r.pianta, doc, lid, "A", p), prop = dopo.livelli[0].proposte[0];
  expect(prop.locali[0].contorno).toEqual(contornoRettificato);
  expect(areaPoligono(prop.locali[0].contorno)).toBe(90000);
  expect(prop.muri).toEqual(prima.livelli[0].proposte[0].muri);
  expect(prop.aperture).toEqual(prima.livelli[0].proposte[0].aperture);
  expect(prop.pavimentoRadiante).toEqual(prima.livelli[0].proposte[0].pavimentoRadiante);
  expect(prop.locali[1]).toEqual(prima.livelli[0].proposte[0].locali[1]);
  expect(dopo.livelli[0].fatto).toEqual(prima.livelli[0].fatto);
  expect(dopo.livelli[0].proposte[1]).toEqual(prima.livelli[0].proposte[1]);
  expect(dopo.livelli[0].riscontroScala).toEqual({ stato: "da_verificare" });
  expect(origineMisura(prop.locali[0], "contorno")).toBe("stimata");
  expect(contestoCalcoliCasa(dopo, lid, "A").firma).not.toBe(contestoCalcoliCasa(prima, lid, "A").firma);
  expect(risultatiCalcoliCasa(dopo, lid, "A").scaduti).toBe(true);
  expect(datiVista(r.pianta, dopo, "progetto", lid, "A").locali[0].mq).toBe(9);
  const riletto = daPlanimetria(dopo, lid, "A");
  expect(datiVista(riletto, dopo, "progetto", lid, "A").locali[0].contorno).toEqual(contornoRettificato.map(capovolgi));
  expect(validaPlanimetria(dopo).ok).toBe(true);
  expect(doc).toEqual(prima);
});

it("annulla e ripete la correzione come un singolo passo senza cambiare il fatto", () => {
  const doc = documentoContornoPavimento(), lid = doc.livelli[0].id, p = daPlanimetria(doc, lid, "A");
  const locali = datiVista(p, doc, "progetto", lid, "A").locali;
  const nuovo = correggiContornoPavimento(p, "zona", contornoRettificato.map(capovolgi), "progetto", locali).pianta;
  const s = esegui(nuovaStoria(p), nuovo), undo = annulla(s), redo = ripeti(undo);
  expect(undo.presente).toBe(p); expect(redo.presente).toBe(nuovo);
  expect(aPlanimetria(undo.presente, doc, lid, "A", p).livelli[0].proposte[0].locali).toEqual(doc.livelli[0].proposte[0].locali);
  expect(aPlanimetria(redo.presente, doc, lid, "A", p).livelli[0].proposte[0].locali[0].contorno).toEqual(contornoRettificato);
});

it("conserva le coordinate frazionarie dei vertici non modificati nel draft e nel salvataggio", () => {
  const doc = documentoContornoPavimento(), lid = doc.livelli[0].id;
  const locale = doc.livelli[0].proposte[0].locali[0];
  locale.contorno = locale.contorno.map(p => ({ x: p.x + .123456789, y: p.y + .987654321 }));
  doc.livelli[0].proposte[0].locali[1].contorno = doc.livelli[0].proposte[0].locali[1].contorno.map(p => ({ x: p.x + 1, y: p.y }));
  const p = daPlanimetria(doc, lid, "A"), vista = datiVista(p, doc, "progetto", lid, "A").locali;
  const draft = vista[0].contornoPavimento!;
  expect(draft).toEqual(locale.contorno.map(p => ({ x: p.x, y: -p.y })));
  const nuovo = draft.filter((_, i) => i !== 4 && i !== 5);
  const r = correggiContornoPavimento(p, locale.id, nuovo, "progetto", vista.map(l => ({ ...l, contorno: l.contornoPavimento! })));
  expect(r.errore).toBeUndefined();
  const salvato = aPlanimetria(r.pianta, doc, lid, "A", p).livelli[0].proposte[0].locali[0];
  expect(salvato.contorno).toEqual(locale.contorno.filter((_, i) => i !== 4 && i !== 5));
});

it.each([
  [], [{ x: 0, y: 0 }, { x: Infinity, y: 1 }, { x: 0, y: 2 }],
  [{ x: 0, y: 0 }, { x: 1e200, y: 0 }, { x: 1e200, y: 1e200 }, { x: 0, y: 1e200 }],
  [{ x: 0, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }, { x: 300, y: 0 }],
  [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 1 }],
  [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 0 }, { x: 0, y: 100 }],
  [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }],
].map(contorno => ({ contorno })))("rifiuta contorni invalidi o sovrapposti senza mutare lo stato: $contorno", ({ contorno }) => {
  const d = documentoContornoPavimento(), p = daPlanimetria(d, d.livelli[0].id, "A");
  const r = correggiContornoPavimento(p, "zona", contorno.map(capovolgi), "progetto", datiVista(p, d, "progetto", d.livelli[0].id, "A").locali);
  expect(r.errore).toBeTruthy(); expect(r.pianta).toBe(p);
});

it("non abilita la correzione nel fatto o per ID non presente nella proposta", () => {
  const d = documentoContornoPavimento(), p = daPlanimetria(d), locali = datiVista(p, d, "progetto", d.livelli[0].id, "A").locali;
  expect(correggiContornoPavimento(p, "zona", contornoRettificato, "fatto", locali).pianta).toBe(p);
  expect(correggiContornoPavimento(p, "ignoto", contornoRettificato, "progetto", locali).pianta).toBe(p);
});
