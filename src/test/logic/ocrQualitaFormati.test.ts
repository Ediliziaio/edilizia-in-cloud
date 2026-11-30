import { afterEach, describe, expect, it, vi } from "vitest";
import { limiteImportazioneDocumento, MAX_DOCUMENTO_OCR_BYTE, MAX_COMPUTO_NATIVO_BYTE, mimeDocumentoOcr } from "../../../shared/documenti/formati";
import { ACCEPT_DOCUMENTI_DDT, erroreDocumento, preparaDocumento } from "@/lib/ddt/preparaDocumento";
import { getSmartImportFileKind, getSmartImportMaxSize } from "@/lib/documenti/smartDocumentImport";
import { analizzaFotoDocumento, copiaLeggibileDocumento, convertiBmpDocumento, valutaPixelDocumento } from "@/lib/files/qualitaDocumento";
import { convertiHeic } from "@/lib/files/convertiHeic";

vi.mock("@/lib/files/convertiHeic", () => ({ convertiHeic: vi.fn() }));

function pixel(w: number, h: number, valore: (x: number, y: number) => number, alpha = 255) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = valore(x, y); data[i + 3] = alpha;
  }
  return data;
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.mocked(convertiHeic).mockReset(); });

describe("Contratto formati e limiti OCR", () => {
  it("applica 18 MiB a PDF e tutte le foto, 50 solo ai computi nativi", () => {
    for (const nome of ["file.pdf", "foto.jpg", "foto.HEIF", "foto.bmp", "documento.png"]) {
      expect(limiteImportazioneDocumento(nome)).toBe(18 * 1024 * 1024);
      expect(getSmartImportMaxSize(nome)).toBe(MAX_DOCUMENTO_OCR_BYTE);
    }
    for (const nome of ["computo.xlsx", "computo.xls", "computo.XPWE", "computo.dcf"]) expect(limiteImportazioneDocumento(nome)).toBe(MAX_COMPUTO_NATIVO_BYTE);
    expect(erroreDocumento({ name: "ddt.pdf", type: "application/pdf", size: MAX_DOCUMENTO_OCR_BYTE })).toBeNull();
    expect(erroreDocumento({ name: "ddt.pdf", type: "application/pdf", size: MAX_DOCUMENTO_OCR_BYTE + 1 })).toMatch(/18 MB/);
    expect(erroreDocumento({ name: "ddt.pdf", type: "application/pdf", size: 0 })).toMatch(/vuoto/);
  });
  it("riconosce HEIF e BMP anche senza MIME dal browser", () => {
    expect(ACCEPT_DOCUMENTI_DDT).toContain(".heif"); expect(ACCEPT_DOCUMENTI_DDT).toContain(".bmp");
    expect(mimeDocumentoOcr({ name: "foto.HEIF", type: "" })).toBe("image/heif");
    expect(getSmartImportFileKind("foto.bmp", "")).toBe("image");
    expect(getSmartImportFileKind("foto.heif", "")).toBe("image");
  });
  it("non decodifica o modifica un PDF e mantiene l'originale anche correggendo il MIME", async () => {
    const decoder = vi.fn(); vi.stubGlobal("createImageBitmap", decoder);
    const pdf = new File(["%PDF-1.7 original"], "ddt.pdf", { type: "application/pdf" });
    expect(await preparaDocumento(pdf)).toEqual({ originale: pdf, lettura: pdf });
    expect(await analizzaFotoDocumento(pdf)).toBeNull();
    const senzaMime = new File(["%PDF-1.7 original"], "ddt.pdf");
    const risultato = await preparaDocumento(senzaMime);
    expect(risultato.originale).toBe(senzaMime); expect(risultato.lettura).not.toBe(senzaMime);
    expect(risultato.lettura.type).toBe("application/pdf"); expect(risultato.lettura.size).toBe(senzaMime.size);
    expect(decoder).not.toHaveBeenCalled();
  });
});

