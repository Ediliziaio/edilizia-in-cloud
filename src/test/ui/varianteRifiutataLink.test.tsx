import { expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import FirmaOdV from "@/pages/public/FirmaOdV";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn().mockResolvedValue({
    data: { valid: true, gia_firmato: true, status: "rifiutato" }, error: null,
  }) },
}));

it("riaprendo una variante rifiutata il cliente vede il rifiuto e non può firmare", async () => {
  render(<MemoryRouter initialEntries={["/firma-odv/prova"]}>
    <Routes><Route path="/firma-odv/:token" element={<FirmaOdV />} /></Routes>
  </MemoryRouter>);
  expect(await screen.findByRole("heading", { name: "Non approvato" })).toBeVisible();
  expect(screen.queryByText("Già firmato")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Approvo e firmo" })).not.toBeInTheDocument();
});
