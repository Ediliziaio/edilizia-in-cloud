import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { VerificaCollisioniFatture } from "@/components/fatturazione/VerificaCollisioniFatture";
const stato = vi.hoisted(() => ({ chiamate: [] as Array<{ nome: string; args: Record<string, unknown> }>, negato: false, rinumerata: false }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "company-a" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: async (nome: string, args: Record<string, unknown>): Promise<{ data: unknown; error: unknown }> => {
  stato.chiamate.push({ nome, args });
  if (nome === "fattura_collisioni_conferma_distinti") return { data: null, error: stato.negato ? new Error("Accesso negato") : null };
  if (nome === "fattura_collisioni_proponi_stesso") return { data: null, error: stato.negato ? new Error("Accesso negato") : null };
  return { data: [{ numero: "42", numero_a: stato.rinumerata ? "DEMO-FT/2026/054" : "42", numero_b: stato.rinumerata ? "FT/2026/054" : "42", archivio_a: "documenti_fiscali", id_a: "a", anno_a: 2026, tipo_a: "fattura", serie_a: null, versione_a: 2, archivio_b: "invoices", id_b: "b", anno_b: 2026, tipo_b: "TD01", serie_b: null, versione_b: 3 }], error: null };
} } }));
function apri(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(<QueryClientProvider client={client}><MemoryRouter><VerificaCollisioniFatture /></MemoryRouter></QueryClientProvider>);
}
beforeEach(() => { stato.chiamate = []; stato.negato = false; stato.rinumerata = false; });
describe("Verifica documenti potenzialmente sovrapposti", () => {
 it("mostra il numero di ciascuna fonte quando la copia storica è stata rinumerata", async () => {
  stato.rinumerata = true; apri();
  await screen.findByRole("link", { name: "Apri documento A" });
  expect(screen.getByText(/Documento A · DEMO-FT\/2026\/054/)).toBeTruthy();
  expect(screen.getByText(/Documento B · FT\/2026\/054/)).toBeTruthy();
  expect(screen.queryByText("Documenti con numero 42")).toBeNull();
 });
 it("richiede apertura di entrambi i documenti e conferma esplicita, inviando le versioni", async () => {
  apri(); const a = await screen.findByRole("link", { name: "Apri documento A" }); const b = screen.getByRole("link", { name: "Apri documento B" });
  expect(a.getAttribute("href")).toBe("/azienda/documenti/a/dettaglio"); expect(b.getAttribute("href")).toBe("/azienda/documenti/importata/b");
  expect((screen.getByRole("button", { name: "Conferma documenti distinti" }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(a); fireEvent.click(b); fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Conferma documenti distinti" }));
  await waitFor(() => expect(stato.chiamate).toContainEqual({ nome: "fattura_collisioni_conferma_distinti", args: expect.objectContaining({ p_company: "company-a", p_versione_a: 2, p_versione_b: 3 }) }));
 });
 it("invalida riepiloghi e fonte protetta dell’azienda dopo una conferma", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const cruscotto = ["dashboard-billing-kpi", "company-a", "native-importate-v3-vat"];
  const classifica = ["top-clienti-fatturato", "company-a", 5, "native-importate-v3-vat"];
  const fonte = ["fiscal-original", "company-a", "vendite", "nativa", "a", "2026-01-03"];
  const altraAzienda = ["dashboard-billing-kpi", "company-b", "native-importate-v3-vat"];
  for (const key of [cruscotto, classifica, fonte, altraAzienda]) client.setQueryData(key, {});
  apri(client);
  fireEvent.click(await screen.findByRole("link", { name: "Apri documento A" }));
  fireEvent.click(screen.getByRole("link", { name: "Apri documento B" }));
  fireEvent.click(screen.getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Conferma documenti distinti" }));
  await waitFor(() => {
    for (const key of [cruscotto, classifica, fonte]) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  });
  expect(client.getQueryState(altraAzienda)?.isInvalidated).toBe(false);
 });
 it("mostra il rifiuto del server senza dichiarare risolta la segnalazione", async () => {
  stato.negato = true; apri(); fireEvent.click(await screen.findByRole("link", { name: "Apri documento A" })); fireEvent.click(screen.getByRole("link", { name: "Apri documento B" })); fireEvent.click(screen.getByRole("checkbox")); fireEvent.click(screen.getByRole("button", { name: "Conferma documenti distinti" })); expect(await screen.findByRole("alert")).toHaveTextContent("Conferma non riuscita");
 });
 it("registra una proposta di documento principale senza dichiarare conclusa la riconciliazione", async () => {
  apri(); fireEvent.click(await screen.findByRole("link", { name: "Apri documento A" })); fireEvent.click(screen.getByRole("link", { name: "Apri documento B" }));
  fireEvent.click(screen.getByText("Pensi che siano lo stesso documento?"));
  fireEvent.click(screen.getByLabelText("Documento A"));
  fireEvent.change(screen.getByLabelText("Cosa hai verificato?"), { target: { value: "Originali e importi confrontati" } });
  fireEvent.click(screen.getByRole("button", { name: "Proponi riconciliazione" }));
  expect(await screen.findByRole("status")).toHaveTextContent("I totali restano sospesi");
  expect(stato.chiamate).toContainEqual({ nome: "fattura_collisioni_proponi_stesso", args: expect.objectContaining({ p_archivio_canonico: "documenti_fiscali", p_id_canonico: "a", p_versione_a: 2, p_versione_b: 3 }) });
  expect(screen.getByText("Documenti con numero 42")).toBeTruthy();
 });
});