describe("Indizi qualità conservativi", () => {
  it("segnala risoluzione ridotta senza bloccare", () => {
    const risultato = valutaPixelDocumento(pixel(40, 40, x => x % 4 < 2 ? 0 : 255), 40, 40, {larghezza: 800, altezza: 600});
    expect(risultato.avvisi).toHaveLength(1); expect(risultato.avvisi[0]).toMatch(/Foto piccola/);
  });
  it("non diagnostica come mosso un foglio quasi bianco o trasparente", () => {
    for (const data of [pixel(40, 40, () => 255), pixel(40, 40, () => 0, 0)]) {
      const risultato = valutaPixelDocumento(data, 40, 40, {larghezza: 2000, altezza: 1500});
      expect(risultato.contrasto).toBe(0); expect(risultato.avvisi.join()).toMatch(/Contrasto/);
      expect(risultato.avvisi.join()).not.toMatch(/mosso/);
    }
  });
  it("mantiene leggibile una pagina sintetica con testo contrastato", () => {
    const risultato = valutaPixelDocumento(pixel(80, 80, (x, y) => x % 7 < 3 && y % 12 < 4 ? 0 : 255), 80, 80, {larghezza: 2400, altezza: 3200});
    expect(risultato.contrasto).toBe(255); expect(risultato.avvisi).toEqual([]);
    expect(() => valutaPixelDocumento(new Uint8ClampedArray(3), 40, 40, {larghezza: 40, altezza: 40})).toThrow();
  });
});

describe("Conversioni in copia e rilascio delle risorse", () => {
  it("riusa HEIC per anteprima e lettura e consente di riprovare dopo un errore", async () => {
    const heic = new File(["original"], "ddt.heic", { type: "image/heic" });
    const jpeg = new File(["converted"], "ddt.jpg", { type: "image/jpeg" });
    vi.mocked(convertiHeic).mockRejectedValueOnce(new Error("decoder")).mockResolvedValue(jpeg);
    await expect(copiaLeggibileDocumento(heic)).rejects.toThrow("decoder");
    const a = copiaLeggibileDocumento(heic), b = copiaLeggibileDocumento(heic);
    expect(a).toBe(b); expect(await a).toBe(jpeg);
    expect(await preparaDocumento(heic)).toEqual({originale: heic, lettura: jpeg});
    expect(convertiHeic).toHaveBeenCalledTimes(2); expect(heic.type).toBe("image/heic");
  });
  it("chiude il bitmap se il controllo viene annullato durante la decodifica", async () => {
    const abort = new AbortController(), close = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => { abort.abort(); return {width: 1200, height: 800, close}; }));
    await expect(analizzaFotoDocumento(new File(["photo"], "ddt.jpg"), abort.signal)).rejects.toMatchObject({name: "AbortError"});
    expect(close).toHaveBeenCalledOnce();
  });
  it("converte BMP in PNG mantenendo risoluzione e originale; libera canvas e bitmap", async () => {
    const close = vi.fn(), drawImage = vi.fn();
    vi.stubGlobal("createImageBitmap", vi.fn(async () => ({width: 1200, height: 800, close})));
    const canvas = {width: 0, height: 0, getContext: () => ({drawImage}), toBlob: (cb: (b: Blob) => void) => cb(new Blob(["png"], {type: "image/png"}))};
    vi.spyOn(document, "createElement").mockReturnValue(canvas as unknown as HTMLCanvasElement);
    const bmp = new File(["original BMP"], "ddt.bmp", {type: "image/bmp", lastModified: 123});
    const lettura = await convertiBmpDocumento(bmp);
    expect(lettura.name).toBe("ddt.png"); expect(lettura.type).toBe("image/png"); expect(lettura.lastModified).toBe(123);
    expect(bmp.type).toBe("image/bmp"); expect(bmp.size).toBe(12);
    expect(drawImage).toHaveBeenCalled(); expect(close).toHaveBeenCalledOnce(); expect(canvas.width).toBe(1); expect(canvas.height).toBe(1);
  });
  it("libera il bitmap anche quando la conversione BMP supera il budget pixel", async () => {
    const close = vi.fn(); vi.stubGlobal("createImageBitmap", vi.fn(async () => ({width: 6000, height: 5000, close})));
    await expect(convertiBmpDocumento(new File(["bmp"], "large.bmp"))).rejects.toThrow(/molto grande/);
    expect(close).toHaveBeenCalledOnce();
  });
});
