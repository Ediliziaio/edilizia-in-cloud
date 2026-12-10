import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import type { Scena3D } from "@/lib/planimetrie/tred";
import { renderFotorealisticoBrowser, type InquadraturaBrowser } from "./renderBrowser";

const stato = vi.hoisted(() => ({
  contesto: { isContextLost: vi.fn(() => false), readPixels: vi.fn(), RGBA: 6408, UNSIGNED_BYTE: 5121 },
  gpu: { setPixelRatio: vi.fn(), setSize: vi.fn(), getContext: (): unknown => stato.contesto,
    getContextAttributes: () => ({ premultipliedAlpha: false }), setRenderTarget: vi.fn(), dispose: vi.fn(), forceContextLoss: vi.fn() },
  crea: vi.fn(), libera: vi.fn(), texture: vi.fn(), scena: vi.fn(), traccia: vi.fn(), liberaTracer: vi.fn(),
  liberaDenoise: vi.fn(), liberaQuad: vi.fn(), renderQuad: vi.fn(), liberaCielo: vi.fn(), canali: [] as { close1: ReturnType<typeof vi.fn>; close2: ReturnType<typeof vi.fn> }[],
}));
vi.mock("three", async originale => ({ ...await originale<typeof import("three")>(), WebGLRenderer: vi.fn(function () { return stato.gpu; }) }));
vi.mock("three/examples/jsm/lights/RectAreaLightUniformsLib.js", () => ({ RectAreaLightUniformsLib: { init: vi.fn() } }));
vi.mock("three/examples/jsm/postprocessing/Pass.js", () => ({ FullScreenQuad: class {
  constructor(public material: { dispose: () => void }) {} render = stato.renderQuad; dispose = stato.liberaQuad;
} }));
vi.mock("three-gpu-pathtracer", async () => {
  const three = await import("three");
  return {
    GradientEquirectTexture: class { topColor = new three.Color(); bottomColor = new three.Color(); update() {} dispose = stato.liberaCielo; },
    DenoiseMaterial: class { dispose = stato.liberaDenoise; },
    WebGLPathTracer: class { samples = 0; tiles = { set: vi.fn() }; target = { texture: new three.Texture() }; setScene = stato.scena; dispose = stato.liberaTracer;
      renderSample() { this.samples += 300; stato.traccia(); }
    },
  };
});
vi.mock("./scenaThree", async () => {
  const three = await import("three");
  return { creaGruppo: stato.crea, liberaGruppo: stato.libera, attendiTexture: stato.texture,
    cameraPerFotogramma: () => new three.PerspectiveCamera() };
});
vi.mock("./aspetto", () => ({ telaTrama: (): HTMLCanvasElement | null => null, postiAlberi: () => [0, 1].map(x => ({
  x, z: 0, altezzaTronco: 1.4, raggioChioma: 1, tinta: .5, cespuglio: false,
})) }));
vi.mock("@/lib/planimetrie/tred/aspettoOpzioni", () => ({ ammetteAlberiDiContesto: () => true }));

