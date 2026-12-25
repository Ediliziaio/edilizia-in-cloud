/** Richiesta di Florin, 25/12/2026: i preferiti del menu stanno solo sul computer. */
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import { MobileAppGrid } from "@/components/layouts/MobileAppGrid";
import { chiaveMenu } from "@/lib/menu/menuPersonale";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "a1" }, role: "azienda_admin" }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isLoading: false, isAdmin: true }) }));
vi.mock("@/hooks/useNotifications", () => ({ useNotifications: () => ({ notifications: [] as unknown[] }) }));
vi.mock("@/hooks/useVociTelefono", () => ({ useVociTelefono: () => ({ filtra: <T,>(v: T) => v, inArrivo: false }) }));
vi.mock("@/components/silvio/SilvioVivo", () => ({ SilvioVivo: (): null => null }));

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(chiaveMenu("u1", "a1"), JSON.stringify({
    preferiti: ["/azienda/magazzino", "/azienda/tesoreria"],
    recenti: [{ k: "/azienda/magazzino", da: 2, t: 2 }, { k: "/azienda/clienti", da: 1, t: 1 }],
  }));
});

it("sul telefono niente preferiti né stelle; un preferito aperto da poco resta fra i recenti", () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><MobileAppGrid open onOpenChange={() => {}} /></MemoryRouter></QueryClientProvider>);
  expect(screen.queryByText("Preferiti")).toBeNull();
  expect(screen.queryByRole("button", { name: /preferiti/i })).toBeNull();
  const recenti = within(screen.getByRole("region", { name: "Aperti di recente" })).getAllByRole("link").map((l) => l.textContent);
  expect(recenti).toEqual(["Magazzino", "Clienti"]);
  expect(screen.getByRole("link", { name: "Chiedi a Silvio" })).toHaveAttribute("href", "/azienda/silvio-ai");
});
