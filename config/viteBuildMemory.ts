import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import type { Plugin } from "vite";

/** Profilo locale facoltativo: solo dimensioni e nomi dei moduli, mai il loro contenuto. */
export function viteBuildMemoryProfile(file: string | undefined, root = process.cwd()): Plugin | undefined {
  const gcRequested = process.env.EIC_BUILD_GC === "1";
  if (!file && !gcRequested) return undefined;
  const destination = file ? resolve(root, file) : undefined;
  const modules = new Map<string, number>();
  let transformed = 0;
  let parsed = 0;
  let peakHeap = 0;
  let peakRss = 0;
  let collectGarbage: (() => void) | undefined;
  const gcHistory: Array<{ parsed: number; heapBefore: number; heapAfter: number; rssBefore: number; rssAfter: number; pauseMs: number }> = [];
  const started = Date.now();
  const save = (phase: string, lastModule?: string) => {
    const memory = process.memoryUsage();
    peakHeap = Math.max(peakHeap, memory.heapUsed);
    peakRss = Math.max(peakRss, memory.rss);
    if (!destination) return;
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, JSON.stringify({
      phase, elapsedMs: Date.now() - started, transformed, parsed,
      runtime: { node: process.version, bun: process.versions.bun ?? null },
      lastModule: lastModule && relative(root, lastModule),
      heapUsed: memory.heapUsed, rss: memory.rss, peakHeap, peakRss,
      gcEnabled: gcRequested, gcThresholdBytes: 3 * 1024 ** 3,
      gcCollections: gcHistory.length, gcHistory,
      largestModules: [...modules].sort((a, b) => b[1] - a[1]).slice(0, 40)
        .map(([id, bytes]) => ({ id: relative(root, id), bytes })),
    }, null, 2));
  };
  return {
    name: "local-build-memory-profile", apply: "build", enforce: "post",
    buildStart() {
      // Solo quando Vite applica il plugin di build: il DEV resta utilizzabile
      // anche senza --expose-gc, e il flag assente non forza mai una raccolta.
      if (gcRequested) {
        const gc = (globalThis as typeof globalThis & { gc?: () => void }).gc;
        if (typeof gc !== "function") throw new Error("EIC_BUILD_GC=1 richiede Node avviato con --expose-gc");
        collectGarbage = gc;
      }
      save("start");
    },
    transform(code, id) {
      transformed++;
      if (code.length > 100_000) modules.set(id, Buffer.byteLength(code));
      if (transformed % 128 === 0) save("transform", id);
      return null;
    },
    moduleParsed(info) {
      parsed++;
      if (collectGarbage && parsed % 512 === 0) {
        const before = process.memoryUsage();
        if (before.heapUsed > 3 * 1024 ** 3) {
          const begin = Date.now();
          collectGarbage();
          const after = process.memoryUsage();
          peakHeap = Math.max(peakHeap, before.heapUsed, after.heapUsed);
          peakRss = Math.max(peakRss, before.rss, after.rss);
          gcHistory.push({ parsed, heapBefore: before.heapUsed, heapAfter: after.heapUsed, rssBefore: before.rss, rssAfter: after.rss, pauseMs: Date.now() - begin });
          save("collected", info.id);
        }
      }
      if (parsed % 128 === 0) save("parse", info.id);
    },
    buildEnd(error) { save(error ? "failed" : "transformed"); },
    generateBundle() { save("generated"); },
    closeBundle() { save("closed"); },
  };
}
