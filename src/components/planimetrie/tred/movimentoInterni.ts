import * as THREE from "three";
import { apertureDelLocale, type PiantaPer3D, type Vista3D } from "@/lib/planimetrie/tred";

/** Il gruppo è privato del filmato. Ogni posa deriva dallo stato iniziale, anche dopo un salto nel tempo. */
export function movimentoInterni(gruppo: THREE.Group, pianta: PiantaPer3D, locale: string, vista: Vista3D) {
  const oggetti = gruppo.children.filter((o): o is THREE.Mesh => o instanceof THREE.Mesh);
  const pose: ((tempo: number) => void)[] = [];
  const vani = apertureDelLocale(pianta, locale, vista);
  const mobili = oggetti.filter(o => o.userData.id?.startsWith("elemento:")).map(o => new THREE.Box3().setFromObject(o));
  for (const vano of vani) {
    const a = pianta.aperture.find(v => v.id === vano.id);
    if (!a || a.tipo !== "porta" || a.fisso || a.scorrevole || (a.ante ?? 1) !== 1 || !a.latoApertura) continue;
    const muro = pianta.muri.find(m => m.id === a.muroId);
    if (!muro) continue;
    const parti = oggetti.filter(o => o.userData.id === "ante-porta:" + a.id || o.userData.id === "ferramenta-porta:" + a.id);
    if (!parti.length) continue;
    const asse = new THREE.Vector3(muro.b.x - muro.a.x, 0, muro.b.y - muro.a.y).normalize();
    const lato = a.cardineP2 ? -1 : 1;
    const perno = new THREE.Vector3(muro.a.x / 100, 0, muro.a.y / 100)
      .addScaledVector(asse, a.posizione / 100 - lato * (a.larghezza / 200 - .0375));
    const angolo = lato * (a.latoApertura === "sinistra" ? 1 : -1) * Math.PI * .34;
    // Evita di animare il battente attraverso mobili e sanitari.
    const ingombro = new THREE.Box3();
    const su = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i <= 12; i++) {
      ingombro.expandByPoint(perno.clone().addScaledVector(asse, lato * (a.larghezza / 100 - .075))
        .sub(perno).applyAxisAngle(su, angolo * i / 12).add(perno));
    }
    ingombro.expandByPoint(perno);
    ingombro.min.y = .04;
    ingombro.max.y = a.altezza / 100;
    if (mobili.some(b => b.intersectsBox(ingombro))) continue;
    pose.push(t => {
      const u = Math.min(1, Math.max(0, (t - .08) / .76));
      const rotazione = angolo * u * u * (3 - 2 * u);
      for (const parte of parti) {
        parte.rotation.y = rotazione;
        parte.position.copy(perno).applyAxisAngle(su, rotazione).negate().add(perno);
        parte.updateMatrix();
      }
    });
  }
  for (const mesh of oggetti) {
    if (/^(fogliame|foglie_olivo)/.test(mesh.userData.materiale)) {
      const pos = mesh.geometry.getAttribute("position");
      const iniziali = pos.array.slice();
      const bounds = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
      const h = Math.max(.02, bounds.max.y - bounds.min.y);
      const spinta = Math.min(.042, .018*h);
      pose.push(t => {
        for (let i=0; i<pos.count; i++) {
          const x = iniziali[3*i], y = iniziali[3*i+1], z = iniziali[3*i+2];
          const forza = spinta * ((y-bounds.min.y)/h) ** 2;
          const fase = x*3 + z*1.4 + y*.8;
          const vento = forza*(Math.sin(fase+2*Math.PI*t)-Math.sin(fase));
          pos.setXYZ(i, x+vento, y, z+vento*.35);
        }
        pos.needsUpdate = true;
      });
      continue;
    }
    if (mesh.userData.materiale !== "lino_tenda") continue;
    const tenda = pianta.elementi.find(e => e.id === mesh.userData.riferimento);
    if (!tenda || (tenda.localeId && tenda.localeId !== locale)) continue;
    const angolo = tenda.rotazione * Math.PI / 180;
    const x = Math.cos(angolo), z = Math.sin(angolo);
    const pos = mesh.geometry.getAttribute("position");
    const iniziali = pos.array.slice();
    const box = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
    const altezza = Math.max(.01, box.max.y - box.min.y);
    pose.push(t => {
      for (let i = 0; i < pos.count; i++) {
        const a = iniziali[3*i], b = iniziali[3*i+2];
        const caduta = (box.max.y - iniziali[3*i+1]) / altezza;
        const fase = 4 * (a*x + b*z) + 1.8 * caduta;
        const onda = .026 * caduta ** 2 * (Math.sin(fase + 2*Math.PI*t) - Math.sin(fase));
        pos.setXYZ(i, a - z*onda, iniziali[3*i+1], b + x*onda);
      }
      pos.needsUpdate = true;
    });
  }
  return pose.length ? (t: number) => pose.forEach(applica => applica(t)) : undefined;
}
