import { dettagliCinema } from "./dettagliCinema";
import * as T from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";
import type { finestraPerLuce } from "./aspetto";

/** Modelli di scena per il tour illustrativo. La geometria CAD resta indipendente. */
export function naturaMorta() {
  const gruppo = new T.Group();
  const vaso = new T.MeshPhysicalMaterial({ color: 0xc3ac91, roughness: 0.54, clearcoat: 0.22 });
  const profilo = [
    [0.001, 0],
    [0.045, 0],
    [0.051, 0.004],
    [0.061, 0.024],
    [0.063, 0.06],
    [0.055, 0.084],
    [0.034, 0.105],
    [0.023, 0.112],
    [0.022, 0.134],
    [0.023, 0.137],
    [0.019, 0.137],
    [0.018, 0.12],
    [0.014, 0.08],
    [0.001, 0.08],
  ];
  const ceramica = new T.Mesh(
    new T.LatheGeometry(
      profilo.map(([x, y]) => new T.Vector2(x, y)),
      48,
    ),
    vaso,
  );
  gruppo.add(ceramica);
  const ramo = new T.MeshStandardMaterial({ color: 0x584d32, roughness: 0.92 });
  const foglia = new T.PlaneGeometry(2, 1, 4, 10);
  const punti = foglia.getAttribute("position"), tinte = [];
  for (let i = 0; i < punti.count; i++) {
    const x = punti.getX(i), t = punti.getY(i) + .5;
    const ala = Math.sin(Math.PI * t) ** .72;
    punti.setXYZ(i, x * ala, t, .28 * Math.abs(x) * ala - .52 * t * t);
    const luce = .68 + .27 * t + (x === 0 ? .19 : 0);
    tinte.push(luce, luce, luce * .9);
  }
  foglia.setAttribute("color", new T.Float32BufferAttribute(tinte, 3));
  foglia.computeVertexNormals();
  const verdi = new T.MeshStandardMaterial({ roughness: 0.72, side: T.DoubleSide, vertexColors: true });
  const foglie = new T.InstancedMesh(foglia, verdi, 40);
  const posa = new T.Object3D();
  for (let i = 0; i < 5; i++) {
    const a = i * 2.39996,
      d = 0.048 + 0.019 * i;
    const curva = new T.CatmullRomCurve3([
      new T.Vector3(0, 0.09, 0),
      new T.Vector3(0, 0.137, 0),
      new T.Vector3(d * 0.48 * Math.cos(a), 0.218, d * 0.48 * Math.sin(a)),
      new T.Vector3(d * Math.cos(a), 0.34 - i * 0.019, d * Math.sin(a)),
    ]);
    gruppo.add(new T.Mesh(new T.TubeGeometry(curva, 12, 0.0016, 5, false), ramo));
    for (let k = 0; k < 8; k++) {
      const t = 0.42 + k * 0.08,
        theta = a + (k % 2 ? 1 : -1) * 1.3;
      const dir = new T.Vector3(Math.cos(theta), 0.25 + 0.8 * t, Math.sin(theta)).normalize();
      posa.position.copy(curva.getPoint(t));
      posa.scale.set(0.011, 0.052 - 0.014 * t, 0.014);
      posa.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), dir);
      posa.rotateY(theta + .4 * Math.sin(k));
      posa.updateMatrix();
      foglie.setMatrixAt(i * 8 + k, posa.matrix);
      foglie.setColorAt(i * 8 + k, new T.Color().setHSL(0.23 + 0.015 * i, 0.22, 0.21 + 0.014 * k));
    }
  }
  gruppo.add(foglie);
  const carta = new T.MeshStandardMaterial({ color: 0xe9dfca });
  for (let i = 0; i < 2; i++) {
    const libro = new T.Group();
    libro.position.set(0.19, 0.012 + i * 0.024, 0.012);
    libro.rotation.y = i ? 0.15 : -0.08;
    libro.scale.set(i ? 0.91 : 1, 1, i ? 0.94 : 1);
    const copertina = new T.MeshStandardMaterial({ color: i ? 0x677768 : 0x974f39 });
    libro.add(new T.Mesh(new T.BoxGeometry(0.145, 0.02, 0.203), carta));
    for (const y of [-0.011, 0.011]) {
      const m = new T.Mesh(new T.BoxGeometry(0.15, 0.002, 0.21), copertina);
      m.position.y = y;
      libro.add(m);
    }
    const dorso = new T.Mesh(new T.BoxGeometry(0.004, 0.023, 0.21), copertina);
    dorso.position.x = -0.073;
    libro.add(dorso);
    gruppo.add(libro);
  }
  gruppo.traverse((o) => {
    if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true;
  });
  return gruppo;
}

