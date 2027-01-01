import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { QueueTab } from "@/components/admin/silvio-hub/QueueTab";

const riga = (id: string, status: string) => ({
  id, status, action_type: `azione-${id}`, scheduled_for: "2026-12-28T09:00:00Z", created_at: "2026-12-28T09:00:00Z", attempts: 0,
  max_attempts: 3, last_error: null as string | null, workflow_run_id: null as string | null, initiated_by: "workflow", payload: { subject: "Benvenuti", body: "Testo della bozza" },
});
vi.mock("@/integrations/supabase/client", () => {
  const q: Record<string, unknown> = {};
  for (const m of ["select", "order", "limit", "eq"]) q[m] = () => q;
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [riga("a", "awaiting_approval"), riga("b", "done")], error: null }).then(ok);
  return { supabase: { from: () => q, rpc: vi.fn() } };
});
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => async () => true }));

it("una bozza in attesa si apre e si legge; un'azione fatta no", async () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><QueueTab /></MemoryRouter></QueryClientProvider>);
  await screen.findAllByText("azione-a");
  const frecce = screen.getAllByRole("button", { name: /dettagli/i });
  expect(frecce).toHaveLength(1); // solo la bozza, e una volta sola: si disegna la forma che si vede
  fireEvent.click(frecce[0]);
  expect(screen.getAllByText("Testo della bozza").length).toBeGreaterThan(0);
  expect(screen.getAllByRole("button", { name: "Copia il testo" }).length).toBeGreaterThan(0);
});
