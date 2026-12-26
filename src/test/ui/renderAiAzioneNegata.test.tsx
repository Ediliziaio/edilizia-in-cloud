import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";

// Render AI: la guardia delle 64 rotte e l'aggancio nelle edge function.
const stato = vi.hoisted(() => ({ azioni: { read: true, genera: true, gestisci: true, hasOverride: false, loading: false } }));
vi.mock("@/hooks/useRenderAiAuthorization", () => ({ useRenderAiAuthorization: () => stato.azioni }));
import { RenderAiAzione } from "@/components/render/RenderAiAzione";

describe("RenderAiAzione", () => {
  beforeEach(() => { stato.azioni = { read: true, genera: true, gestisci: true, hasOverride: false, loading: false }; });
  it("attende il controllo prima di montare una pagina senza accesso verificato", () => {
    stato.azioni = { ...stato.azioni, genera: false, loading: true };
    const pagina = <RenderAiAzione azione="genera"><p>progetto</p></RenderAiAzione>;
    const { rerender } = render(pagina);
    expect(screen.queryByText("progetto")).toBeNull();
    expect(screen.getByRole("status")).toBeTruthy();
    stato.azioni = { ...stato.azioni, genera: true, loading: false };
    rerender(<RenderAiAzione azione="genera"><p>progetto</p></RenderAiAzione>);
    expect(screen.getByText("progetto")).toBeTruthy();
  });
  it("senza «nega» mostra la pagina", () => {
    render(<RenderAiAzione azione="genera"><p>pagina</p></RenderAiAzione>);
    expect(screen.getByText("pagina")).toBeTruthy();
  });
  it("generare negata: la pagina «nuovo» lo dice, le gallerie restano", () => {
    stato.azioni = { ...stato.azioni, genera: false };
    render(<><RenderAiAzione azione="genera"><p>nuovo</p></RenderAiAzione><RenderAiAzione azione="read"><p>galleria</p></RenderAiAzione></>);
    expect(screen.queryByText("nuovo")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/Generazione dei render non consentita/);
    expect(screen.getByText("galleria")).toBeTruthy();
  });
});

describe("aggancio", () => {
  const rotte = readFileSync("src/routes/companyRoutes.tsx", "utf8");
  it("ogni rotta Render AI passa dalla guardia, e le pagine che creano chiedono «genera»", () => {
    const righe = rotte.split("\n").filter(r => r.includes('withCompanyPermission("canViewRenderAi", <FeatureRoute featureKey="render_ai">'));
    expect(righe.length).toBeGreaterThan(60);
    for (const r of righe) expect(r).toMatch(/<RenderAiAzione azione="(read|genera)">/);
    for (const r of righe.filter(r => /path="[^"]*\/(new|nuova|modifica)"/.test(r))) expect(r).toContain('azione="genera"');
  });
  it.each(["bathroom", "facade", "floor", "pergola", "pool", "roof", "room", "shutter", "technical"].map(n => `generate-${n}-render`).concat(["generate-render"]))(
    "%s chiede il «nega» insieme all'accesso all'azienda", nome => {
      const sorgente = readFileSync(`supabase/functions/${nome}/index.ts`, "utf8");
      const accessi = sorgente.match(/const allowed = await canAccessCompany\(/g) ?? [];
      expect(accessi.length).toBeGreaterThan(0);
      expect((sorgente.match(/&& await renderAIConsentito\(/g) ?? []).length).toBe(accessi.length);
    });
  it.each(["planimetria-genera", "planimetria-motore"])("%s chiede il «nega»", nome => {
    expect(readFileSync(`supabase/functions/${nome}/index.ts`, "utf8")).toMatch(/renderAIConsentito\(/);
  });
});
