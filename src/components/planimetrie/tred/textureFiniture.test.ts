import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { textureFiniture } from "./textureFiniture";
import { chiaveMappaPbr } from "@/lib/planimetrie/tred/campioniPbr";

let caricamenti: { url: string; finita: () => void; texture: THREE.Texture<HTMLImageElement> }[];
beforeEach(() => {
  caricamenti = [];
  vi.spyOn(THREE.TextureLoader.prototype, "load").mockImplementation((url, finita) => {
    const texture = new THREE.Texture<HTMLImageElement>(); caricamenti.push({ url, texture, finita: () => finita?.(texture) }); return texture;
  });
  vi.stubGlobal("URL", class extends URL {
    static createObjectURL = vi.fn(() => `blob:campione-${caricamenti.length}`);
    static revokeObjectURL = vi.fn();
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("finiture personalizzate del progetto", () => {
  it("carica i tre canaliPBR forniti, conserva lo spazio colore e libera URL eGPU una volta", async () => {
    const trama = "pavimento-del-cliente", campione = { dati: new Uint8Array([1, 2, 3]), mimeType: "image/png" as const };
    const campioni = new Map((["colore", "normale", "rugosita"] as const).map(canale => [chiaveMappaPbr(trama, canale), campione]));
    const aggiorna = vi.fn(), caricatore = textureFiniture(aggiorna, campioni);
    const colore = caricatore.carica(trama)!, normale = caricatore.carica(trama, "normale")!, ruvido = caricatore.carica(trama, "rugosita")!;
    expect(colore.colorSpace).toBe(THREE.SRGBColorSpace); expect(normale.colorSpace).toBe(THREE.NoColorSpace); expect(ruvido.colorSpace).toBe(THREE.NoColorSpace);
    expect(caricatore.carica(trama)).toBe(colore); expect(caricamenti).toHaveLength(3);
    expect(caricamenti.every(c => c.url.startsWith("blob:campione-"))).toBe(true);
    const pronti = Promise.all(caricatore.pronte()); caricamenti.forEach(c => c.finita()); await pronti;
    expect(aggiorna).toHaveBeenCalledTimes(3);
    const libera = caricamenti.map(c => vi.spyOn(c.texture, "dispose"));
    caricatore.conserva(new Set([trama])); expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    caricatore.conserva(); caricatore.conserva();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(3); libera.forEach(s => expect(s).toHaveBeenCalledOnce());
  });
  it("una finitura rimossa durante il caricamento non aggiorna un gruppo già distrutto", async () => {
    const aggiorna = vi.fn(), campione = { dati: new Uint8Array([1]), mimeType: "image/jpeg" as const };
    const caricatore = textureFiniture(aggiorna, new Map([["mia-finitura", campione]]));
    caricatore.carica("mia-finitura"); const pronto = Promise.all(caricatore.pronte());
    caricatore.conserva(); caricamenti[0].finita(); await pronto;
    expect(aggiorna).not.toHaveBeenCalled(); expect(URL.revokeObjectURL).toHaveBeenCalledOnce();
  });
});
