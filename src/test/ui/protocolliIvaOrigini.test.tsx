import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fiscalRows } from "@/lib/fatturazione/fiscalWorkspace";
import type { useRegistriIva } from "@/hooks/useRegistriIva";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
import { AssegnaProtocolliIva } from "@/components/fatturazione/ProtocolliIva";

const righe = fiscalRows(["nativa", "importata"].map(origine => ({
  id: "stesso-id", origine: origine as "nativa" | "importata", protocollo_ambiguo: true,
  tipo: "fattura", numero: origine, data_emissione: "2026-03-01", totale_documento: 122,
  imponibile_totale: 100, iva_totale: 22, riepilogo_iva: [{ aliquota: "22", imponibile: 100, imposta: 22 }],
})), []);
const registri = {
  perDocumento: new Map([["vendite:stesso-id", { id: "p", sezionale_id: "s", numero: 17, anno: 2026 }]]),
  perSezionale: new Map([["s", { id: "s", codice: "V", nome: "Vendite" }]]),
  sezionali: { data: [{ id: "s", codice: "V", nome: "Vendite", lato: "vendite" }] },
  puoScrivere: true, ricarica: vi.fn(),
} as unknown as ReturnType<typeof useRegistriIva>;
afterEach(() => { cleanup(); rpc.mockClear(); });
function monta(singolo: boolean) {
  return render(<QueryClientProvider client={new QueryClient()}><AssegnaProtocolliIva righe={singolo ? righe.slice(0, 1) : righe} registri={registri} lato="vendite" singolo={singolo} /></QueryClientProvider>);
}
it("il dettaglio non presenta lo stesso protocollo come certo per due fonti", () => {
  monta(true);
  expect(screen.getByText(/Protocollo da verificare/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByText(/17\/2026/)).toBeNull();
});
it("il lotto conta due fonti e blocca l'attribuzione ambigua prima di ogni RPC", () => {
  monta(false);
  fireEvent.click(screen.getByRole("button", { name: "Protocolla documenti filtrati" }));
  expect(screen.getByText(/2 documenti da protocollare, 0 già assegnati/)).toBeTruthy();
  expect((screen.getByRole("button", { name: "Assegna protocolli" }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByRole("alert").textContent).toContain("fonte del documento non è univoca");
  expect(rpc).not.toHaveBeenCalled();
});
