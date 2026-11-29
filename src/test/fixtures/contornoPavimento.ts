import { nuovaPlanimetria, type Locale } from "../../../shared/planimetrie/modello";

export const contornoRettificato = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 0, y: 300 }];
export function documentoContornoPavimento() {
  const d = nuovaPlanimetria();
  const l = d.livelli[0];
  l.riscontroScala = { stato: "da_verificare" };
  const locale: Locale = { id: "zona", nome: "Soggiorno", destinazione: "soggiorno", altezza: 270, origine: "stimata",
    contorno: [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 300 }, { x: 200, y: 300 },
      { x: 200, y: 250 }, { x: 100, y: 250 }, { x: 100, y: 300 }, { x: 0, y: 300 }] };
  l.fatto.locali = [locale, { ...locale, id: "vicina", nome: "Camera", destinazione: "camera",
    contorno: [{ x: 300, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 300 }, { x: 300, y: 300 }] }];
  l.fatto.muri = [{ id: "m", p1: { x: 0, y: 0 }, p2: { x: 300, y: 0 }, altezza: 270,
    spessore: 10, tipo: "esterno", stato: "esistente", origine: "stimata" }];
  l.fatto.aperture = [{ id: "porta", muroId: "m", tipo: "porta", larghezza: 80, altezza: 210,
    offset: 30, davanzale: 0, manovra: "battente", stato: "esistente", origine: "stimata" }];
  l.proposte = ["A", "B"].map(id => ({ ...structuredClone(l.fatto), id, nome: "Proposta " + id,
    pavimentoRadiante: [{ localeId: locale.id, passoCm: 15, superficieEsclusaMq: 0, escludiArrediFissi: true }] }));
  return d;
}
