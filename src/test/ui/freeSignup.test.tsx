import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import FreeSignup from "@/pages/FreeSignup";
import { FreeUpgrade } from "@/components/billing/FreeUpgrade";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  signUp: vi.fn(),
  rpc: vi.fn(),
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: mocks.auth }));
vi.mock(
  "@/integrations/supabase/client",
  () => ({ supabase: { auth: { signUp: mocks.signUp }, rpc: mocks.rpc } }),
);
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}
it("richiede la verifica email senza creare l'azienda o chiedere carta e piano", async () => {
  mocks.auth.mockReturnValue({ user: null, role: null, isLoading: false });
  mocks.signUp.mockResolvedValue({ data: { session: null }, error: null });
  render(
    <MemoryRouter>
      <FreeSignup />
    </MemoryRouter>,
  );
  fill("Email di lavoro", "demo@example.invalid");
  fill("Password", "test-registration");
  fireEvent.click(screen.getByRole("button", { name: "Conferma email" }));
  expect(await screen.findByText("Controlla la tua email")).toBeTruthy();
  expect(mocks.signUp).toHaveBeenCalledTimes(1);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("invia solo i campi aziendali e mantiene i dati dopo un errore", async () => {
  mocks.auth.mockReturnValue({
    user: { id: "a", email: "demo@example.invalid" },
    role: null,
    isLoading: false,
  });
  mocks.rpc.mockResolvedValue({ error: { message: "test" }, data: null });
  render(
    <MemoryRouter>
      <FreeSignup />
    </MemoryRouter>,
  );
  fill("Nome", "Ada");
  fill("Cognome", "Rossi");
  fill("Ragione sociale", "Demo");
  fireEvent.click(screen.getByRole("button", { name: "Crea azienda" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(mocks.rpc).toHaveBeenCalledWith("start_free_workspace", {
    company_name: "Demo",
    given_name: "Ada",
    family_name: "Rossi",
  });
  expect(screen.getByDisplayValue("Demo")).toBeTruthy();
});
it("un account esistente può rientrare senza creare un altro tenant", () => {
  mocks.auth.mockReturnValue({
    user: { id: "a" },
    role: "company_admin",
    isLoading: false,
  });
  render(
    <MemoryRouter>
      <FreeSignup />
    </MemoryRouter>,
  );
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.getByRole("link").getAttribute("href")).toBe("/login");
});
it("i messaggi contestuali distinguono gli import dai collegamenti", () => {
  render(
    <MemoryRouter>
      <FreeUpgrade feature="bank_psd2" />
      <FreeUpgrade feature="sdi_live" />
    </MemoryRouter>,
  );
  expect(screen.getByText(/importare gli estratti conto/)).toBeTruthy();
  expect(screen.getByText(/importare le fatture emesse e ricevute/))
    .toBeTruthy();
  expect(screen.getAllByRole("link")).toHaveLength(2);
});
