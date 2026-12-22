import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

// Con due copie di prosemirror-model i pulsanti degli elenchi si rompono in tutti gli editor di testo (22/12/2026).
it("gli editor di testo usano una copia sola della libreria del documento", () => {
  const copie = new Set([...readFileSync("bun.lock", "utf8").matchAll(/"prosemirror-model@([\d.]+)"/g)].map(m => m[1]));
  const dedupe = /dedupe:\s*\[([\s\S]*?)\]/.exec(readFileSync("vite.config.ts", "utf8"))?.[1] ?? "";
  expect(copie.size === 1 || dedupe.includes('"prosemirror-model"')).toBe(true);
});
