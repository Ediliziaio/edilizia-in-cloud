import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("ads manager route contract", () => {
  const source = readFileSync(
    resolve(process.cwd(), "src/pages/azienda/marketing/AdsManagerBeta.tsx"),
    "utf8",
  );

  it("links the creative studio to the real pubblicita route", () => {
    expect(source).toContain("/azienda/marketing/pubblicita?tab=creativita");
    expect(source).not.toContain("/azienda/marketing/ads-manager?tab=creativita");
  });

  it("keeps a creative QA panel for Meta and Google asset readiness", () => {
    expect(source).toContain("QA creativo advertiser");
    expect(source).toContain("Google PMax");
    expect(source).toContain("Asset verticali Meta");
  });

  it("uses provider-specific conversion wording in the campaign wizard", () => {
    expect(source).toContain("Landing page con GCLID - migliore attribuzione");
    expect(source).toContain("Lead form Google - più volume");
    expect(source).toContain("Modulo Meta nativo - più fluido da mobile");
    expect(source).toContain('conversionPlace: initialPlatform === "google" ? "landing_page"');
    expect(source).toContain("conversionPlaceLabel(state.conversionPlace, state.platform)");
  });

  it("explains Meta audiences and Google intent targeting separately", () => {
    // Dal 25/12/2026 la spiegazione sta in un componente suo, in parole semplici.
    expect(source).toContain("<GuidaPubblici");
    const guida = readFileSync(resolve(process.cwd(), "src/components/ads/GuidaPubblici.tsx"), "utf8");
    expect(guida).toContain('t("Su Facebook e Instagram")');
    expect(guida).toContain('t("Su Google")');
    expect(guida).toContain("Qui ti trova chi sta già cercando");
  });
});
