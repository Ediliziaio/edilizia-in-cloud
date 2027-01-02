import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("Meta lead forms ownership", () => {
  const integrationsPage = readFileSync(
    resolve(process.cwd(), "src/pages/azienda/settings/SettingsIntegrations.tsx"),
    "utf8",
  );
  const leadFormsPage = readFileSync(
    resolve(process.cwd(), "src/pages/azienda/marketing/FacebookFormsPage.tsx"),
    "utf8",
  );

  it("registers Meta once in the hub and refreshes the current company after setup", () => {
    expect(integrationsPage.match(/meta: makeMetaWizardWrapper/g)).toHaveLength(1);
    expect(integrationsPage).toMatch(/meta: makeMetaWizardWrapper\(metaIntegration,[^}]+refetchIntegrations\(\);\s*queryClient.invalidateQueries\(\{ queryKey: \["integrations", companyId\]/);
    expect(integrationsPage).not.toContain("integration-meta-stats");
    expect(integrationsPage).not.toContain("Lead Meta processati");
  });

  it("allows direct Meta setup and management from lead forms", () => {
    expect(leadFormsPage).toContain("MetaIntegrationWizard");
    expect(leadFormsPage).toContain("checkMetaCredentials");
    expect(leadFormsPage).toContain("setWizardOpen(true)");
    expect(leadFormsPage).not.toContain('navigate("/azienda/impostazioni/integrazioni")');
  });
});
