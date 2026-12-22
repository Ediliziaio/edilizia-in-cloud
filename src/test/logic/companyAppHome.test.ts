import { describe, expect, it } from "vitest";
import { COMPANY_APP_HOME, destinazioneSenzaAccesso, getRoleHomePath } from "@/lib/auth/appHome";

describe("company app home redirects", () => {
  it("porta gli accessi aziendali alla pagina Attivita", () => {
    expect(COMPANY_APP_HOME).toBe("/azienda/attivita");
    expect(getRoleHomePath("company_admin")).toBe("/azienda/attivita");
    expect(getRoleHomePath("company_staff")).toBe("/azienda/attivita");
    expect(getRoleHomePath("call_center")).toBe("/azienda/attivita");
    expect(getRoleHomePath("multi_company_user")).toBe("/azienda/attivita");
    // 13/7/2026: portale /venditore ELIMINATO — il venditore entra nell'app
    // azienda normale coi soli moduli dei suoi permessi. Guardia di
    // regressione: non deve MAI tornare "/venditore".
    expect(getRoleHomePath("salesperson")).toBe("/azienda/attivita");
  });

  it("mantiene separate le altre aree operative", () => {
    expect(getRoleHomePath("super_admin")).toBe("/admin");
    expect(getRoleHomePath("platform_support")).toBe("/admin");
    expect(getRoleHomePath("customer")).toBe("/cliente");
    expect(getRoleHomePath("employee")).toBe("/campo");
    expect(getRoleHomePath("subcontractor")).toBe("/campo");
    expect(getRoleHomePath("referrer")).toBe("/partner");
    expect(getRoleHomePath("accountant")).toBe("/commercialista");
  });

  it("l'avviso sull'esito di una richiesta apre a ognuno le sue ferie", () => {
    expect(destinazioneSenzaAccesso("company_staff", "/campo/ferie")).toBe("/azienda/attivita?stato=ferie");
    expect(destinazioneSenzaAccesso("company_admin", "/campo")).toBe("/azienda/attivita");
    expect(destinazioneSenzaAccesso("accountant", "/campo/ferie")).toBe("/commercialista");
  });
});
