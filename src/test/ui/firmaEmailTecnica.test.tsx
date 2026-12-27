import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { emailVera } from "@/lib/preventivatore/selezionaCliente";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" }, effectiveCompany: { id: "c1" }, role: "azienda_admin" }) }));
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "is", "in", "order", "limit", "not"]) q[m] = () => q;
  q.maybeSingle = async () => ({ data: null as null, error: null as null });
  q.then = (ok: (v: unknown) => void) => ok({ data: [], error: null });
  return { supabase: { from: () => q, rpc: async () => ({ data: null as null, error: null as null }), functions: { invoke: vi.fn() } } };
});
import { OrderSignatureCard } from "@/components/orders/OrderSignatureCard";

const apri = async (email: string) => {
  const vista = render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><OrderSignatureCard orderId="o1" customerEmail={email} customerName="Anna" /></QueryClientProvider>);
  const pulsanti = await screen.findAllByRole("button");
  fireEvent.click(pulsanti[pulsanti.length - 1]);
  const valore = (document.querySelector('input[type="email"]') as HTMLInputElement).value;
  vista.unmount();
  return valore;
};

it("chiedendo la firma, l'indirizzo tecnico di chi non ha email non viene proposto", async () => {
  expect(await apri("cliente-1@no-email.ediliziaincloud.local")).toBe("");
  expect(await apri("anna@example.com")).toBe("anna@example.com");
  expect(emailVera("cliente-1@no-email.ediliziaincloud.local")).toBeNull();
});
