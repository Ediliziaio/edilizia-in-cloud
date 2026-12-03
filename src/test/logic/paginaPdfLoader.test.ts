import { afterEach, describe, expect, it, vi } from "vitest";
import { conPaginePdf } from "@/components/planimetrie/editor/paginaPdf";

const loader = vi.hoisted(() => ({ load: vi.fn() }));
vi.mock("@/lib/pdfjsBrowser", () => ({ caricaPdfJsBrowser: loader.load }));
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks(); });

function fixture() {
  const page = { getViewport: vi.fn(({ scale }: { scale: number }) => ({ width: 200 * scale, height: 400 * scale })), render: vi.fn(() => ({ promise: Promise.resolve() })), cleanup: vi.fn() };
  const document = { numPages: 3, getPage: vi.fn<(numero: number) => Promise<typeof page>>().mockResolvedValue(page) };
  const loading = { promise: Promise.resolve(document), destroy: vi.fn(async (): Promise<void> => undefined) };
  const getDocument = vi.fn(() => loading);
  loader.load.mockResolvedValue({ getDocument });
  const file = { arrayBuffer: vi.fn(async () => new Uint8Array([1, 2, 3]).buffer) } as unknown as Blob;
  const context = { fillStyle: "", fillRect: vi.fn() };
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(context as unknown as CanvasRenderingContext2D);
  return { page, document, loading, getDocument, file, context };
}

describe("caricamento PDF dell’editor tramite il lettore condiviso", () => {
  it("mantiene pagina limitata, dimensioni, WASM base e pulizia dei documenti", async () => {
    const f = fixture();
    await conPaginePdf(f.file, 800, async draw => {
      const first = await draw(-10), last = await draw(99);
      expect(first.canvas.width).toBe(400); expect(first.canvas.height).toBe(800);
      expect(first.pagine).toBe(3); expect(last.pagine).toBe(3);
    });
    expect(loader.load).toHaveBeenCalledOnce();
    expect(f.getDocument).toHaveBeenCalledWith({ data: new Uint8Array([1, 2, 3]), wasmUrl: `${import.meta.env.BASE_URL}pdfjs-wasm/` });
    expect(f.document.getPage.mock.calls.map(call => call[0])).toEqual([1, 3]);
    expect(f.context.fillRect).toHaveBeenCalledWith(0, 0, 400, 800);
    expect(f.page.cleanup).toHaveBeenCalledTimes(2);
    expect(f.loading.destroy).toHaveBeenCalledOnce();
  });
  it("conserva cleanup anche quando il consumatore rifiuta il risultato", async () => {
    const f = fixture();
    await expect(conPaginePdf(f.file, 800, async draw => { await draw(1); throw new Error("consumatore"); })).rejects.toThrow("consumatore");
    expect(f.page.cleanup).toHaveBeenCalledOnce(); expect(f.loading.destroy).toHaveBeenCalledOnce();
  });
  it("conserva cleanup del documento quando il PDF è corrotto", async () => {
    const f = fixture();
    f.loading.promise = Promise.reject(new Error("PDF corrotto"));
    await expect(conPaginePdf(f.file, 800, async (): Promise<void> => undefined)).rejects.toThrow("PDF corrotto");
    expect(f.loading.destroy).toHaveBeenCalledOnce(); expect(f.page.cleanup).not.toHaveBeenCalled();
  });
  it("non legge il file quando il lettore o il worker non sono disponibili", async () => {
    const f = fixture(); loader.load.mockRejectedValueOnce(new Error("lettore PDF non caricato"));
    await expect(conPaginePdf(f.file, 800, async (): Promise<void> => undefined)).rejects.toThrow("lettore PDF non caricato");
    expect(f.getDocument).not.toHaveBeenCalled(); expect(f.file.arrayBuffer).not.toHaveBeenCalled();
  });
});
