import { contornoPouf, contornoTavolinoOrganico } from "../../../../shared/planimetrie/formeLiving";
import type { Punto } from "../../../../shared/planimetrie/modello";
import type { CostruttoreMesh } from "./costruttore";
import type { V3 } from "./tipi";

type Centro = { x: number; z: number };
type Materiale = (nome: string) => CostruttoreMesh;

const ellisse = Array.from({ length: 64 }, (_, i) => {
  const angolo = i * 2 * Math.PI / 64;
  return { x: .5 * Math.cos(angolo), y: .5 * Math.sin(angolo) };
});
const ciottolo = contornoTavolinoOrganico(1, 1);

function anello(sagoma: Punto[], centro: Centro, r: number, l: number, p: number, quota: number): V3[] {
  const c = Math.cos(r), s = Math.sin(r);
  return sagoma.map(({ x, y }) => [centro.x + x * l * c - y * p * s, quota, centro.z + x * l * s + y * p * c]);
}

export function costruisciTavolinoOrganico(centro: Centro, r: number, l: number, p: number, h: number, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const lastra = Math.min(.055, h * .19);
  const raccordo = Math.min(.012, lastra * .33, l * .035, p * .035);
  const pietra = materiale("piano_travertino");
  const quote = [
    [h - lastra, raccordo], [h - lastra + raccordo * .29, raccordo * .29],
    [h - lastra + raccordo, 0], [h - raccordo, 0],
    [h - raccordo * .29, raccordo * .29], [h, raccordo],
  ];
  pietra.anelliOrizzontali(quote.map(([quota, inset]) => anello(ciottolo, centro, r, l - 2 * inset, p - 2 * inset, quota)));
  const base = materiale("bordo_travertino");
  const piede = (fattore: number, quota: number) => anello(ellisse, centro, r, l * .52 * fattore, p * .58 * fattore, quota);
  base.anelliOrizzontali([piede(.95, 0), piede(1, raccordo), piede(.90, h - lastra - raccordo), piede(.89, h - lastra)]);
}

export function costruisciTappetoOvale(centro: Centro, r: number, l: number, p: number, h: number, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const bordo = Math.min(.045, l * .08, p * .08);
  const sopra = Math.min(.002, h * .10);
  const contorno = (riduzione: number, quota: number) => anello(ellisse, centro, r, l - 2 * riduzione, p - 2 * riduzione, quota);
  const esterno = contorno(0, h * .55), orlo = contorno(Math.min(sopra, bordo * .2), h - sopra);
  const interno = contorno(bordo, h);
  const bordoTessile = materiale("tessuto_divano");
  bordoTessile.anelliOrizzontali([contorno(0, 0), esterno, orlo, interno], false);
  bordoTessile.poligono(contorno(0, 0), [0, -1, 0]);
  materiale("tessuto").poligono(interno, [0, 1, 0]);
}

export function costruisciPouf(centro: Centro, r: number, l: number, p: number, h: number, rettangolare: boolean, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const sagoma = contornoPouf(1, 1, rettangolare);
  const sezione = (quota: number, fattore: number) => anello(sagoma, centro, r, l * fattore, p * fattore, h * quota);
  materiale("rovere_chiaro").anelliOrizzontali([sezione(0, .78), sezione(.065, .78)]);
  const tessuto = materiale("tessuto");
  tessuto.anelliOrizzontali([
    sezione(.064, .87), sezione(.082, .931), sezione(.13, .969),
    sezione(.27, .995), sezione(.68, 1), sezione(.84, .978),
    sezione(.91, .92), sezione(.968, .76), sezione(.994, .43), sezione(1, .22),
  ]);
  const cucitura = sezione(.91, .92);
  tessuto.tubo([...cucitura, cucitura[0]], Math.min(.0035, h * .009, l * .008, p * .008), 8);
}
