import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { macroAreas } from "@/lib/sidebarConfig";

const portalPageSource = readFileSync(
  resolve(process.cwd(), "src/pages/azienda/personale/PortalePage.tsx"),
  "utf8",
);
const adminWrapperSource = readFileSync(
  resolve(process.cwd(), "src/pages/admin/AdminPortalePage.tsx"),
  "utf8",
);

describe("AdminPortalePage / PortalePage admin context", () => {
  describe("portalContext prop", () => {
    it("PortalePage espone portalContext prop con default 'azienda'", () => {
      expect(portalPageSource).toContain("portalContext?: \"azienda\" | \"admin\"");
      expect(portalPageSource).toContain('portalContext = "azienda"');
    });

    it("calcola isAdminContext derivato dal prop", () => {
      expect(portalPageSource).toContain('isAdminContext = portalContext === "admin"');
    });

    it("AdminPortalePage passa portalContext='admin' al child", () => {
      expect(adminWrapperSource).toContain('portalContext="admin"');
    });
  });

  describe("seed cantiere disabilitato in admin", () => {
    it("useState courses parte da [] in admin", () => {
      expect(portalPageSource).toMatch(
        /useState<PortalCourse\[\]>\([\s\S]+?isAdminContext \? \[\] : loadCourses/,
      );
    });

    // Fino al 22/12/2026 il blocco valeva solo per l'admin: in ogni azienda senza corsi, aprire la pagina ne salvava tre
    // finti, due già pubblicati. Ora nessuno, in nessun contesto.
    it("nessun corso di esempio, né in admin né in azienda", () => {
      expect(portalPageSource).not.toContain("defaultCourses");
      expect(portalPageSource).not.toContain("sicurezza-base");
      expect(portalPageSource.match(/savePortalCourse\(/g)).toHaveLength(1);
    });

    it("effetto localStorage skippa scrittura in admin", () => {
      // Single source of truth: DB Supabase
      const ls = portalPageSource.match(
        /if \(isAdminContext\) return;[\s\S]+?localStorage\.setItem/m,
      );
      expect(ls).not.toBeNull();
    });
  });

  describe("gestione solo nel Superadmin", () => {
    it("la gestione tiene Corsi / Builder / Pagina utente, senza le schede dell'azienda", () => {
      const tabsListBlock =
        portalPageSource.match(/<TabsList[\s\S]+?<\/TabsList>/)?.[0] ?? "";
      expect(tabsListBlock).toContain('value="corsi"');
      expect(tabsListBlock).toContain('value="builder"');
      expect(tabsListBlock).toContain('value="preview"');
      for (const scheda of ["procedure", "accessi", "persone", "riepilogo"]) {
        expect(portalPageSource).not.toContain(`value="${scheda}"`);
      }
    });

    // Dal 22/12/2026 nelle aziende i corsi si fanno in «Crea corsi» e si seguono solo in «La mia formazione».
    it("nell'azienda i corsi si seguono in un posto solo e il vecchio indirizzo ci porta", () => {
      const rotte = readFileSync(resolve(process.cwd(), "src/routes/companyRoutes.tsx"), "utf8");
      expect(rotte).toMatch(/path="corsi" element=\{withCompanyPermission\("canCreateCourses", <FeatureRoute featureKey="hr_personale"><CreaCorsiPage \/>/);
      expect(rotte).toContain('path="personale/portale" element={<Navigate to="/azienda/formazione" replace />}');
      expect(rotte).not.toContain("PortalePage");
      const formazione = macroAreas.find((area) => area.id === "area_formazione")?.items ?? [];
      expect(formazione.map((voce) => [voce.title, voce.url, voce.permissionKey])).toEqual([
        ["Crea corsi", "/azienda/corsi", "canCreateCourses"],
        ["La mia formazione", "/azienda/formazione", "canViewFormazione"],
      ]);
      expect(formazione.some((voce) => voce.hideIfPermissionKey)).toBe(false);
    });
  });

  describe("AdminPortaleDistributionBar gated su has-courses", () => {
    it("la barra grants è mostrata solo se hasCourses=true", () => {
      expect(adminWrapperSource).toContain("hasCourses");
      expect(adminWrapperSource).toContain("{hasCourses && <AdminPortaleDistributionBar");
    });

    it("query counts portal_courses scopata su PLATFORM_ADMIN", () => {
      expect(adminWrapperSource).toContain("PLATFORM_ADMIN_COMPANY_ID");
      expect(adminWrapperSource).toContain('queryKey: ["admin-portale-has-courses"]');
    });
  });

  describe("subtitle non azienda-edile", () => {
    it("AdminHeroHeader subtitle non menziona cantiere/serramenti", () => {
      const heroBlock =
        adminWrapperSource.match(/AdminHeroHeader[\s\S]+?\/>/)?.[0] ?? "";
      expect(heroBlock.toLowerCase()).not.toContain("cantiere");
      expect(heroBlock.toLowerCase()).not.toContain("dpi");
      // OK menzionare "aziende clienti" come destinatari
      expect(heroBlock).toContain("aziende clienti");
    });
  });
});
