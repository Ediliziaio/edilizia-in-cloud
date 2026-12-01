import { afterEach, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
const stato = vi.hoisted(() => ({ insert: 0, update: 0 }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" } }) }));
vi.mock("@/components/ui/dialog", () => ({ Dialog: ({ children }: any) => <div>{children}</div>, DialogContent: ({ children }: any) => <div>{children}</div>, DialogHeader: ({ children }: any) => <div>{children}</div>, DialogTitle: ({ children }: any) => <h2>{children}</h2>, DialogFooter: ({ children }: any) => <div>{children}</div> }));
vi.mock("@/components/ui/select", () => ({ Select: ({ children, value, onValueChange, disabled }: any) => <select aria-label="Fornitore" value={value} disabled={disabled} onChange={(e) => onValueChange(e.target.value)}>{children}</select>, SelectTrigger: (): null => null, SelectValue: (): null => null, SelectContent: ({ children }: any) => <>{children}</>, SelectItem: ({ children, value }: any) => <option value={value}>{children}</option> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (table: string) => {
  if (table === "suppliers") { const q = { select: () => q, eq: () => q, order: () => q, limit: async () => ({ data: [{ id: "f1", name: "Fornitore demo" }], error: null as null }) }; return q; }
  if (table === "purchase_orders") return { insert: () => { stato.insert++; return { select: () => ({ single: async () => ({ data: { id: "oda1" }, error: null as null }) }) }; } };
  return { update: () => { stato.update++; return { eq: () => ({ eq: () => ({ select: () => ({ single: async () => stato.update === 1 ? { data: null as null, error: { message: "errore" } } : { data: { id: "t1" }, error: null as null } }) }) }) }; } };
} } }));
import { OrdinaMerceDialog } from "@/components/tickets/OrdinaMerceDialog";
afterEach(() => { cleanup(); stato.insert = 0; stato.update = 0; });
it("riprende l'aggiornamento dopo un errore senza creare un secondo ordine", async () => {
 const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
 render(<QueryClientProvider client={client}><OrdinaMerceDialog open onOpenChange={vi.fn()} ticketId="t1" orderId={null} companyId="c1" /></QueryClientProvider>);
 await screen.findByRole("option", { name: "Fornitore demo" });
 fireEvent.change(screen.getByLabelText("Fornitore"), { target: { value: "f1" } });
 fireEvent.change(screen.getByPlaceholderText(/maniglia cromata/), { target: { value: "Guarnizione" } });
 fireEvent.click(screen.getByRole("button", { name: "Crea ordine" }));
 await waitFor(() => expect(stato.update).toBe(1));
 await waitFor(() => expect(screen.getByLabelText("Fornitore")).toBeDisabled());
 fireEvent.click(screen.getByRole("button", { name: "Crea ordine" }));
 await waitFor(() => expect(stato.update).toBe(2));
 expect(stato.insert).toBe(1);
});
