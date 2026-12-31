import * as T from "three";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";

// Una superficie continua gonfia al centro, increspata e stretta lungo la cucitura.
export function cuscino(tinta: number) {
  const g = new T.SphereGeometry(1, 48, 32),
    p = g.getAttribute("position");
  const profilo = (v: number) => Math.sign(v) * Math.abs(v) ** 0.49;
  for (let i = 0; i < p.count; i++) {
    const x = profilo(p.getX(i)),
      y = profilo(p.getY(i)),
      z = profilo(p.getZ(i));
    const piega =
      0.009 * Math.cos(23 * x + 4 * y) * Math.abs(y) ** 4 + 0.005 * Math.cos(34 * y) * Math.abs(x) ** 5;
    p.setXYZ(i, x * 0.217, y * 0.205 - 0.016 * (1 - x * x) * Math.abs(y) ** 4, z * (0.081 + piega));
  }
  g.computeVertexNormals();
  const mesh = new T.Mesh(
    g,
    new T.MeshPhysicalMaterial({
      color: tinta,
      roughness: 0.93,
      sheen: 0.46,
      sheenColor: new T.Color(tinta).multiplyScalar(1.35),
      sheenRoughness: 0.76,
    }),
  );
  const curva = Array.from({ length: 80 }, (_, i) => {
    const a = (i * Math.PI) / 40,
      x = profilo(Math.cos(a)),
      y = profilo(Math.sin(a));
    return new T.Vector3(x * 0.217, y * 0.205 - 0.016 * (1 - x * x) * Math.abs(y) ** 4, 0);
  });
  mesh.add(
    new T.Mesh(
      new T.TubeGeometry(new T.CatmullRomCurve3(curva, true), 96, 0.0026, 5, true),
      new T.MeshStandardMaterial({ color: new T.Color(tinta).multiplyScalar(0.72), roughness: 0.86 }),
    ),
  );
  mesh.traverse((o) => {
    o.castShadow = o.receiveShadow = true;
  });
  return mesh;
}
export function dettagliCinema(set: T.Group, pianta: PiantaPer3D, locale: string, decora: boolean) {
  const geometria = new T.PlaneGeometry(1, 1, 16, 16),
    pos = geometria.getAttribute("position"),
    rgba = [];
  for (let i = 0; i < pos.count; i++) {
    const r = (2 * pos.getX(i)) ** 4 + (2 * pos.getY(i)) ** 4;
    rgba.push(1, 1, 1, 0.26 * Math.max(0, 1 - r) ** 2);
  }
  geometria.setAttribute("color", new T.Float32BufferAttribute(rgba, 4));
  const ombra = new T.MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    depthWrite: false,
    color: 0x231e1a,
  });
  const elementi = pianta.elementi.filter(
    (e) =>
      e.localeId === locale &&
      /^(divano|poltrona|comodino|pouf|letto_.*|armadio|pianta_vaso)$/.test(e.tipo) &&
      e.larghezza &&
      e.profondita,
  );
  if (!elementi.length) {
    geometria.dispose();
    ombra.dispose();
    return;
  }
  const ombre = new T.InstancedMesh(geometria, ombra, elementi.length);
  const posa = new T.Object3D();
  elementi.forEach((e, i) => {
    const a = -T.MathUtils.degToRad(e.rotazione),
      w = e.larghezza! / 100,
      d = e.profondita! / 100;
    posa.position.set(e.centro.x / 100, 0.006, e.centro.y / 100);
    posa.rotation.set(-Math.PI / 2, a, 0, "YXZ");
    posa.scale.set(w + 0.24, d + 0.24, 1);
    posa.updateMatrix();
    ombre.setMatrixAt(i, posa.matrix);
    if (decora && e.tipo === "divano" && e.modello === "divano-salotto" && w >= 1.9 && d >= 0.8) {
      for (const lato of [-1, 1]) {
        const c = cuscino(lato === 1 ? 0x9b694c : 0xdbccae);
        c.position
          .set(lato * (w * 0.5 - 0.41), 0.59, -d * 0.06)
          .applyAxisAngle(new T.Vector3(0, 1, 0), a)
          .add(posa.position);
        c.rotation.set(-0.19, a - lato * 0.19, lato * 0.13, "YXZ");
        set.add(c);
      }
    }
  });
  set.add(ombre);
}
