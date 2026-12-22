import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { luceNaturaleFoto, preparaVetriFoto } from "./materialiFoto";

describe("materiali del render nel browser", () => {
  it("attraversa il vetro senza cambiare geometria, tessuti trasparenti o materiali salvati", () => {
    const vetro = new THREE.MeshStandardMaterial({ name: "Vetro", opacity: .3, transparent: true, color: "#a9d2ee", roughness: .05 });
    const tenda = new THREE.MeshStandardMaterial({ name: "Tenda", opacity: .5, transparent: true });
    const g = new THREE.BoxGeometry(1, 1, .008), gruppo = new THREE.Group();
    const a = new THREE.Mesh(g, vetro), b = new THREE.Mesh(g, [vetro, tenda]);
    gruppo.add(a, b);
    const ripristina = preparaVetriFoto(gruppo);
    const foto = a.material as THREE.MeshPhysicalMaterial, libera = vi.spyOn(foto, "dispose");
    expect(foto.transmission).toBe(.98);
    expect(foto.ior).toBe(1.5);
    expect(foto.opacity).toBe(1);
    // Lastra sottile per il path tracer: niente spessore né attenuazione, una leggera tinta nel colore.
    expect(foto.thickness).toBe(0);
    expect(foto.attenuationDistance).toBe(Infinity);
    expect(foto.color.b).toBeGreaterThan(foto.color.r);
    expect(a.geometry).toBe(g);
    expect(b.material[0]).toBe(foto);
    expect(b.material[1]).toBe(tenda);
    expect(vetro.opacity).toBe(.3);
    ripristina(); ripristina();
    expect(a.material).toBe(vetro);
    expect(b.material).toEqual([vetro, tenda]);
    expect(libera).toHaveBeenCalledOnce();
    g.dispose(); vetro.dispose(); tenda.dispose();
  });

  it.each(["giorno", "diffusa", "sera"] as const)("preserva la direzione del sole e l'energia al cambiare della scala: %s", luce => {
    const c = new THREE.Vector3(4, 0, 6), direzione = new THREE.Vector3(.3, .8, -.4).normalize();
    const a = luceNaturaleFoto(c, c.clone().addScaledVector(direzione, 30), 10, luce, false);
    const b = luceNaturaleFoto(c, c.clone().addScaledVector(direzione, 60), 20, luce, false);
    expect(a.intensity).toBeCloseTo(b.intensity);
    expect(new THREE.Vector3(0, 0, -1).applyQuaternion(a.quaternion).dot(direzione)).toBeCloseTo(-1);
    expect(a.width).toBeGreaterThan(0);
    expect(a.height).toBe(a.width);
  });
});