export function preparaSet(
  scena: T.Scene,
  gruppo: T.Group,
  pianta: PiantaPer3D,
  locale: string,
  sole: T.DirectionalLight,
  vano: ReturnType<typeof finestraPerLuce>,
  decora: boolean,
) {
  const set = new T.Group();
  dettagliCinema(set,pianta,locale,decora);
  if(vano && sole.intensity>1){
    const luce=new T.HemisphereLight(0xfff5e5,0xd7b999, Math.min(.34,vano.larghezza*vano.altezza*.12));
    set.add(luce);
  }
  let specchio: Reflector | undefined;
  for (const e of pianta.elementi) {
    if (e.localeId !== locale || (e.tipo !== "specchio_parete" && e.tipo !== "tavolino")) continue;
    const angolo = -T.MathUtils.degToRad(e.rotazione);
    const centro = new T.Vector3(e.centro.x / 100, 0, e.centro.y / 100);
    const bounds = new T.Box3(),
      v = new T.Vector3();
    for (const m of gruppo.children) {
      if (!(m instanceof T.Mesh) || m.userData.riferimento !== e.id) continue;
      if (e.tipo === "specchio_parete" && m.userData.materiale !== "specchio") continue;
      const punti = m.geometry.getAttribute("position");
      for (let i = 0; i < punti.count; i++) {
        v.fromBufferAttribute(punti, i).sub(centro).applyAxisAngle(up, -angolo);
        bounds.expandByPoint(v);
      }
    }
    if (bounds.isEmpty()) continue;
    const misura = bounds.getSize(new T.Vector3());
    if (e.tipo === "specchio_parete" && !specchio && Math.min(misura.x, misura.y) > 0.06) {
      // Un solo passaggio riflesso, senza ricorsione fra specchi opposti.
      specchio = new Reflector(new T.PlaneGeometry(misura.x - 0.018, misura.y - 0.018), {
        textureWidth: 768,
        textureHeight: 768,
        color: 0xf4f7f8,
        clipBias: 0.003,
        multisample: 0,
      });
      specchio.rotation.y = angolo;
      specchio.position
        .copy(bounds.getCenter(v).setZ(bounds.max.z + 0.001))
        .applyAxisAngle(up, angolo)
        .add(centro);
      set.add(specchio);
    } else if (
      e.tipo === "tavolino" &&
      decora &&
      misura.x >= 0.65 &&
      misura.z >= 0.39 &&
      ["pietra_organico", "marmo_tondo", "tavolino-intarsio"].includes(e.modello ?? "")
    ) {
      const composizione = naturaMorta();
      composizione.rotation.y = angolo;
      composizione.position
        .set(-0.11, bounds.max.y + 0.001, 0)
        .applyAxisAngle(up, angolo)
        .add(centro);
      set.add(composizione);
    }
  }
  // Campionamento lungo il raggio. I solidi opachi nascondono gli strati retrostanti.
  if (vano && sole.intensity > 1) {
    const luce = sole.target.position.clone().sub(sole.position).normalize();
    const normale = new T.Vector3(vano.fuori[0], 0, vano.fuori[1]);
    const incidenza = -luce.dot(normale);
    if (incidenza > 0.26 && luce.y < -0.06) {
      const g = new T.PlaneGeometry(vano.larghezza * 0.91, vano.altezza * 0.92, 12, 12);
      const uv = g.getAttribute("uv"),
        colori = [];
      for (let i = 0; i < uv.count; i++) {
        const d = Math.max(Math.abs(uv.getX(i) - 0.5), Math.abs(uv.getY(i) - 0.5));
        colori.push(1, 1, 1, 1 - T.MathUtils.smoothstep(d, 0.27, 0.5));
      }
      g.setAttribute("color", new T.Float32BufferAttribute(colori, 4));
      const m = new T.MeshBasicMaterial({
        color: sole.color,
        transparent: true,
        opacity: 0.0018 * incidenza,
        depthWrite: false,
        side: T.DoubleSide,
        vertexColors: true,
        blending: T.AdditiveBlending,
      });
      m.forceSinglePass = true;
      const fasci = new T.InstancedMesh(g, m, 32);
      const posa = new T.Object3D();
      posa.quaternion.setFromUnitVectors(new T.Vector3(0, 0, 1), normale);
      const lunghezza = Math.min(3.2, (vano.altezza + vano.davanzale) / -luce.y);
      for (let i = 0; i < 32; i++) {
        posa.position.set(...vano.centro).addScaledVector(luce, ((i + 0.5) * lunghezza) / 32);
        posa.updateMatrix();
        fasci.setMatrixAt(i, posa.matrix);
        fasci.setColorAt(i, new T.Color().setScalar((1 - i / 32) ** 2));
      }
      set.add(fasci);
    }
  }
  scena.add(set);
  return () => {
    set.removeFromParent();
    set.traverse((o) => {
      if (!(o instanceof T.Mesh)) return;
      o.geometry.dispose();
      if (o instanceof Reflector) o.dispose();
      else {
        o.material.dispose();
        if (o instanceof T.InstancedMesh) o.dispose();
      }
    });
  };
}
const up = new T.Vector3(0, 1, 0);

