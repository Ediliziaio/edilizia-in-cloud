import * as THREE from "three";
import type { PiantaPer3D } from "@/lib/planimetrie/tred";
import type { StatoSole } from "./aspetto";

const panorami: Partial<Record<"prato" | "piazza", Promise<HTMLImageElement | undefined>>> = {};

/** Condivide solo i pixel tra i contesti WebGL delle stanze. In assenza di rete resta il cielo procedurale. */
export function caricaPrato(nome: "prato" | "piazza" = "prato") {
  panorami[nome] ??= new Promise<HTMLImageElement | undefined>(resolve => {
    const foto = new Image();
    const termina = (ok: boolean) => {
      clearTimeout(timer);
      foto.onload = foto.onerror = null;
      resolve(ok ? foto : undefined);
    };
    const timer = setTimeout(() => termina(false), 3500);
    foto.onload = () => termina(foto.naturalWidth === 2 * foto.naturalHeight);
    foto.onerror = () => termina(false);
    foto.src = import.meta.env.BASE_URL + "planimetrie/" + nome + ".jpg";
  }).then(foto => {
    if (!foto) delete panorami[nome];
    return foto;
  });
  return panorami[nome];
}

export function lucePanorama(st: StatoSole, luce: string, dentro: boolean) {
  // Il JPG è già compresso in gamma dinamica. Compensiamo l'esposizione guardando fuori.
  const tinta = luce === "sera" ? new THREE.Color("#556991")
    : luce === "diffusa" ? new THREE.Color("#ccd6e0") : new THREE.Color(st.colore);
  return tinta.multiplyScalar(dentro ? 2.25 : 1.18);
}

const appoggiati = new Set(["cucina", "cucina_lineare", "divano", "letto_matrimoniale", "letto_singolo",
  "armadio", "comodino", "mobile_tv", "cassettiera", "lavatrice", "isola_cucina", "frigorifero"]);

/** Penombra di prossimità anche nei filmati senza GTAO. Una sola draw call per piano. */
export function contatti(pianta: PiantaPer3D, quota = 0) {
  const oggetti = pianta.elementi.filter(e => appoggiati.has(e.tipo) && !e.quotaDaPavimento &&
    !e.alzateCad && !e.trattiSimbolo && (e.larghezza ?? 0) > 0 && (e.profondita ?? 0) > 0);
  if (!oggetti.length) return;
  const g = new THREE.PlaneGeometry(1, 1, 24, 24);
  const p = g.getAttribute("position"), colori = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i) * 2, y = p.getY(i) * 2;
    const d = Math.pow(x ** 6 + y ** 6, 1 / 6);
    colori.push(0, 0, 0, .48 * (1 - THREE.MathUtils.smoothstep(d, .54, 1)));
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(colori, 4));
  g.rotateX(-Math.PI / 2);
  const materiale = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false });
  const ombre = new THREE.InstancedMesh(g, materiale, oggetti.length);
  ombre.name = "Penombra degli arredi";
  oggetti.forEach((e, i) => {
    const matrice = new THREE.Matrix4().makeRotationY(-THREE.MathUtils.degToRad(e.rotazione));
    matrice.scale(new THREE.Vector3(e.larghezza! / 100 + .26, 1, e.profondita! / 100 + .26));
    matrice.setPosition(e.centro.x / 100, quota + .003, e.centro.y / 100);
    ombre.setMatrixAt(i, matrice);
  });
  return ombre;
}
