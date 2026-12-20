import { afterEach, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArticlePdfDocumentsSection } from "@/components/listino/ArticlePdfDocumentsSection";
const mocks = vi.hoisted(() => ({
  filtro: vi.fn(),
  elimina: vi.fn(),
  remove: vi.fn(),
  order: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: () => ({
      select() {
        return this;
      },
      eq(k: string, v: string) {
        mocks.filtro(k, v);
        return this;
      },
      is() {
        return this;
      },
      order: mocks.order,
      delete() {
        mocks.elimina();
        return this;
      },
      single: () => ({ error: null as Error | null }),
    }),
    storage: { from: () => ({ remove: mocks.remove }) },
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function apri() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <ArticlePdfDocumentsSection
        companyId="a"
        familyId="p"
        ensureFamilyId={async () => "p"}
      />
    </QueryClientProvider>,
  );
}
it("conferma prima di rimuovere e non elimina un file di un altro prodotto", async () => {
  mocks.order.mockResolvedValue({
    data: [
      {
        id: "d",
        url: "https://example.invalid/article-pdfs/a/altro/file.pdf",
        nome: "Scheda",
      },
    ],
  });
  apri();
  fireEvent.click(
    await screen.findByRole("button", { name: "Rimuovi Scheda" }),
  );
  expect(mocks.elimina).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Annulla"));
  expect(mocks.elimina).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Rimuovi Scheda" }));
  fireEvent.click(screen.getByText("Conferma rimozione"));
  await waitFor(() =>
    expect(screen.queryByText("Conferma rimozione")).toBeNull(),
  );
  expect(mocks.elimina).toHaveBeenCalledOnce();
  expect(mocks.filtro).toHaveBeenCalledWith("company_id", "a");
  expect(mocks.filtro).toHaveBeenCalledWith("family_id", "p");
  expect(mocks.remove).not.toHaveBeenCalled();
});
it("un errore non equivale a zero documenti", async () => {
  mocks.order
    .mockResolvedValueOnce({ error: new Error("offline") })
    .mockResolvedValueOnce({ data: [] });
  apri();
  fireEvent.click(await screen.findByText("Riprova"));
  expect(await screen.findByText("Nessun documento ancora.")).toBeTruthy();
});
