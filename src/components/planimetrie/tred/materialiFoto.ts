import * as THREE from "three";

/** Nel visore il vetro usa l'alpha; nel render la luce deve attraversarlo. */
export function preparaVetriFoto(gruppo: THREE.Object3D): () => void {
  const copie = new Map<THREE.Material, THREE.Material>();
  const originali: { mesh: THREE.Mesh; materiale: THREE.Material | THREE.Material[] }[] = [];
  const converti = (base: THREE.Material): THREE.Material => {
    if (!(base instanceof THREE.MeshStandardMaterial) || base.opacity >= 1
      || !/vetro|glass|cristallo/i.test(base.name) || base.alphaTest > 0) return base;
    const presente = copie.get(base);
    if (presente) return presente;
    const vetro = new THREE.MeshPhysicalMaterial({
      name: base.name, color: base.color.clone().lerp(new THREE.Color("#ffffff"), .6), roughness: base.roughness, metalness: 0,
      // Lastra sottile (thickness 0, nessuna attenuazione): il path tracer la attraversa senza rifrangere.
      // Col vetro «spesso» il box doccia, chiuso fra due muri e il cristallo, restava al buio e il vetro usciva nero.
      transmission: .98, thickness: 0, ior: 1.5,
      map: base.map, normalMap: base.normalMap, roughnessMap: base.roughnessMap,
      side: THREE.DoubleSide, opacity: 1, transparent: false, depthWrite: true,
    });
    vetro.normalScale.copy(base.normalScale);
    copie.set(base, vetro);
    return vetro;
  };
  gruppo.traverse(oggetto => {
    if (!(oggetto instanceof THREE.Mesh)) return;
    const base = oggetto.material as THREE.Material | THREE.Material[];
    const nuovo = Array.isArray(base) ? base.map(converti) : converti(base);
    if (Array.isArray(base) && Array.isArray(nuovo) ? base.every((m, i) => m === nuovo[i]) : base === nuovo) return;
    originali.push({ mesh: oggetto, materiale: base });
    oggetto.material = nuovo;
  });
  return () => {
    for (const { mesh, materiale } of originali) mesh.material = materiale;
    for (const m of copie.values()) m.dispose();
    originali.length = 0;
    copie.clear();
  };
}

/** Un sole esteso conserva direzione ed energia e produce ombre più naturali. */
export function luceNaturaleFoto(centro: THREE.Vector3, posizione: THREE.Vector3, raggio: number,
  luce: "giorno" | "diffusa" | "sera", presentazione: boolean): THREE.RectAreaLight {
  const lato = raggio * (presentazione ? luce === "diffusa" ? 1.8 : 1.15 : luce === "diffusa" ? .9 : .08);
  const intensita = presentazione ? luce === "sera" ? 1.2 : luce === "diffusa" ? 1 : 2.8
    : luce === "diffusa" ? .6 : luce === "sera" ? 1.6 : 3.2;
  const sorgente = new THREE.RectAreaLight(luce === "sera" ? "#ffb070" : "#fff1dc",
    intensita * posizione.distanceToSquared(centro) / (lato * lato), lato, lato);
  sorgente.position.copy(posizione);
  sorgente.lookAt(centro);
  return sorgente;
}
