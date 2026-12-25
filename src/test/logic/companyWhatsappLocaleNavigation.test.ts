import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { macroAreas, marketingNavItems } from "@/lib/sidebarConfig";
import { voceSidebarAttiva } from "@/lib/sidebarAttiva";

const path = "/azienda/whatsapp-locale";
const routes = readFileSync("src/routes/companyRoutes.tsx", "utf8");

describe("Navigazione aziendale WhatsApp QR Code", () => {
  it("offers a dedicated communication entry with the same permission in both menus", () => {
    const area = macroAreas.find((a) => a.id === "area_automazioni")!;
    const local = area.items.filter((item) => item.url === path);
    expect(local).toHaveLength(1);
    expect(local[0]).toMatchObject({
      title: "WhatsApp QR Code",
      permissionKey: "canViewMarketingWhatsapp",
    });
    // Locale is enabled independently from the Meta feature entitlement.
    expect(local[0].featureKey).toBeUndefined();
    const metaIndex = area.items.findIndex((item) =>
      item.url === "/azienda/whatsapp"
    );
    expect(area.items[metaIndex + 1]).toBe(local[0]);
    expect(marketingNavItems.filter((item) => item.url === path)).toEqual([
      expect.objectContaining({
        title: "WhatsApp QR Code",
        permissionKey: "canViewMarketingWhatsapp",
        subcategory: "mkt_comunicazione",
      }),
    ]);
  });

  it("loads one permission-gated local route without the Meta feature wrapper", () => {
    expect(routes).toContain(
      'lazy(() => import("@/pages/azienda/whatsapp/CompanyWhatsappLocalePage"))',
    );
    const localRoutes = routes.split(/<Route\b/).filter((route) =>
      /^\s*path="whatsapp-locale"/.test(route)
    );
    expect(localRoutes).toHaveLength(1);
    const route = localRoutes[0].split("\n")[0];
    expect(route).toContain(
      // Il terzo argomento (canEnterLocale) aggiunge il controllo per azione, non lo sostituisce.
      'withCompanyPermission("canViewMarketingWhatsapp", <CompanyWhatsappLocalePage />',
    );
    expect(route).toMatch(/<CompanyWhatsappLocalePage \/>(\)|, canEnterLocale\))/);
    expect(route).not.toContain("FeatureRoute");
  });

  it("highlights the local hub across query tabs without highlighting Meta", () => {
    const urls = macroAreas.flatMap((area) =>
      area.items.map((item) => item.url)
    );
    expect(voceSidebarAttiva(path, path, "?tab=numeri", urls)).toBe(true);
    expect(voceSidebarAttiva(path, path, "?tab=conversazioni", urls)).toBe(
      true,
    );
    expect(voceSidebarAttiva("/azienda/whatsapp", path, "?tab=numeri", urls))
      .toBe(false);
  });
});
