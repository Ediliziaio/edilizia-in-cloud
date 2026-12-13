import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { viteBuildMemoryProfile } from "../../../config/viteBuildMemory";

const directories: string[] = [];
afterEach(() => {
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function hooks() {
  const directory = mkdtempSync(join(tmpdir(), "eic-gc-guard-")); directories.push(directory);
  const plugin = viteBuildMemoryProfile("profile.json", directory)!;
  return {
    plugin,
    start: plugin.buildStart as () => void,
    parse: plugin.moduleParsed as (info: { id: string }) => void,
    transform: plugin.transform as (code: string, id: string) => null,
    profile: () => JSON.parse(readFileSync(join(directory, "profile.json"), "utf8")) as { gcEnabled: boolean; gcCollections: number; gcHistory: Array<{ heapBefore: number; heapAfter: number; parsed: number }> },
  };
}
function fakeMemory(heap: () => number) {
  vi.spyOn(process, "memoryUsage").mockImplementation(() => ({ heapUsed: heap(), heapTotal: heap(), rss: heap(), external: 0, arrayBuffers: 0 }));
}

describe("compattazione anticipata della sola build, esplicitamente richiesta", () => {
  it("senza flag non chiama GC anche sopra soglia e non modifica il sorgente", () => {
    vi.stubEnv("EIC_BUILD_GC", "0"); const gc = vi.fn(); vi.stubGlobal("gc", gc);
    fakeMemory(() => 4 * 1024 ** 3); const h = hooks(); h.start();
    for (let i = 0; i < 512; i++) h.parse({ id: "module.js" });
    expect(gc).not.toHaveBeenCalled(); expect(h.profile().gcEnabled).toBe(false);
    expect(h.transform("export const total = 19.32;", "entry.js")).toBeNull();
  });
  it("non richiede --expose-gc durante la sola costruzione della configurazione DEV", () => {
    vi.stubEnv("EIC_BUILD_GC", "1"); vi.stubGlobal("gc", undefined);
    expect(() => viteBuildMemoryProfile(undefined)).not.toThrow();
    const h = hooks(); expect(h.plugin.apply).toBe("build");
    expect(h.start).toThrow(/--expose-gc/);
  });
  it("esegue una GC al confine 512 sopra soglia e registra prima/dopo", () => {
    vi.stubEnv("EIC_BUILD_GC", "1"); let heap = 4 * 1024 ** 3;
    const gc = vi.fn(() => { heap = 2 * 1024 ** 3; }); vi.stubGlobal("gc", gc);
    fakeMemory(() => heap); const h = hooks(); h.start();
    for (let i = 0; i < 511; i++) h.parse({ id: "module.js" });
    expect(gc).not.toHaveBeenCalled(); h.parse({ id: "module.js" });
    expect(gc).toHaveBeenCalledOnce(); expect(h.profile().gcCollections).toBe(1);
    expect(h.profile().gcHistory[0]).toMatchObject({ parsed: 512, heapBefore: 4 * 1024 ** 3, heapAfter: 2 * 1024 ** 3 });
    expect(h.transform("export const total = 19.32;", "entry.js")).toBeNull();
  });
  it("non forza GC sotto soglia e non crea plugin senza profilo né flag", () => {
    vi.stubEnv("EIC_BUILD_GC", "1"); const gc = vi.fn(); vi.stubGlobal("gc", gc);
    fakeMemory(() => 2 * 1024 ** 3); const h = hooks(); h.start();
    for (let i = 0; i < 1024; i++) h.parse({ id: "module.js" });
    expect(gc).not.toHaveBeenCalled(); expect(h.profile().gcCollections).toBe(0);
    vi.stubEnv("EIC_BUILD_GC", "0"); expect(viteBuildMemoryProfile(undefined)).toBeUndefined();
  });
});
