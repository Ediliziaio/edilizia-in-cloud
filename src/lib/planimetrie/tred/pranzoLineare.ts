import { CostruttoreMesh } from "./costruttore";
import { cuscinoImbottito } from "./divanoLino";
import type { V3 } from "./tipi";

type Centro = { x: number; z: number };
type Materiale = (nome: string) => CostruttoreMesh;

function posa(centro: Centro, r: number) {
  const c = Math.cos(r), s = Math.sin(r);
  return (x: number, y: number, z: number): V3 => [centro.x + x * c - z * s, y, centro.z + x * s + z * c];
}

/** Montante a sezione rettangolare raccordata, rastremato fra due attacchi. */
function montante(mesh: CostruttoreMesh, mondo: ReturnType<typeof posa>, a: V3, b: V3, sotto: number, sopra: number) {
  const anello = ([x, y, z]: V3, lato: number) => {
    const mezzo = lato / 2, raccordo = lato * .19;
    return [[-mezzo + raccordo, -mezzo], [mezzo - raccordo, -mezzo], [mezzo, -mezzo + raccordo],
      [mezzo, mezzo - raccordo], [mezzo - raccordo, mezzo], [-mezzo + raccordo, mezzo],
      [-mezzo, mezzo - raccordo], [-mezzo, -mezzo + raccordo]].map(([dx, dz]) => mondo(x + dx, y, z + dz));
  };
  mesh.anelliOrizzontali([anello(a, sotto), anello(b, sopra)]);
}

/** Il piano di cristallo appoggia su quattro tamponi, sopra un telaio sottile. */
export function costruisciTavoloLineare(centro: Centro, r: number, l: number, p: number, h: number,
  cristallo: boolean, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const mondo = posa(centro, r), struttura = materiale(cristallo ? "laccato" : "legno");
  const lastra = Math.min(cristallo ? .012 : .028, h * .04, l * .06, p * .06);
  const tampone = cristallo ? Math.min(.003, h * .004) : 0;
  const quotaTelaio = h - lastra - tampone, bordo = Math.min(.034, l * .04, p * .06);
  const x = l / 2 - bordo * 1.9, z = p / 2 - bordo * 1.9;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    montante(struttura, mondo, [sx * (x + bordo * .30), 0, sz * (z + bordo * .30)],
      [sx * x, quotaTelaio, sz * z], bordo * .64, bordo);
    if (cristallo) materiale("guarnizione").tubo([mondo(sx * x, quotaTelaio, sz * z),
      mondo(sx * x, quotaTelaio + tampone, sz * z)], bordo * .28, 12);
  }
  const traverso = Math.min(.041, h * .065);
  for (const lato of [-1, 1]) {
    struttura.scatola(centro.x, centro.z, quotaTelaio - traverso, x * 2, bordo * .69, traverso, r, 0, lato * z, 0, .004);
    struttura.scatola(centro.x, centro.z, quotaTelaio - traverso, bordo * .69, z * 2, traverso, r, lato * x, 0, 0, .004);
  }
  materiale(cristallo ? "vetro" : "legno").scatola(centro.x, centro.z, h - lastra,
    l, p, lastra, r, 0, 0, 0, Math.min(.003, lastra * .23));
}

/** Il cuscino poggia sul telaio; lo schienale imbottito inclina di nove gradi. */
export function costruisciSediaLineare(centro: Centro, r: number, l: number, p: number, h: number,
  contemporanea: boolean, materiale: Materiale) {
  if (Math.min(l, p, h) <= 0) return;
  const mondo = posa(centro, r), struttura = materiale(contemporanea ? "laccato" : "legno");
  const stoffa = materiale(contemporanea ? "arredo:tessuto:#a1bef0" : "tessuto");
  const seduta = h * .54, imbottito = Math.min(.061, h * .073), base = seduta - imbottito;
  const g = Math.min(.034, l * .068, p * .068), fusto = Math.min(.024, l * .052);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    montante(struttura, mondo, [sx * l * .423, 0, sz * p * .418],
      [sx * l * .397, base, sz * p * .335], g * .65, g);
  }
  // Cintura sotto la seduta: nessuna traversa a pavimento fra i piedi.
  for (const lato of [-1, 1]) {
    struttura.scatola(centro.x, centro.z, base - g * .86, l * .82, g * .68, g * .86, r, 0, lato * p * .335, 0, .005);
    struttura.scatola(centro.x, centro.z, base - g * .86, g * .68, p * .67, g * .86, r, lato * l * .397, 0, 0, .005);
  }
  struttura.scatola(centro.x, centro.z, base - .009, l, p * .92, .015, r, 0, p * .04, 0, .006);
  cuscinoImbottito(stoffa, mondo(0, seduta - imbottito / 2, p * .046), r, [l * .97, imbottito, p * .90]);
  const fondo = h * .615, alto = h, centroY = (fondo + alto) / 2, centroZ = -p * .365;
  const inclinazione = Math.tan(9 * Math.PI / 180);
  for (const lato of [-1, 1]) montante(struttura, mondo,
    [lato * l * .425, base - g * .4, -p * .31],
    [lato * l * .425, h * .965, centroZ - (h * .965 - centroY) * inclinazione], fusto, fusto * .83);
  const aggiungiSchienale = (mesh: CostruttoreMesh, larg: number, alt: number, prof: number, dz: number) => {
    const cuscino = new CostruttoreMesh();
    cuscinoImbottito(cuscino, [0, 0, 0], 0, [larg, alt, prof], mesh === stoffa);
    const offset = mesh.posizioni.length / 3, c = Math.cos(r), s = Math.sin(r);
    for (let i = 0; i < cuscino.posizioni.length; i += 3) {
      const [x, y, z] = cuscino.posizioni.slice(i, i + 3);
      mesh.posizioni.push(...mondo(x, centroY + y, centroZ + z + dz - y * inclinazione));
      const [nx, ny, nz] = cuscino.normali.slice(i, i + 3), yy = ny + inclinazione * nz;
      const mag = Math.hypot(nx, yy, nz);
      mesh.normali.push((nx * c - nz * s) / mag, yy / mag, (nx * s + nz * c) / mag);
    }
    mesh.indici.push(...cuscino.indici.map(i => i + offset));
    mesh.facce += cuscino.facce;
  };
  aggiungiSchienale(struttura, l * .91, alto - fondo, Math.min(.029, p * .06), -.012);
  aggiungiSchienale(stoffa, l * .855, (alto - fondo) * .91, Math.min(.042, p * .08), .008);
}
