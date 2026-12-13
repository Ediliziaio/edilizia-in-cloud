// Logo e copertina del computo stampato lato server (07/12/2026): dimensioni lette dal file, senza canvas.
import { describe, expect, it } from "vitest";
import { dimensioniImmagine } from "../../../supabase/functions/computo-whatsapp/immagini";

const png = (w: number, h: number) => { const b = new Uint8Array(33); b.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  new DataView(b.buffer).setUint32(16, w); new DataView(b.buffer).setUint32(20, h); return b; };
const jpeg = (w: number, h: number) => new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 11, 8, h >> 8, h & 255, w >> 8, w & 255, 3, 0, 0, 0]);

describe("dimensioni delle immagini del modello", () => {
  it("PNG e JPEG", () => {
    expect(dimensioniImmagine(png(600, 180))).toEqual({ formato: "PNG", larghezza: 600, altezza: 180 });
    expect(dimensioniImmagine(jpeg(2200, 1467))).toEqual({ formato: "JPEG", larghezza: 2200, altezza: 1467 });
  });
  it("altri formati: niente (il PDF esce senza, come nell'app)", () => {
    expect(dimensioniImmagine(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull();
    expect(dimensioniImmagine(new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]))).toBeNull();
  });
});
