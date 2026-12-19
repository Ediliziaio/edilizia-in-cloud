import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { OutreachSequences } from "@/components/admin/outreach/OutreachSequences";

/** Il cestino eliminava al primo clic, a cascata: iscrizioni, coda e storico di una sequenza da 31.139 contatti. */
const { eliminate } = vi.hoisted(() => ({ eliminate: [] as string[] }));

vi.mock("@/integrations/supabase/client", () => {
  const righe: Record<string, unknown[]> = {
    outreach_sequences: [{ id: "s1", name: "Grande", status: "paused", description: null, created_at: "2026-09-01", brand_id: null }],
  };
  const from = (tabella: string) => {
    let cancella = false;
    const q: Record<string, unknown> = {};
    for (const m of ["select", "order", "in", "limit"]) q[m] = () => q;
    q.delete = () => { cancella = true; return q; };
    q.eq = (_c: string, v: string) => { if (cancella) eliminate.push(`${tabella}:${v}`); return q; };
    q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: righe[tabella] ?? [], error: null, count: 0 }).then(ok);
    return q;
  };
  const rpc = async () => ({ data: [{ sequence_id: "s1", nome: "Grande", stato: "paused", iscritti: 31139, contattati: 374, messaggi_programmati: 30918, messaggi_inviati: 400 }], error: null as unknown });
  return { supabase: { from, rpc } };
});

afterEach(cleanup);

it("il cestino chiede conferma dicendo cosa si perde; solo la conferma elimina", async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter><OutreachSequences companyId="c" /></MemoryRouter>
    </QueryClientProvider>,
  );
  // I numeri stanno in colonna: si aspetta che arrivi il riepilogo della campagna.
  await screen.findByText("31.139");
  fireEvent.click(screen.getByTitle("Elimina sequenza"));
  expect((await screen.findByRole("alertdialog")).textContent).toContain("31.139 iscrizioni, 30.918 email in coda");
  expect(eliminate).toEqual([]);
  fireEvent.click(screen.getByText("Annulla"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  expect(eliminate).toEqual([]);

  fireEvent.click(screen.getByTitle("Elimina sequenza"));
  fireEvent.click(await screen.findByRole("button", { name: "Elimina sequenza", hidden: false }));
  await waitFor(() => expect(eliminate).toEqual(["outreach_sequences:s1"]));
});
