import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Company integrations hub scope", () => {
  const integrationsPage = readFileSync(
    resolve(process.cwd(), "src/pages/azienda/settings/SettingsIntegrations.tsx"),
    "utf8",
  );

  it("does not expose platform billing providers to company users", () => {
    // Guard sul BILLING di piattaforma (la config Stripe del SaaS stesso). NON vieta
    // StripePaymentsCard = Stripe Connect per gli INCASSI dell'azienda (feature legittima,
    // aggiunta dopo: "incassi con markup"). Quindi niente più ban assoluto su "Stripe".
    expect(integrationsPage).not.toContain("stripe-config-status");
    expect(integrationsPage).not.toContain('key: "stripe"');
  });

  it("requires a selected customer before treating Google Ads as ready", () => {
    const card = readFileSync(resolve(process.cwd(), "src/components/integrations/GoogleAdsConnectionCard.tsx"), "utf8");
    expect(card).toContain("(isConnected && !connection?.customer_id)");
    expect(card).toContain('isReady = connection?.status === "connected" && !!connection?.customer_id');
    expect(card).toContain("isConnected && needsCustomerSelection &&");
  });

  it("routes each Google asset to one dedicated popup in the unified grid", () => {
    for (const entry of [
      '"google-business": GbpPopupContent',
      '"google-ads": GoogleAdsPopupContent',
      '"google-drive": GoogleDrivePopup',
    ]) {
      expect(integrationsPage.split(entry)).toHaveLength(2);
    }
  });
});
