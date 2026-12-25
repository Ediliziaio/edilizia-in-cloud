import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSettingsGroups } from "@/lib/impostazioni/navigazioneImpostazioni";
import type { Permissions } from "@/hooks/usePermissions";
import type { StatoPiano } from "@/lib/impostazioni/pianoImpostazioni";

const piano: StatoPiano = { tuttoVisibile: true, pianoLimitato: false, moduloIncluso: () => true, livelloFunzione: () => "enabled" };
const permissions = { isAdmin: true, isLoading: false } as Permissions;

describe("Ordine delle sezioni nelle impostazioni", () => {
  it.each([false, true])("cinque gruppi, sempre nello stesso ordine (mobile: %s)", (mobile) => {
    const gruppi = buildSettingsGroups(true, permissions, piano, mobile);
    expect(gruppi.map((g) => g.label)).toEqual(["Azienda e persone", "Cantieri", "Preventivi e vendite", "Soldi", "Avanzate"]);
    expect(gruppi.flatMap((g) => g.items).filter((v) => v.to === "/azienda/impostazioni/persone")).toHaveLength(1);
  });
  it.each([
    "src/components/impostazioni/MenuImpostazioni.tsx",
    "src/pages/azienda/settings/SettingsMobileHub.tsx",
  ])("%s usa la stessa classificazione delle voci", (file) => {
    expect(readFileSync(file, "utf8")).toContain("useGruppiImpostazioni()");
    expect(readFileSync("src/hooks/useGruppiImpostazioni.ts", "utf8")).toContain("buildSettingsGroups(permissions.isAdmin, permissions, piano, isMobile)");
  });
});
