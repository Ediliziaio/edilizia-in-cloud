import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CaricaBustePagaDialog } from "@/pages/azienda/personale/tabs/CaricaBustePagaDialog";
import type { F24Presente } from "@/lib/paghe/f24Presenti";

const stato = vi.hoisted(() => ({
  presenti: [] as unknown[],
  letturaRotta: false,
  esitoF24: { data: { saldo: 520, duplicato: false, quadra_letto: true } } as { data?: unknown; error?: { code: string; message: string } | null },
  rpc: [] as { nome: string; args: Record<string, unknown> }[],
}));
const avvisi = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock("sonner", () => ({ toast: avvisi }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (tabella: string) => {
      const esito = (): { data: unknown[] | null; error: { message: string } | null } => tabella !== "f24_versamenti" ? { data: [], error: null }
        : stato.letturaRotta ? { data: null, error: { message: "rete" } } : { data: stato.presenti, error: null };
      const q: Record<string, unknown> = { then: (ok: (r: unknown) => unknown) => Promise.resolve(esito()).then(ok) };
      for (const m of ["select", "eq", "in", "order", "range", "abortSignal"]) q[m] = () => q;
      return q;
    },
    rpc: async (nome: string, args: Record<string, unknown>): Promise<{ data?: unknown; error?: { code: string; message: string } | null }> => {
      stato.rpc.push({ nome, args });
      if (nome === "paghe_registra_f24") return { data: null, error: null, ...stato.esitoF24 };
      return { data: { cedolini: 0, documenti_azienda: 1, codici_fiscali_imparati: 0, senza_anagrafica: [] }, error: null };
    },
    storage: { from: () => ({ upload: async () => ({ error: null as null }), remove: vi.fn() }) },
  },
}));
const letto = vi.hoisted(() => (file: unknown): Record<string, unknown> => ({
  pagine: 1, programma: null,
  documenti: [{
    tipo: "f24", nome: null, codiceFiscale: null, anno: 2026, mese: 9, pagine: [0], file, chiave: "x", collettiva: false,
    f24: {
      righe: [{ sezione: "inps", codice: "5100", causale: "DM10", ente: null, rateazione: null, mese: 9, anno: 2026, debito: 520, credito: 0, pagina: 0 }],
      codiceFiscale: null, dataVersamento: "2026-10-16", mese: 9, anno: 2026, totaleDebiti: 520, totaleCrediti: 0, saldoFinale: 520, quadra: true, avvisi: [],
    },
  }],
}));
vi.mock("@/lib/paghe/pdfBustePaga", () => ({
  espandiFile: async (files: File[]) => ({ pdf: files.map((f) => ({ nome: f.name, byte: new Uint8Array([1, 2, 3]) })), scartati: [] as string[] }),
  ritagliaPdf: async () => new Uint8Array([1]),
  leggiFile: async (file: unknown) => letto(file),
}));

const presente = (extra: Partial<F24Presente> = {}): F24Presente => ({
  id: "vecchio", anno: 2026, mese: 9, saldo: 500, data_versamento: "2026-10-16", scadenza: { status: "da_pagare" },
  righe: [{ sezione: "inps", codice: "5100", causale: "DM10" }], ...extra,
});
const salva = () => screen.getByRole("button", { name: "Salva senza pubblicare" });
const registrati = () => stato.rpc.filter((x) => x.nome === "paghe_registra_f24").map((x) => (x.args.p_f24 as { sostituisce?: string[] }).sostituisce);
async function carica() {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <CaricaBustePagaDialog companyId="azienda" open onOpenChange={vi.fn()} />
    </QueryClientProvider>,
  );
  await screen.findByText("Trascina qui i file del consulente, o clicca per sceglierli");
  fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["x"], "f24.pdf", { type: "application/pdf" })] } });
  await screen.findByText("Aggiungi altri file");
}

beforeEach(() => {
  Object.assign(stato, { presenti: [], letturaRotta: false, rpc: [], esitoF24: { data: { saldo: 520, duplicato: false, quadra_letto: true } } });
  Object.values(avvisi).forEach((f) => f.mockClear());
});
afterEach(cleanup);

