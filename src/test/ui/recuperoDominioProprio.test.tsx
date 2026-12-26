/** Il link di recupero sul dominio proprio: vale il codice, non chi era già dentro. */
import { StrictMode } from "react";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({
  verifyOtp: vi.fn(), getSession: vi.fn(async () => ({ data: { session: { user: { id: "altro" } } } })),
  onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: () => {} } } })),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth } }));
vi.mock("@/components/auth/accesso/useMarchioAccesso", () => ({ useMarchioAccesso: () => ({ azienda: null as null, inAttesa: false }) }));
import ResetPassword from "@/pages/auth/ResetPassword";

const apri = () => render(<StrictMode><MemoryRouter><ResetPassword /></MemoryRouter></StrictMode>);
beforeEach(() => {
  auth.verifyOtp.mockReset();
  window.history.replaceState(null, "", "/reset-password#token_hash=abc&type=recovery");
});

it("codice buono: una sola verifica, si sceglie la password e il codice sparisce dall'indirizzo", async () => {
  auth.verifyOtp.mockResolvedValue({ error: null });
  apri();
  expect(await screen.findByRole("heading", { name: "Nuova password" })).toBeInTheDocument();
  expect(auth.verifyOtp).toHaveBeenCalledTimes(1);
  expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "abc", type: "recovery" });
  expect(window.location.hash).toBe("");
});

it("codice scaduto: link non valido anche se qualcun altro è già dentro", async () => {
  auth.verifyOtp.mockResolvedValue({ error: new Error("expired") });
  apri();
  expect(await screen.findByText("Questo link non vale più")).toBeInTheDocument();
});
