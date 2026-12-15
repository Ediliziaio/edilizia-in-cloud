import { afterEach, describe, expect, it, vi } from "vitest";
import { createFullFvTemplate } from "@/lib/moduli-vendita/fullFvModules";
import { buildFvPreviewBase } from "@/lib/moduli-vendita/fvPreviewData";
import { renderFvPdfHtml } from "../../../supabase/functions/_shared/fvHtmlTemplate";
import { modelloFotovoltaico } from "../../../supabase/functions/_shared/modelloFotovoltaico";
// @ts-expect-error Il bundle per Deno è JavaScript generato da esbuild.
import { createFullFvTemplate as modelloMcp } from "../../../supabase/functions/platform-mcp/modelloFv.mjs";

describe("Modello di vendita FV generato da MCP", () => {
  afterEach(() => { vi.useRealTimers(); });
  it.each(["nuovo", "aziendale","aziendale-noleggio","accumulo","ampliamento","componenti","manutenzione"] as const)("usa la stessa impaginazione del wizard per %s", modelId => {
    vi.useFakeTimers({toFake:["Date"]});
    vi.setSystemTime(new Date("2026-12-15T10:00:00Z"));
    const base = { logo_url: "/azienda.png", colore_primario: "#134167" };
    const template = modelloMcp(base, "a", modelId);
    const atteso = createFullFvTemplate(base, "a", modelId);
    expect(template).toEqual(atteso);
    const snapshot = { version: 1, companyId: "a", modelId, template, capturedAt: new Date().toISOString() };
    expect(modelloFotovoltaico(snapshot, "b")).toBe(false);
    expect(modelloFotovoltaico(snapshot, "a")).toBeTruthy();
    const html = renderFvPdfHtml(buildFvPreviewBase(template));
    const app = renderFvPdfHtml(buildFvPreviewBase(atteso));
    const leggi = (s:string) => new DOMParser().parseFromString(s,"text/html");
    expect(leggi(html).body.textContent).toEqual(leggi(app).body.textContent);
    expect(leggi(html).querySelectorAll(".page").length).toBeGreaterThan(3);
  });
});