it("un F24 con gli stessi tributi di uno già caricato: si salva solo dopo aver detto cos'è", async () => {
  stato.presenti = [presente()];
  await carica();
  const corregge = await screen.findByRole("button", { name: /Corregge quello da 500/ });
  const altro = screen.getByRole("button", { name: "È un altro versamento" });
  // Nessuna delle due è già scelta.
  expect([corregge, altro].map((b) => b.getAttribute("aria-pressed"))).toEqual(["false", "false"]);
  expect(salva()).toBeDisabled();
  fireEvent.click(corregge);
  expect(salva()).toBeEnabled();
  fireEvent.click(salva());
  await waitFor(() => expect(avvisi.success).toHaveBeenCalled());
  expect(registrati()).toEqual([["vecchio"]]);
  // Un F24 da solo non è «0 buste paga».
  expect(avvisi.success.mock.calls[0][0]).toBe("Documenti salvati");
  expect(avvisi.success.mock.calls[0][1].description).toContain("al posto di quello di prima");
});

it("«È un altro versamento» li tiene tutti e due", async () => {
  stato.presenti = [presente()];
  await carica();
  fireEvent.click(await screen.findByRole("button", { name: "È un altro versamento" }));
  fireEvent.click(salva());
  await waitFor(() => expect(avvisi.success).toHaveBeenCalled());
  expect(registrati()).toEqual([undefined]);
});

it("se il nuovo ne riunisce due, li corregge tutti e due insieme", async () => {
  stato.presenti = [presente(), presente({ id: "secondo", saldo: 90 })];
  await carica();
  fireEvent.click(await screen.findByRole("button", { name: /Corregge quello da 90/ }));
  fireEvent.click(screen.getByRole("button", { name: "Li corregge tutti" }));
  // Una scelta sola per volta: la prima non resta premuta.
  expect(screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual(["Li corregge tutti"]);
  fireEvent.click(salva());
  await waitFor(() => expect(avvisi.success).toHaveBeenCalled());
  expect(registrati()).toEqual([["vecchio", "secondo"]]);
  expect(avvisi.success.mock.calls[0][1].description).toContain("al posto di quelli di prima");
});

it("se uno dei due è pagato non li corregge tutti", async () => {
  stato.presenti = [presente(), presente({ id: "secondo", saldo: 90, scadenza: { status: "pagata" } })];
  await carica();
  expect(await screen.findByRole("button", { name: /Corregge quello da 90/ })).toBeDisabled();
  expect(screen.queryByRole("button", { name: "Li corregge tutti" })).toBeNull();
});

it("quello già pagato non si corregge da qui, e dice dove andare", async () => {
  stato.presenti = [presente({ scadenza: { status: "pagata" } })];
  await carica();
  expect(await screen.findByRole("button", { name: /Corregge quello da 500/ })).toBeDisabled();
  expect(screen.getByText(/togli prima il pagamento dallo Scadenzario/)).toBeTruthy();
  expect(salva()).toBeDisabled();
});

it("il primo F24 del mese non fa domande", async () => {
  stato.presenti = [presente({ mese: 8 })];
  await carica();
  await waitFor(() => expect(salva()).toBeEnabled());
  expect(screen.queryByRole("button", { name: "È un altro versamento" })).toBeNull();
});

it("se gli F24 già caricati non si leggono non si salva alla cieca", async () => {
  stato.letturaRotta = true;
  await carica();
  expect(await screen.findByText(/Non riesco a leggere gli F24 già caricati/)).toBeTruthy();
  expect(salva()).toBeDisabled();
  stato.letturaRotta = false;
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  await waitFor(() => expect(salva()).toBeEnabled());
});

it("se la registrazione non riesce dice perché e come riprovare", async () => {
  stato.esitoF24 = { error: { code: "P0001", message: "L'F24 da correggere non c'è più: ricarica la pagina e riprova" } };
  stato.presenti = [presente()];
  await carica();
  fireEvent.click(await screen.findByRole("button", { name: /Corregge quello da 500/ }));
  fireEvent.click(salva());
  await waitFor(() => expect(avvisi.warning).toHaveBeenCalled());
  const [titolo, { description }] = avvisi.warning.mock.calls[0];
  expect(titolo).toBe("F24 in archivio ma non nello Scadenzario: 1");
  expect(description).toBe("L'F24 da correggere non c'è più: ricarica la pagina e riprova. Per riprovare carica di nuovo il file.");
});
