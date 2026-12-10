import { expect, it } from "vitest";
import { BufferGeometry, Float32BufferAttribute, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from "three";
import { composizioneCucinaBagno } from "../../../../shared/planimetrie/composizioniCucinaBagno";
import { CostruttoreMesh } from "./costruttore";
import { costruisciComposizione } from "./composizioniCucinaBagno";
import { cuscinoImbottito } from "./divanoLino";
import { costruisciNotteLiving } from "./notteLiving";

function raccogli() {
  const mesh = new Map<string, CostruttoreMesh>();
  return { mesh, materiale: (nome: string) => {
    if (!mesh.has(nome)) mesh.set(nome, new CostruttoreMesh());
    return mesh.get(nome)!;
  } };
}

it.each([0, .73])("la gola del mobile bagno è una cavità accessibile anche dopo la rotazione %s", r => {
  const { mesh, materiale } = raccogli(), l = .78, p = .50, h = .86;
  costruisciComposizione(composizioneCucinaBagno("lavabo", "ciotola_rovere")!, { x: 0, z: 0 }, r, l, p, h, materiale);
  const oggetti = [...mesh].map(([nome, m]) => {
    const g = new BufferGeometry();
    g.setAttribute("position", new Float32BufferAttribute(m.posizioni, 3));
    g.setIndex(m.indici);
    const oggetto = new Mesh(g, new MeshBasicMaterial());
    oggetto.name = nome;
    return oggetto;
  });
  const colpisci = (x: number, y: number) => {
    const z = p;
    const ray = new Raycaster(new Vector3(x * Math.cos(r) - z * Math.sin(r), y, x * Math.sin(r) + z * Math.cos(r)),
      new Vector3(Math.sin(r), 0, -Math.cos(r)));
    return ray.intersectObjects(oggetti, false)[0];
  };
  const altezzaCassetto = (h * (.82 - .043 - .19)) / 2 * .94;
  const quotaGola = h * .19 + altezzaCassetto - .011;
  const fondoGola = colpisci(0, quotaGola), pannello = colpisci(0, h * .19 + altezzaCassetto / 2);
  expect(fondoGola.object.name).toBe("grafite");
  expect(pannello.object.name).toBe("rovere_chiaro");
  expect(fondoGola.distance - pannello.distance).toBeGreaterThan(.012);
  expect(colpisci(l * .47, quotaGola).object.name).toBe("rovere_chiaro");
  for (const oggetto of oggetti) { oggetto.geometry.dispose(); (oggetto.material as MeshBasicMaterial).dispose(); }
});

it("lo schienale appoggia all'indietro, con normali unitarie e triangoli orientati verso l'esterno", () => {
  const m = new CostruttoreMesh();
  cuscinoImbottito(m, [0, 0, 0], 0, [.70, .52, .20]);
  const punti = Array.from({ length: m.posizioni.length / 3 }, (_, i) => m.posizioni.slice(i * 3, i * 3 + 3));
  const mediaZ = (segno: number) => {
    const fascia = punti.filter(p => segno * p[1] > .20);
    return fascia.reduce((s, p) => s + p[2], 0) / fascia.length;
  };
  expect(mediaZ(1)).toBeLessThan(mediaZ(-1) - .02);
  expect(punti.every(([x, y, z]) => Math.abs(x) <= .351 && Math.abs(y) <= .261 && Math.abs(z) <= .101)).toBe(true);
  for (let i = 0; i < m.normali.length; i += 3) expect(Math.hypot(...m.normali.slice(i, i + 3))).toBeCloseTo(1, 5);
  for (let i = 0; i < m.indici.length; i += 3) {
    const ids = m.indici.slice(i, i + 3);
    const [a, b, c] = ids.map(id => new Vector3(...m.posizioni.slice(id * 3, id * 3 + 3) as [number, number, number]));
    const n = new Vector3().subVectors(b, a).cross(new Vector3().subVectors(c, a));
    const media = ids.reduce((s, id) => s.add(new Vector3(...m.normali.slice(id * 3, id * 3 + 3) as [number, number, number])), new Vector3());
    expect(n.dot(media)).toBeGreaterThanOrEqual(-1e-10);
  }
});

it("il piumino scende sui fianchi e al piede e conserva uno spessore chiuso", () => {
  const { mesh, materiale } = raccogli();
  costruisciNotteLiving("letto_matrimoniale", "testiera_doppia", { x: 0, z: 0 }, 0, 1.82, 2.19, .52, materiale);
  const coperta = mesh.get("copriletto")!;
  const punti = Array.from({ length: coperta.posizioni.length / 3 }, (_, i) => coperta.posizioni.slice(i * 3, i * 3 + 3));
  const larg = Math.max(...punti.map(p => p[0]));
  const centro = punti.filter(([x, , z]) => Math.abs(x) < .08 && Math.abs(z - .32) < .08);
  const bordo = punti.filter(([x]) => Math.abs(x) > larg - .001);
  expect(Math.min(...centro.map(p => p[1])) - Math.max(...bordo.map(p => p[1]))).toBeGreaterThan(.10);
  expect(coperta.normali.filter((_, i) => i % 3 === 1).some(y => y < -.9)).toBe(true);
  // Ogni bordo geometrico ha due facce incidenti, anche sul rovescio e sull'orlo.
  const chiave = (i: number) => coperta.posizioni.slice(i * 3, i * 3 + 3).map(v => v.toFixed(7)).join(",");
  const lati = new Map<string, number>();
  for (let i = 0; i < coperta.indici.length; i += 3) {
    const t = coperta.indici.slice(i, i + 3).map(chiave);
    for (let j = 0; j < 3; j++) {
      const k = [t[j], t[(j + 1) % 3]].sort().join("/");
      lati.set(k, (lati.get(k) ?? 0) + 1);
    }
  }
  expect([...lati.values()].every(n => n === 2)).toBe(true);
});
