import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { ConvertToCustomerDialog } from "@/components/marketing/ConvertToCustomerDialog";

const cerca = vi.hoisted(() => vi.fn());
vi.mock("@/hooks/useClientiSimili", () => ({ useClientiSimili: cerca }));
vi.mock("@/hooks/useEntityCustomFields", () => ({ useEntityCustomFields: () => ({ data: [] as unknown[], isLoading: false, isError: false }) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "a" } }) }));
vi.mock("@/components/shared/CampoIndirizzo", () => ({ CampoIndirizzo: (): null => null }));
afterEach(cleanup);

const contatto = { id: "c", first_name: "Mario", last_name: "Rossi", email: "", phone: "333 1234567", address: "", city: "", province: "", postal_code: "", fiscal_code: "", vat_number: "", company_name: "" };

it("«Converti in cliente» avvisa se il telefono è già di un cliente, senza bloccare", () => {
  cerca.mockReturnValue({ simili: [{ cliente: { id: "x", first_name: "Mario", last_name: "Rossi", phone: "+39 3331234567" }, motivi: ["telefono"] }] });
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter>
    <ConvertToCustomerDialog open onOpenChange={vi.fn()} onSuccess={vi.fn()} companyId="a" contact={contatto} />
  </MemoryRouter></QueryClientProvider>);
  expect(screen.getByText("Sembra già in anagrafica")).toBeInTheDocument();
  expect(cerca).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: "a", phone: "333 1234567", nome: "Mario Rossi" }));
  expect(screen.getByRole("button", { name: "Crea cliente" })).toBeEnabled();
});