/** Ciuffi fuori dal perimetro del fabbricato, in un'unica geometria. */
export function erbaAlVento(scena: T.Scene, limiti: { min: number[]; max: number[] }) {
  const { min, max } = limiti;
  const lato = max[0] - min[0],
    fondo = max[2] - min[2];
  if (min[1] < -0.1 || Math.max(lato, fondo) > 50) return;
  const vertici: number[] = [],
    colori: number[] = [],
    fasi: number[] = [];
  let seme = 317;
  const caso = () => (seme = (seme * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 1050; i++) {
    const d = 0.95 + caso() * 2.2;
    const x = i % 2 ? min[0] + caso() * lato : i % 4 === 0 ? min[0] - d : max[0] + d;
    const z = i % 2 ? (i % 4 === 1 ? min[2] - d : max[2] + d) : min[2] + caso() * fondo;
    for (let k = 0; k < 8; k++) {
      const t = caso() * Math.PI * 2,
        a = Math.cos(t),
        b = Math.sin(t);
      const px = x + 0.08 * a,
        pz = z + 0.08 * b;
      const h = 0.05 + caso() * 0.115;
      vertici.push(
        px - b * 0.008,
        -0.006,
        pz + a * 0.008,
        px + b * 0.008,
        -0.006,
        pz - a * 0.008,
        px + a * 0.055,
        h,
        pz + b * 0.055,
      );
      colori.push(
        0.055,
        0.105,
        0.021,
        0.055,
        0.105,
        0.021,
        0.18 + caso() * 0.13,
        0.28 + caso() * 0.15,
        0.063,
      );
      fasi.push(px * 1.35 + pz * 0.75);
    }
  }
  const geo = new T.BufferGeometry();
  const pos = new T.Float32BufferAttribute(vertici, 3);
  geo.setAttribute("position", pos);
  geo.setAttribute("color", new T.Float32BufferAttribute(colori, 3));
  geo.computeVertexNormals();
  const mat = new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: 0.93, emissive: 0x304319, transparent: true, opacity: .63, depthWrite: false });
  const m = new T.Mesh(geo, mat);
  m.receiveShadow = true;
  m.renderOrder = -3;
  scena.add(m);
  return {
    aggiorna(t: number) {
      for (let i = 0; i < fasi.length; i++)
        pos.setX(3 * i + 2, vertici[9 * i + 6] + 0.022 * Math.sin(fasi[i] + t * 2 * Math.PI));
      pos.needsUpdate = true;
    },
    libera() {
      m.removeFromParent();
      geo.dispose();
      mat.dispose();
    },
  };
}
