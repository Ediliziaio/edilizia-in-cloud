import { describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { ScriviRapportiniScegliCommessa } from "@/components/orders/ScriviRapportiniScegliCommessa";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "c1" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ canEditOrders: true, canViewCosts: true }) }));
vi.mock("@/hooks/useCompanyCustomers", () => ({ useCompanyCustomers: () => ({ data: [] as never[] }) }));
vi.mock("@/hooks/useSubscriptionLimits", () => ({ useSubscriptionLimits: () => ({ canCreateOrder: true, isLoading: false }) }));
const apri = () => render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><ScriviRapportiniScegliCommessa /></QueryClientProvider></MemoryRouter>);

vi.mock("@/components/orders/CommessaCombobox", () => ({
  CommessaCombobox: ({ onChange }: { onChange: (id: string | null) => void }) => (
    <button type="button" onClick={() => onChange("commessa-7")}>Scegli COM-7</button>
  ),
}));
vi.mock("@/components/orders/RapportiniUfficio", () => ({
  RapportiniUfficio: ({ orderId, aperta, onApertaChange }: { orderId: string; aperta?: boolean; onApertaChange?: (v: boolean) => void }) =>
    aperta ? <div role="dialog" aria-label="Finestra rapportini">Rapportini su {orderId}<button type="button" onClick={() => onApertaChange?.(false)}>Chiudi</button></div> : null,
}));

describe("Commesse → Rapportini: «Scrivi rapportini» con la scelta della commessa", () => {
  it("prima si sceglie la commessa, poi si apre la finestra del rapportino su quella commessa", async () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    const continua = screen.getByRole("button", { name: "Continua" });
    expect(continua).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Scegli COM-7" }));
    fireEvent.click(continua);
    expect(await screen.findByRole("dialog", { name: "Finestra rapportini" })).toHaveTextContent("Rapportini su commessa-7");
  });

  it("chiusa la finestra, la volta dopo la commessa va scelta di nuovo", async () => {
    apri();
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    fireEvent.click(screen.getByRole("button", { name: "Scegli COM-7" }));
    fireEvent.click(screen.getByRole("button", { name: "Continua" }));
    await screen.findByRole("dialog", { name: "Finestra rapportini" });
    fireEvent.click(screen.getByRole("dialog", { name: "Finestra rapportini" }).querySelector("button")!);
    expect(screen.queryByRole("dialog", { name: "Finestra rapportini" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Scrivi rapportini" }));
    expect(screen.getByRole("button", { name: "Continua" })).toBeDisabled();
  });
});
