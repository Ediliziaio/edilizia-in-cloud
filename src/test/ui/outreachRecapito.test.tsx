import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { OutreachRecapito } from "@/components/admin/outreach/OutreachRecapito";

const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));

function apri() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><OutreachRecapito companyId="test" /></QueryClientProvider>);
}

it("distingue errore e assenza di attività e permette di riprovare", async () => {
  rpc.mockResolvedValueOnce({ error: new Error() }).mockResolvedValueOnce({ data: { per_casella: [] } });
  apri();
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile caricare");
  expect(screen.queryByText(/Nessuna attività/)).toBeNull();
  fireEvent.click(screen.getByText("Riprova"));
  expect(await screen.findByText(/Nessuna attività/)).toBeVisible();
});

it("filtra le caselle una volta sola e rispetta le soglie del 3%, 1% e 100 invii", async () => {
  const riga = (id: string, inviate: number, risposte: number, bounce: number) =>
    ({ id, email: id + "@esempio.it", inviate, risposte, bounce, positive: 0 });
  rpc.mockResolvedValueOnce({ data: { per_casella: [
    riga("doppio", 100, 0, 4), riga("limite", 100, 1, 3), riga("piccolo", 99, 0, 0),
  ] } });
  apri();
  fireEvent.click(await screen.findByText("Da verificare (1)"));
  expect(screen.getByText("Poche risposte")).toBeVisible();
  expect(screen.getByText("Bounce oltre il 3%")).toBeVisible();
  expect(screen.queryByText("limite@esempio.it")).toBeNull();
  expect(screen.queryByText("piccolo@esempio.it")).toBeNull();
  fireEvent.click(screen.getByText("Mostra tutte"));
  expect(screen.getByText("limite@esempio.it")).toBeVisible();
});
