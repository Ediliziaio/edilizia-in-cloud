import {readFileSync} from "node:fs";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {PDFDocument, PDFArray, PDFRawStream, decodePDFRawStream, degrees} from "pdf-lib";
import {orientamentoJpeg, preparaPagineBolla} from "@/lib/ddt/preparaPagineBolla";
import {MAX_DOCUMENTO_BYTE, MAX_PAGINE_DDT} from "@/lib/ddt/preparaDocumento";
const conversione = vi.hoisted(() => vi.fn<(file: File) => Promise<File>>());
const conversioneWebp = vi.hoisted(() => vi.fn<(file: File) => Promise<File>>());
vi.mock("@/lib/files/qualitaDocumento", () => ({copiaLeggibileDocumento: conversione, convertiWebpDocumento: conversioneWebp}));
beforeEach(() => conversione.mockImplementation(async file => file));
afterEach(() => {vi.clearAllMocks();conversioneWebp.mockReset();});
const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", "base64"));
const jpeg = Uint8Array.from(readFileSync("scripts/fixtures/ocr/ddt-foto-inclinata.jpg"));
function file(bytes: Uint8Array, name: string, type: string): File {
  const f = new File([Uint8Array.from(bytes).buffer], name, {type});
  Object.defineProperty(f, "arrayBuffer", {value: async () => Uint8Array.from(bytes).buffer});
  return f;
}
const leggi = (f: File) => new Promise<Uint8Array>((resolve, reject) => {
  const r = new FileReader(); r.onload = () => resolve(new Uint8Array(r.result as ArrayBuffer)); r.onerror = () => reject(r.error); r.readAsArrayBuffer(f);
});
async function creaPdf(name: string, dimensions: [number, number][], rotation = 0): Promise<File> {
  const p = await PDFDocument.create(); for (const d of dimensions) p.addPage(d).setRotation(degrees(rotation));
  return file(await p.save(), name, "application/pdf");
}
function conExif(raw: Uint8Array, orientation: number): Uint8Array {
  const exif = Uint8Array.from([255,225,0,34,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,18,1,3,0,1,0,0,0,orientation,0,0,0,0,0,0,0]);
  const out = new Uint8Array(raw.length + exif.length); out.set(raw.subarray(0, 2)); out.set(exif, 2); out.set(raw.subarray(2), 2 + exif.length); return out;
}

