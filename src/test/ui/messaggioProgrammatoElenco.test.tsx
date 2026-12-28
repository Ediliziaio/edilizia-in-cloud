import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { BulkScheduleWizard } from "@/components/automazioni/BulkScheduleWizard";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "demo" }, user: { id: "u" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ insert: async (): Promise<{ error: null }> => ({ error: null }) }) },
}));
afterEach(cleanup);

// Difetto 74: dopo «Crea e accendi» l'elenco di Impostazioni → Notifiche restava com'era.
it.each(["settings-notifiche-bulk-flows", "automation-flows"])("dopo «Crea e accendi» si rilegge %s", async (chiave) => {
  const leggi = vi.fn(async () => [] as string[]);
  function Elenco(): null {
    useQuery({ queryKey: [chiave, "demo"], queryFn: leggi });
    return null;
  }
  const chiudi = vi.fn();
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}><Elenco /><BulkScheduleWizard open onClose={chiudi} /></QueryClientProvider>);
  await vi.waitFor(() => expect(leggi).toHaveBeenCalledTimes(1));

  fireEvent.click(screen.getByRole("button", { name: /Salta|Parti da zero|da zero/i }));
  fireEvent.change(screen.getAllByRole("textbox")[0], { target: { value: "Prova" } });
  for (let passo = 1; passo < 4; passo += 1) fireEvent.click(screen.getByRole("button", { name: /Avanti/ }));
  fireEvent.click(screen.getByRole("button", { name: /Crea e accendi/ }));

  await vi.waitFor(() => expect(leggi).toHaveBeenCalledTimes(2));
  expect(chiudi).toHaveBeenCalled();
});
