import { battiscopaEffettivo, segmentiBattiscopa, type MaterialeBattiscopa } from "../../../../shared/planimetrie/battiscopa.ts";
import { CostruttoreMesh } from "./costruttore";
import type { AperturaPer3D, LocalePer3D, Mesh3D, MuroPer3D } from "./tipi";

const SUPERFICI: Record<MaterialeBattiscopa, string> = {
  laccato_bianco: "battiscopa", rovere: "rovere_chiaro", gres: "pavimento_gres", pietra: "bordo_travertino",
};

export function battiscopaLocale(locale: LocalePer3D, muri: MuroPer3D[], aperture: AperturaPer3D[]): Mesh3D[] {
  const profilo = battiscopaEffettivo(locale);
  if (!profilo) return [];
  const tratti = segmentiBattiscopa(locale, muri.map(m => ({ id: m.id, p1: m.a, p2: m.b, spessore: m.spessore })),
    aperture.map(a => ({ muroId: a.muroId, offset: a.posizione - a.larghezza / 2, larghezza: a.larghezza, davanzale: a.davanzale })));
  const mesh = new CostruttoreMesh();
  const fuga = new CostruttoreMesh();
  for (const { a, b, normale } of tratti) {
    const dx = b.x - a.x, dz = b.y - a.y;
    // Lo strato visibile segue la stessa faccia interna usata dai materiali di parete.
    const aFilo = profilo.posa === "filomuro";
    const finituraCm = locale.finiture?.rivestimento ? .4 : locale.finiture?.pareti ? .2 : 0;
    const facciaCm = finituraCm + .06;
    const asse = aFilo ? 2 * facciaCm - profilo.spessore : profilo.spessore;
    const lunghezza = Math.hypot(dx, dz) / 100, angolo = Math.atan2(dz, dx);
    if (aFilo) {
      const fugaCm = facciaCm - .02;
      fuga.scatola((a.x + b.x + 2 * normale.x * fugaCm) / 200, (a.y + b.y + 2 * normale.y * fugaCm) / 200,
        profilo.altezza / 100, lunghezza, .0006, .004, angolo);
    }
    mesh.scatola((a.x + b.x + normale.x * asse) / 200, (a.y + b.y + normale.y * asse) / 200, 0,
      lunghezza, profilo.spessore / 100, profilo.altezza / 100, angolo, 0, 0, 0, aFilo ? 0 : .002);
  }
  const risultato = mesh.vuoto() ? [] : [mesh.mesh({ id: `battiscopa:${locale.id}`, nome: `Battiscopa ${locale.nome}`, genere: "nodo",
    materiale: SUPERFICI[profilo.materiale], riferimento: locale.id, stratoEsploso: "pareti" as const })];
  if (!fuga.vuoto()) risultato.push(fuga.mesh({ id: `battiscopa:fuga:${locale.id}`, nome: "Fuga superiore battiscopa", genere: "nodo", materiale: "grafite", riferimento: locale.id, stratoEsploso: "pareti" }));
  return risultato;
}