describe("Tutte le pagine di una sola bolla", () => {
  it("lascia invariato un PDF singolo e tutti i suoi byte e pagine", async () => {
    const original = await creaPdf("originale.pdf", [[300, 400], [500, 600]], 90);
    expect(await preparaPagineBolla([original])).toBe(original);
    const doc = await PDFDocument.load(await original.arrayBuffer());
    expect(doc.getPageCount()).toBe(2); expect(doc.getPage(1).getRotation().angle).toBe(90);
  });
  it("unisce PDF+foto+PDF con tutte le pagine, ordine, misure e rotazioni originali", async () => {
    const a = await creaPdf("inizio.pdf", [[111, 222], [333, 444]], 90), photo = file(png, "pagina.png", "image/png"), b = await creaPdf("fine.pdf", [[555, 666]], 270);
    const files = [a, photo, b], prima = await Promise.all(files.map(leggi));
    const out = await preparaPagineBolla(files), doc = await PDFDocument.load(await leggi(out));
    expect(doc.getPages().map(p => [p.getWidth(), p.getHeight(), p.getRotation().angle])).toEqual([[111,222,90], [333,444,90], [1,1,0], [555,666,270]]);
    expect(await Promise.all(files.map(leggi))).toEqual(prima); expect(files).toEqual([a, photo, b]);
  });
  it.each([6,8])("orienta davvero il JPEG EXIF %i nel PDF, senza ricomprimere i pixel", async orientation => {
    const bytes = conExif(jpeg, orientation), image = file(bytes, "telefono.jpg", "image/jpeg");
    expect(orientamentoJpeg(bytes)).toBe(orientation);
    const raw = await PDFDocument.create(), embedded = await raw.embedJpg(jpeg);
    const out = await preparaPagineBolla([image, file(png, "fine.png", "image/png")]);
    const doc = await PDFDocument.load(await leggi(out)), page = doc.getPage(0), scale = Math.min(1, 842 / Math.max(embedded.width, embedded.height));
    expect(page.getWidth()).toBeCloseTo(embedded.height * scale); expect(page.getHeight()).toBeCloseTo(embedded.width * scale);
    const contents = page.node.Contents() as PDFArray;
    const stream = doc.context.lookup(contents.get(0));
    expect(stream).toBeInstanceOf(PDFRawStream);
    if (!(stream instanceof PDFRawStream)) throw new Error("Contenuto PDF non decodificabile");
    const text = new TextDecoder().decode(Uint8Array.from(decodePDFRawStream(stream).decode()).buffer);
    const matrix = text.match(/([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) cm/)!.slice(1).map(Number);
    const expected = orientation === 6 ? [0,-scale,scale,0,0,embedded.width*scale] : [0,scale,-scale,0,embedded.height*scale,0];
    matrix.forEach((n, i) => expect(n).toBeCloseTo(expected[i]));
    expect(await leggi(image)).toEqual(bytes);
  });
  it("gestisce anche EXIF specchiati e metadati tronchi senza uscire dai byte", () => {
    for (let n = 1; n <= 8; n++) expect(orientamentoJpeg(conExif(jpeg, n))).toBe(n);
    expect(orientamentoJpeg(conExif(jpeg, 6).slice(0, 19))).toBe(1);
    expect(orientamentoJpeg(new Uint8Array(3))).toBe(1);
  });
  it("riusa la conversione esistente di HEIC/BMP e conserva i file originali", async () => {
    const heic = file(new Uint8Array([1]), "foto.heic", "image/heic"), bmp = file(new Uint8Array([2]), "foto.bmp", "image/bmp");
    conversione.mockImplementation(async f => f === heic || f === bmp ? file(png, f.name + ".png", "image/png") : f);
    const out = await preparaPagineBolla([heic, bmp]);
    expect((await PDFDocument.load(await leggi(out))).getPageCount()).toBe(2);
    expect(heic.type).toBe("image/heic"); expect(bmp.type).toBe("image/bmp");
    expect(conversione).toHaveBeenCalledWith(heic); expect(conversione).toHaveBeenCalledWith(bmp);
  });
  it("unisce anche WebP senza omettere pagine e lascia il WebP singolo al lettore nativo", async () => {
    const webp = file(new Uint8Array([1]), "pagina.webp", "image/webp");
    expect(await preparaPagineBolla([webp])).toBe(webp);
    expect(conversioneWebp).not.toHaveBeenCalled();
    conversioneWebp.mockResolvedValue(file(png,"pagina.png","image/png"));
    const out=await preparaPagineBolla([file(png,"prima.png","image/png"),webp]);
    expect((await PDFDocument.load(await leggi(out))).getPageCount()).toBe(2);
    expect(conversioneWebp).toHaveBeenCalledWith(webp);
    expect(await leggi(webp)).toEqual(new Uint8Array([1]));
  });
  it("se una foto WebP non si converte, non invia un gruppo privo di quella pagina", async () => {
    conversioneWebp.mockRejectedValue(new Error("Foto non decodificabile"));
    await expect(preparaPagineBolla([file(png,"prima.png","image/png"),file(new Uint8Array([1]),"pagina.webp","image/webp")])).rejects.toThrow(/pagina.webp:.*non decodificabile.*Nessuna pagina/);
  });
  it("rifiuta documenti vuoti, gruppi oltre il limite e PDF corrotti senza inviare solo una parte", async () => {
    await expect(preparaPagineBolla([])).rejects.toThrow(/almeno una/);
    await expect(preparaPagineBolla(Array.from({length: MAX_PAGINE_DDT + 1}, () => file(png, "p.png", "image/png")))).rejects.toThrow(/massimo/);
    await expect(preparaPagineBolla([file(new Uint8Array(), "vuoto.pdf", "application/pdf"), file(png, "p.png", "image/png")])).rejects.toThrow(/vuoto/);
    await expect(preparaPagineBolla([file(new Uint8Array([1,2]), "rotto.pdf", "application/pdf"), file(png, "p.png", "image/png")])).rejects.toThrow(/rotto.pdf:.*Nessuna pagina/);
  });
  it("controlla il totale18MiB prima della lettura, e si ferma se la preparazione viene annullata", async () => {
    const a = file(png, "p.png", "image/png"); Object.defineProperty(a, "size", {value: MAX_DOCUMENTO_BYTE});
    await expect(preparaPagineBolla([a, file(png, "q.png", "image/png")])).rejects.toThrow(/complessivamente 18 MB/);
    const controller = new AbortController();
    conversione.mockImplementationOnce(async f => {controller.abort(); return f;});
    await expect(preparaPagineBolla([file(png, "p.png", "image/png"), file(png, "q.png", "image/png")], controller.signal)).rejects.toMatchObject({name: "AbortError"});
  });
});
