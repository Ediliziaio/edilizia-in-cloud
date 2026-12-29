// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { MemoriaSilvioDialog } from "@/pages/azienda/SilvioAIPage";

const lettura = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() { return this; },
      eq() { return this; },
      order() { return this; },
      limit: lettura,
    }),
  },
}));

const vuoto = /Silvio non ha ancora memorizzato/;
const fatto = { id: "1", fact_key: "Preferenza", fact_value: "Esempio didattico" };

function apri(companyId?: string, precedente = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  if (precedente) client.setQueryData(["silvio-brain-facts", companyId], [fatto]);
  render(
    <QueryClientProvider client={client}>
      <MemoriaSilvioDialog open companyId={companyId} onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  lettura.mockReset();
});

it("distingue l'errore dalla memoria vuota e riprova senza esporre dettagli del servizio", async () => {
  lettura.mockResolvedValueOnce({ data: null, error: { message: "Dettaglio interno" } })
    .mockResolvedValueOnce({ data: [fatto], error: null });
  apri("azienda");
  expect(await screen.findByRole("alert")).toHaveTextContent("Impossibile leggere la memoria di Silvio.");
  expect(screen.queryByText(vuoto)).toBeNull();
  expect(screen.queryByText(/Dettaglio interno/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText(fatto.fact_value)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
  expect(lettura).toHaveBeenCalledTimes(2);
});

it("mostra lo stato vuoto solo dopo una lettura riuscita", async () => {
  lettura.mockResolvedValueOnce({ data: [], error: null });
  apri("azienda");
  expect(await screen.findByText(vuoto)).toBeVisible();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("non mostra dati precedenti se il nuovo tentativo fallisce", async () => {
  lettura.mockRejectedValueOnce(new Error("Errore di rete"));
  apri("azienda", true);
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(fatto.fact_value)).toBeNull();
});

it("senza azienda non interroga il servizio e non dichiara la memoria vuota", () => {
  apri();
  expect(screen.queryByText(vuoto)).toBeNull();
  expect(lettura).not.toHaveBeenCalled();
});

it("una risposta senza dati non equivale a un elenco vuoto", async () => {
  lettura.mockResolvedValueOnce({ data: null, error: null });
  apri("azienda");
  expect(await screen.findByRole("alert")).toBeVisible();
  expect(screen.queryByText(vuoto)).toBeNull();
});
