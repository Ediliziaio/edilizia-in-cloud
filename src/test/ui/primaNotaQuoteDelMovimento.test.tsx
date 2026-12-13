import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { readFileSync } from "node:fs";
import { QuoteDelMovimento, etichettaQuota } from "@/components/prima-nota/QuoteDelMovimento";

const righe = [
  { id: "a", description: "Incasso fattura 12 - Rossi", category: "Incassi fatture", amount: 1000, direction: "entrata", orders: { order_code: "C-01" } },
  { id: "b", description: "Incasso fattura FT/40 - Rossi", category: "incasso", amount: 2500.5, direction: "entrata", orders: null },
];
const sourceAccess = vi.hoisted(() => ({ allowed: true, source: undefined as string | undefined }));
const rpc = vi.fn(async (fn: string, _a?: unknown) => ({ data: fn === "authorization_ledger_group_reversal_access" ? { g: { ...sourceAccess } } : 2 as unknown, error: null }));
const ledger = vi.hoisted(() => ({ reverse: true, scoped: false }));
vi.mock("@/hooks/useLedgerAuthorization", () => ({ useLedgerAuthorization: () => ledger }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (fn: string, a: unknown) => rpc(fn, a), from: () => {
  const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: righe, error: null }) };
  return q;
} } }));
beforeEach(() => { ledger.reverse = true; ledger.scoped = false; sourceAccess.allowed = true; sourceAccess.source = undefined; rpc.mockClear(); });
afterEach(cleanup);

it("il dettaglio di una quota elenca tutte le quote dello stesso movimento e apre le altre", async () => {
  const onApri = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Bonifico Rossi", importo: 3500.5 }} correnteId="a" onApri={onApri} />
  </QueryClientProvider>);
  expect(screen.getByText("Movimento diviso: Bonifico Rossi")).toBeTruthy();
  expect(await screen.findByText("Commessa C-01")).toBeTruthy();
  expect(screen.getByRole("button", { name: /fattura 12/ })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: /FT\/40/ }));
  expect(onApri).toHaveBeenCalledWith("b");
  expect(screen.queryByText(/una quota è stata tolta/)).toBeNull();
});

it("se una quota è stata stornata lo dice, e la riga della lista porta il movimento a cui appartiene", async () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Bonifico Rossi", importo: 4000 }} correnteId="a" onApri={vi.fn()} />
  </QueryClientProvider>);
  expect(await screen.findByText(/una quota è stata tolta o stornata/)).toBeTruthy();
  expect(etichettaQuota({ descrizione: "RiBa Bianchi", importo: 1200 })).toMatch(/^Quota di «RiBa Bianchi» · 1\.200,00/);
  const pagina = readFileSync("src/pages/azienda/PrimaNota.tsx", "utf8");
  expect(pagina.match(/etichettaQuota\(e\.prima_nota_gruppi\)/g)?.length).toBe(2);
  const hook=readFileSync("src/hooks/usePrimaNota.ts", "utf8");
  expect(hook).toMatch(/const SELECT_PRIMA_NOTA[^;]+prima_nota_gruppi\(id, descrizione, importo\)/);
  expect(hook.match(/\.select\(SELECT_PRIMA_NOTA/g)).toHaveLength(2);
});

it("l'amministratore annulla tutto il movimento, col motivo", async () => {
  const onAnnullato = vi.fn();
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Bonifico Rossi", importo: 3500.5 }} correnteId="a" onApri={vi.fn()} puoAnnullare onAnnullato={onAnnullato} />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Annulla tutto il movimento" }));
  expect(screen.getByRole("button", { name: "Annulla le quote" })).toBeDisabled();
  fireEvent.change(screen.getByLabelText("Motivo dell'annullamento"), { target: { value: "bonifico sbagliato" } });
  fireEvent.click(screen.getByRole("button", { name: "Annulla le quote" }));
  await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith("prima_nota_annulla_gruppo", { p_gruppo: "g", p_motivo: "bonifico sbagliato" }));
  await vi.waitFor(() => expect(onAnnullato).toHaveBeenCalled());
});

it("chi non è amministratore non vede l'annullamento", () => {
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "X", importo: 1 }} correnteId="a" onApri={vi.fn()} />
  </QueryClientProvider>);
  expect(screen.queryByRole("button", { name: "Annulla tutto il movimento" })).toBeNull();
});

it("un'autorizzazione granulare usa il comando di storno verificato dal server", async () => {
  ledger.scoped = true;
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Split", importo: 3500.5 }} correnteId="a" onApri={vi.fn()} puoAnnullare />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Annulla tutto il movimento" }));
  fireEvent.change(screen.getByLabelText("Motivo dell'annullamento"), { target: { value: "Duplicato" } });
  fireEvent.click(screen.getByRole("button", { name: "Annulla le quote" }));
  await vi.waitFor(() => expect(rpc).toHaveBeenCalledWith("authorization_ledger_reverse_group", { p_gruppo: "g", p_motivo: "Duplicato" }));
});

it("ricontrolla lo storno al click dopo una revoca", async () => {
  const view = render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Split", importo: 3500.5 }} correnteId="a" onApri={vi.fn()} puoAnnullare />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Annulla tutto il movimento" }));
  fireEvent.change(screen.getByLabelText("Motivo dell'annullamento"), { target: { value: "Duplicato" } });
  ledger.reverse = false;
  view.rerender(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Split", importo: 3500.5 }} correnteId="a" onApri={vi.fn()} puoAnnullare />
  </QueryClientProvider>);
  fireEvent.click(screen.getByRole("button", { name: "Annulla le quote" }));
  await vi.waitFor(() => expect(rpc).not.toHaveBeenCalled());
});

it("spiega il requisito della fonte e non mostra uno storno inutilizzabile", async () => {
  ledger.scoped = true; sourceAccess.allowed = false; sourceAccess.source = "bank";
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Split", importo: 3500.5 }} correnteId="a" onApri={vi.fn()} puoAnnullare />
  </QueryClientProvider>);
  expect(await screen.findByText("Per stornare questo movimento servono anche i permessi delle registrazioni di origine.")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Annulla tutto il movimento" })).toBeNull();
  expect(rpc.mock.calls.filter(([fn]) => fn === "authorization_ledger_group_reversal_access")).toHaveLength(1);
});

it("ricontrolla la capacità della fonte prima del comando dopo la conferma", async () => {
  ledger.scoped = true;
  render(<QueryClientProvider client={new QueryClient()}>
    <QuoteDelMovimento gruppo={{ id: "g", descrizione: "Split", importo: 3500.5 }} correnteId="a" onApri={vi.fn()} puoAnnullare />
  </QueryClientProvider>);
  fireEvent.click(await screen.findByRole("button", { name: "Annulla tutto il movimento" }));
  fireEvent.change(screen.getByLabelText("Motivo dell'annullamento"), { target: { value: "Duplicato" } });
  sourceAccess.allowed = false; sourceAccess.source = "payroll";
  fireEvent.click(screen.getByRole("button", { name: "Annulla le quote" }));
  expect(await screen.findByText("Per stornare questo movimento servono anche i permessi delle registrazioni di origine.")).toBeTruthy();
  expect(rpc.mock.calls.filter(([fn]) => fn === "authorization_ledger_reverse_group")).toHaveLength(0);
});