const scena = { mesh: [], materiali: {}, limiti: { min: [0, 0, 0], max: [6, 3, 5] } } as unknown as Scena3D;
const vista = { larghezza: 320, altezza: 240, ambiente: "interni", telecamera: { posizione: [1, 1.6, 1], guarda: [3, 1, 3] } } as InquadraturaBrowser;
let completaPng: BlobCallback;
beforeEach(() => {
  vi.clearAllMocks(); stato.canali.length = 0;
  stato.crea.mockImplementation(() => new THREE.Group()); stato.texture.mockResolvedValue(undefined); stato.scena.mockImplementation(() => undefined);
  stato.renderQuad.mockImplementation(() => undefined); stato.traccia.mockImplementation(() => undefined);
  stato.contesto.isContextLost.mockReturnValue(false);
  stato.contesto.readPixels.mockImplementation((_x, _y, _w, _h, _formato, _tipo, pixel: Uint8Array) => { pixel[3] = 255; });
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (callback) { completaPng = callback; });
  vi.stubGlobal("MessageChannel", class {
    port1 = { onmessage: undefined as undefined | (() => void), close: vi.fn() };
    port2 = { close: vi.fn(), postMessage: () => queueMicrotask(() => this.port1.onmessage?.()) };
    constructor() { stato.canali.push({ close1: this.port1.close, close2: this.port2.close }); }
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const attesaPng = async () => { await vi.waitFor(() => expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledOnce()); };

describe("render browser: risultato, annullamento e risorse", () => {
  it("passa i campioni al gruppo e non dichiara100% prima del PNG; chiude entrambi i canali", async () => {
    const avanzamenti: number[] = [], campioni = new Map([["mio-pavimento", { dati: new Uint8Array([1]), mimeType: "image/png" as const }]]);
    const lavoro = renderFotorealisticoBrowser(scena, vista, new AbortController().signal, f => avanzamenti.push(f), campioni);
    await attesaPng();
    expect(stato.crea).toHaveBeenCalledWith(scena, { campioni });
    expect(avanzamenti).toEqual([.99]);
    const png = new Blob(["png"], { type: "image/png" }); completaPng(png);
    await expect(lavoro).resolves.toBe(png);
    expect(avanzamenti).toEqual([.99, 1]);
    expect(stato.canali[0].close1).toHaveBeenCalledOnce(); expect(stato.canali[0].close2).toHaveBeenCalledOnce();
    expect(stato.liberaTracer).toHaveBeenCalledOnce(); expect(stato.liberaDenoise).toHaveBeenCalledOnce();
    expect(stato.liberaQuad).toHaveBeenCalledOnce(); expect(stato.liberaCielo).toHaveBeenCalledOnce(); expect(stato.gpu.dispose).toHaveBeenCalledOnce();
  });
  it("annulla subito durante la codifica PNG, senza100% o immagine tardiva", async () => {
    const controller = new AbortController(), avanzamenti = vi.fn();
    const lavoro = renderFotorealisticoBrowser(scena, vista, controller.signal, avanzamenti);
    const verifica = expect(lavoro).rejects.toMatchObject({ name: "AbortError" });
    await attesaPng(); controller.abort(); await verifica;
    completaPng(new Blob(["tardiva"]));
    expect(avanzamenti).not.toHaveBeenCalledWith(1);
    expect(stato.liberaTracer).toHaveBeenCalledOnce(); expect(stato.gpu.forceContextLoss).toHaveBeenCalledOnce();
  });
  it("annulla anche se il caricamento delle finiture resta in attesa", async () => {
    stato.texture.mockReturnValue(new Promise(() => undefined));
    const controller = new AbortController(), lavoro = renderFotorealisticoBrowser(scena, vista, controller.signal);
    const verifica = expect(lavoro).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() => expect(stato.texture).toHaveBeenCalledOnce()); controller.abort(); await verifica;
    expect(stato.scena).not.toHaveBeenCalled(); expect(stato.libera).toHaveBeenCalledOnce(); expect(stato.gpu.dispose).toHaveBeenCalledOnce();
  });
  it("annullare tra due campioni impedisce denoise e codifica", async () => {
    const controller = new AbortController(); stato.traccia.mockImplementation(() => controller.abort());
    await expect(renderFotorealisticoBrowser(scena, vista, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    expect(stato.renderQuad).not.toHaveBeenCalled(); expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
    expect(stato.liberaTracer).toHaveBeenCalledOnce();
  });
  it("libera renderer e cielo se fallisce la preparazione prima del tracer", async () => {
    stato.crea.mockImplementation(() => { throw new Error("geometria non disponibile"); });
    await expect(renderFotorealisticoBrowser(scena, vista, new AbortController().signal)).rejects.toThrow("geometria non disponibile");
    expect(stato.gpu.dispose).toHaveBeenCalledOnce(); expect(stato.liberaCielo).toHaveBeenCalledOnce(); expect(stato.liberaTracer).not.toHaveBeenCalled();
  });
  it("libera denoiser e risorse anche quando il filtro fallisce", async () => {
    stato.renderQuad.mockImplementation(() => { throw new Error("filtro"); });
    await expect(renderFotorealisticoBrowser(scena, vista, new AbortController().signal)).rejects.toThrow("filtro");
    expect(stato.liberaDenoise).toHaveBeenCalledOnce(); expect(stato.liberaQuad).toHaveBeenCalledOnce(); expect(stato.liberaTracer).toHaveBeenCalledOnce();
  });
  it("PNG nullo è un errore, senza100%", async () => {
    const avanzamenti = vi.fn(), lavoro = renderFotorealisticoBrowser(scena, vista, new AbortController().signal, avanzamenti);
    const verifica = expect(lavoro).rejects.toThrow("Immagine non creata"); await attesaPng(); completaPng(null); await verifica;
    expect(avanzamenti).not.toHaveBeenCalledWith(1); expect(stato.gpu.dispose).toHaveBeenCalledOnce();
  });
  it("rifiuta un fotogramma interamente trasparente prima della codifica e del100%", async () => {
    stato.contesto.readPixels.mockImplementation(() => undefined);
    const avanzamenti = vi.fn();
    await expect(renderFotorealisticoBrowser(scena, vista, new AbortController().signal, avanzamenti)).rejects.toThrow("immagine vuota");
    expect(stato.contesto.readPixels).toHaveBeenCalledTimes(2);
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
    expect(avanzamenti).not.toHaveBeenCalledWith(1);
    expect(stato.liberaQuad).toHaveBeenCalledOnce(); expect(stato.gpu.dispose).toHaveBeenCalledOnce();
  });
  it("accetta anche un solo pixel visibile fuori dal centro", async () => {
    stato.contesto.readPixels.mockImplementation((_x, _y, w, _h, _formato, _tipo, pixel: Uint8Array) => {
      if (w > 1) pixel[pixel.length - 1] = 1;
    });
    const lavoro = renderFotorealisticoBrowser(scena, vista, new AbortController().signal);
    await attesaPng(); const png = new Blob(["png"]); completaPng(png);
    await expect(lavoro).resolves.toBe(png);
    expect(stato.contesto.readPixels).toHaveBeenCalledTimes(2);
  });
  it("rifiuta la perdita del contesto durante il filtro finale", async () => {
    stato.renderQuad.mockImplementation(() => stato.contesto.isContextLost.mockReturnValue(true));
    const avanzamenti = vi.fn();
    await expect(renderFotorealisticoBrowser(scena, vista, new AbortController().signal, avanzamenti)).rejects.toThrow("scheda grafica");
    expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled(); expect(avanzamenti).not.toHaveBeenCalledWith(1);
    expect(stato.gpu.dispose).toHaveBeenCalledOnce();
  });
  it("rifiuta la perdita del contesto durante la codifica PNG", async () => {
    const avanzamenti = vi.fn(), lavoro = renderFotorealisticoBrowser(scena, vista, new AbortController().signal, avanzamenti);
    const verifica = expect(lavoro).rejects.toThrow("scheda grafica");
    await attesaPng(); stato.contesto.isContextLost.mockReturnValue(true); completaPng(new Blob(["png"])); await verifica;
    expect(avanzamenti).not.toHaveBeenCalledWith(1); expect(stato.gpu.dispose).toHaveBeenCalledOnce();
  });
  it("le geometrie e i materiali condivisi dagli alberi si liberano una sola volta", async () => {
    const geometrie: THREE.BufferGeometry[] = [], materiali: THREE.Material[] = [];
    vi.spyOn(THREE.BufferGeometry.prototype, "dispose").mockImplementation(function (this: THREE.BufferGeometry) { geometrie.push(this); });
    vi.spyOn(THREE.Material.prototype, "dispose").mockImplementation(function (this: THREE.Material) { materiali.push(this); });
    const lavoro = renderFotorealisticoBrowser(scena, { ...vista, ambiente: "facciata", alberi: true }, new AbortController().signal);
    await attesaPng(); completaPng(new Blob(["png"])); await lavoro;
    expect(geometrie.map(g => g.type).sort()).toEqual(["CylinderGeometry", "IcosahedronGeometry", "PlaneGeometry"]);
    expect(new Set(geometrie).size).toBe(geometrie.length);
    expect(materiali).toHaveLength(4); expect(new Set(materiali).size).toBe(materiali.length);
  });
});
