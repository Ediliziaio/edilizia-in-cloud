/**
 * La scadenza scelta nel calendario è quella che si salva (23/12/2026).
 * Il calendario dà la mezzanotte italiana: con `toISOString()` diventava il giorno prima, a qualunque ora.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { format } from "date-fns";
import { expect, it, vi } from "vitest";

process.env.TZ = "Europe/Rome";

const leggi = vi.hoisted(() => vi.fn(async (): Promise<{ data: unknown[] | null; error: unknown }> => ({ data: [], error: null })));
const salvati = vi.hoisted(() => [] as Array<Record<string, unknown>>);
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "utente" } }) }));
vi.mock("@/integrations/supabase/client", () => {
  const tabella = {
    select: () => tabella,
    eq: () => tabella,
    order: leggi,
    insert: async (riga: Record<string, unknown>) => { salvati.push(riga); return { error: null as null }; },
  };
  return { supabase: { from: () => tabella, storage: { from: () => ({ upload: async () => ({ error: null as null }) }) } } };
});

import { ExternalTeamAttachments } from "@/components/employees/ExternalTeamAttachments";

it("il documento di una ditta scade il giorno scelto, non quello prima", async () => {
  expect(new Date("2026-12-23T00:00:00").toISOString(), "senza il fuso italiano la prova non dice niente").toBe("2026-12-22T23:00:00.000Z");
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ExternalTeamAttachments team={{ id: "squadra", name: "Ditta di prova" }} open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
  fireEvent.change(document.querySelector('input[type="file"]')!, {
    target: { files: [new File(["x"], "durc.pdf", { type: "application/pdf" })] },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Seleziona data" }));

  const scelto = `${format(new Date(), "yyyy-MM")}-15`;
  fireEvent.click(document.querySelector(`[data-day="${scelto}"] button`)!);
  expect(await screen.findByText(scelto.split("-").reverse().join("/"))).toBeTruthy();

  fireEvent.click(screen.getByText("Carica", { selector: "button" }));
  await waitFor(() => expect(salvati).toHaveLength(1));
  expect(salvati[0].expiry_date).toBe(scelto);
}, 30_000);

it.each([
  { caso: "errore di lettura", data: null, error: new Error("dettaglio tecnico riservato") },
  { caso: "risposta senza elenco", data: null, error: null },
])("distingue $caso da una squadra senza documenti e permette di riprovare", async ({ data, error }) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  leggi.mockResolvedValueOnce({ data, error });
  render(
    <QueryClientProvider client={client}>
      <ExternalTeamAttachments team={{ id: "squadra", name: "Ditta di prova" }} open onOpenChange={() => {}} />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare i documenti.");
  expect(screen.queryByText("Nessun documento caricato.")).toBeNull();
  expect(screen.queryByText(/dettaglio tecnico riservato/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Nessun documento caricato.")).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});
