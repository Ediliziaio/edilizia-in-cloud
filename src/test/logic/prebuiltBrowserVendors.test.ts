import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("asset locali delle librerie Excel e PDF", () => {
  it.each([false, true])("preserva namespace, workbook, formule, valori mancanti e PDF reale (sourcemap=%s)", (sourceMap) => {
    const root = resolve(__dirname, "../../..");
    const text = execFileSync(process.execPath, ["--max-old-space-size=1536", resolve(root, "scripts/verifica-assets-browser.mjs"), ...(sourceMap ? ["--sourcemap"] : [])], { cwd: root, encoding: "utf8", timeout: 90_000, stdio: ["ignore", "pipe", "pipe"] });
    const result = JSON.parse(text.trim().split("\n").pop()!) as Record<string, unknown>;
    expect(result.excelRoundtrip).toBe(true); expect(result.missingVersusZero).toBe(true);
    expect(result.formulaMatchesOriginal).toBe(true); expect(result.pdfTextExtracted).toBe(true);
    expect(result.pdfWorkerSingleton).toBe(true); expect(result.sourceVendorsExcludedFromAst).toBe(true);
    expect(result.sourceMap).toBe(sourceMap);
  }, 100_000);
});
