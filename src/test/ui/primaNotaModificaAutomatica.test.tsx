import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { ModificaCollegamentiMovimento } from "@/components/prima-nota/ModificaCollegamentiMovimento";
import type { PrimaNotaEntry } from "@/hooks/usePrimaNota";

const { update, rpc, ledger, errorToast } = vi.hoisted(() => ({
  update: vi.fn(), rpc: vi.fn(), ledger: { edit: true, scoped: false }, errorToast: vi.fn(),
}));
vi.mock("@/hooks/useLedgerAuthorization", () => ({ useLedgerAuthorization: () => ledger }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ update }), rpc } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: errorToast } }));
vi.mock("@/components/orders/CommessaCombobox", () => ({
  CommessaCombobox: ({ onChange }: { onChange: (id: string) => void }) =>
    <button onClick={() => onChange("macro1")}>Scegli macrocommessa</button>,
}));
beforeEach(() => {
  vi.clearAllMocks();ledger.edit = true;ledger.scoped = false;
  rpc.mockResolvedValue({ data: { saved: true }, error: null });
});

const movimento = { id: "mov1", company_id: "azienda1", is_auto: true, amount: 150, order_id: null, notes: "Segnata pagata", attachment_url: null } as PrimaNotaEntry;
const draw = () => render(<QueryClientProvider client={new QueryClient()}><ModificaCollegamentiMovimento movimento={movimento} /></QueryClientProvider>);

it("collega la macrocommessa all’incasso automatico senza riscrivere i dati della fattura", async () => {
  const query = { eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), select: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: { id: "mov1" }, error: null }) };
  update.mockReturnValue(query);
  draw();
  fireEvent.click(screen.getByRole("button", { name: "Modifica movimento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scegli macrocommessa" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(query.maybeSingle).toHaveBeenCalled());
  expect(update).toHaveBeenCalledWith({ order_id: "macro1" });
  expect(query.eq).toHaveBeenCalledWith("company_id", "azienda1");
  expect(query.eq).toHaveBeenCalledWith("id", "mov1");
  expect(query.is).toHaveBeenCalledWith("order_id", null);
});

it("usa il comando limitato ai metadati con la versione iniziale quando il permesso è granulare", async () => {
  ledger.scoped = true;draw();
  fireEvent.click(screen.getByRole("button", { name: "Modifica movimento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scegli macrocommessa" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("authorization_ledger_links", {
    p_id: "mov1", p_before: { order_id: null, notes: "Segnata pagata", attachment_url: null }, p_changes: { order_id: "macro1" },
  }));
  expect(update).not.toHaveBeenCalled();
});

it("non mostra la modifica a chi non può modificare i movimenti", () => {
  ledger.edit = false;draw();
  expect(screen.queryByRole("button", { name: "Modifica movimento" })).not.toBeInTheDocument();
});

it("ricontrolla il permesso revocato dopo apertura prima di inviare la modifica", async () => {
  ledger.scoped = true;const view = draw();
  fireEvent.click(screen.getByRole("button", { name: "Modifica movimento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scegli macrocommessa" }));
  ledger.edit = false;view.rerender(<QueryClientProvider client={new QueryClient()}><ModificaCollegamentiMovimento movimento={movimento} /></QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(errorToast).toHaveBeenCalled());
  expect(rpc).not.toHaveBeenCalled();expect(update).not.toHaveBeenCalled();
});

it("mantiene aperta la modifica quando la nuova fonte è negata dal server", async () => {
  ledger.scoped = true;rpc.mockResolvedValue({ data: null, error: new Error("Source unavailable") });draw();
  fireEvent.click(screen.getByRole("button", { name: "Modifica movimento" }));
  fireEvent.click(screen.getByRole("button", { name: "Scegli macrocommessa" }));
  fireEvent.click(screen.getByRole("button", { name: "Salva modifiche" }));
  await waitFor(() => expect(errorToast).toHaveBeenCalled());
  expect(screen.getByRole("button", { name: "Salva modifiche" })).toBeInTheDocument();
  expect(update).not.toHaveBeenCalled();
});
