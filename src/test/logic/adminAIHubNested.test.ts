import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const leggi = (file: string) => readFileSync(`${process.cwd()}/src/pages/admin/ai/${file}.tsx`, "utf8");
const hub = leggi("AdminAIHub");
const sezioni = { operate: leggi("AIOperatePage"), monitor: leggi("AIMonitorPage"), config: leggi("AIConfigPage"), memoria: leggi("AdminAIMemoryPage") };

describe("AdminAIHub: una testata sola, sezioni e sotto-sezioni nell'indirizzo", () => {
  it("titolo e schede li mette solo la pagina contenitore", () => {
    expect(hub).toContain('<PaginaAzienda titolo="Intelligenza Artificiale"');
    for (const sezione of Object.values(sezioni)) {
      expect(sezione).not.toContain("<PaginaAzienda");
      expect(sezione).not.toMatch(/<h1|AIPageHeader|p-4 md:p-6/);
    }
  });

  it("le memorie hanno nomi diversi: clienti nella scheda, del team nella sotto-sezione", () => {
    expect(hub).toContain('label: "Memoria Clienti"');
    expect(sezioni.operate).toContain('label: "Memoria"');
  });

  it("la scheda sta in «section», la sotto-sezione in «tab», e cambiando scheda «tab» si azzera", () => {
    expect(hub).toContain('searchParams.get("section")');
    expect(hub).toMatch(/next\.set\("section", tab\)[\s\S]+next\.delete\("tab"\)/);
    for (const nome of ["operate", "monitor", "config"] as const) {
      expect(sezioni[nome]).toContain('searchParams.get("tab")');
      expect(sezioni[nome]).toContain('params.set("tab", v)');
      expect(sezioni[nome]).toContain("value={activeTab}");
      expect(sezioni[nome]).toContain("onValueChange={handleTabChange}");
    }
  });

  it("i rimandi tra le sezioni restano dentro /admin/ai", () => {
    for (const nome of ["operate", "monitor", "config"] as const) {
      const rimandi = [...sezioni[nome].matchAll(/to: "([^"]+)"/g)].map((m) => m[1]);
      expect(rimandi.length).toBeGreaterThan(0);
      for (const to of rimandi) expect(to).toMatch(/^\/admin\/ai\?(section=(monitor|config)&)?tab=[a-z-]+$/);
    }
  });
});
