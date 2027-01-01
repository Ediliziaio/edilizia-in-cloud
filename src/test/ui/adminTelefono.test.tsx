/**
 * Il superadmin dal telefono (01/01/2027): la barra in basso copriva «Salva» del preventivo, e cinque
 * tabelle si leggevano solo trascinandole di lato.
 */
import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { AdminBottomNav } from "@/components/admin/AdminBottomNav";
import { ElencoTabella } from "@/components/admin/ai-shared/ElencoTabella";

const telefono = vi.hoisted(() => ({ si: false }));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => telefono.si }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ role: "super_admin" }) }));
vi.mock("@/hooks/useAdminSidebarBadges", () => ({ useAdminSidebarBadges: () => ({ data: { openTickets: 12 } }) }));
afterEach(() => { telefono.si = false; });

const righe = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i), nome: `Voce ${i}` }));
const elenco = (n: number) => render(<ElencoTabella nome="Prova" righe={righe(n)} chiave={(r) => r.id} colonne={[{ titolo: "Nome", cella: (r) => r.nome }]} />);

describe("superadmin da telefono", () => {
  it("in basso ci sono quattro voci, senza l'AI", () => {
    render(<MemoryRouter initialEntries={["/admin/aziende"]}><AdminBottomNav /></MemoryRouter>);
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("aria-label"))).toEqual(["Oggi", "Aziende", "Assistenza", "App"]);
    expect(screen.getByRole("link", { name: "Aziende" })).toHaveAttribute("aria-current", "page");
  });

  it("le barre in basso spariscono quando la pagina ha un piede suo", () => {
    for (const f of ["src/components/admin/AdminBottomNav.tsx", "src/components/layouts/MobileBottomNav.tsx"])
      expect(readFileSync(f, "utf8")).toMatch(/\n\s+data-nav-telefono\n/);
    expect(readFileSync("src/index.css", "utf8")).toContain("body:has([data-piede-telefono]) [data-nav-telefono] { display: none !important; }");
  });

  it("un elenco si disegna una volta sola, nella forma che si vede", () => {
    const computer = elenco(3);
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getAllByText("Voce 1")).toHaveLength(1);
    computer.unmount();
    telefono.si = true;
    elenco(3);
    expect(screen.getByRole("list", { name: "Prova" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getAllByText("Voce 1")).toHaveLength(1);
  });
});
