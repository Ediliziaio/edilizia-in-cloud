/**
 * Le bolle arrivate da WhatsApp o dall'app mostrano in tabella quello che l'AI ha già letto (29/12/2026).
 * Prima erano righe tutte uguali: «Bolle in ingresso», «Da riconoscere», «Da confermare».
 */
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { RigaDocumentoInIngresso } from "@/components/ddt/DocumentiInIngresso";
import { letturaIngresso, type LetturaIngresso } from "@/lib/ddt/letturaIngresso";
import type { DocumentoPersistente } from "@/lib/ddt/documentiPersistenti";

const foto = {
  id: "j1", company_id: "c1", created_by: "u1", order_id: "o1", source: "whatsapp", status: "review", destinazione: "cantiere",
  files: [{ name: "dbc79ae7-7423-4693-9b34-4c359d686889.jpg", path: "c1/x.jpg", mime: "image/jpeg", size: 10 }],
  last_error: null, ddt_id: null, created_at: "2026-12-10T10:00:00Z", result: null,
} as unknown as DocumentoPersistente;

const disegna = (lettura?: LetturaIngresso, documento = foto) => render(
  <QueryClientProvider client={new QueryClient()}><MemoryRouter><table><tbody>
    <RigaDocumentoInIngresso documento={documento} apri={vi.fn()} riprova={vi.fn()} riprovando={null}
      lettura={lettura} commessa="ORD-2026-001" mittente="Mario Rossi" />
  </tbody></table></MemoryRouter></QueryClientProvider>,
);
afterEach(cleanup);

it("mostra numero, fornitore, quantità, commessa e chi l'ha mandata", () => {
  disegna(letturaIngresso({
    numero: "1847/2026", data: "2026-12-07", fornitore: "Edilmix Forniture", corriere: null, ordine: "null", tipo: "ddt",
    righe: [{ descrizione: "Cemento", quantita: 20, unita_misura: "sacchi", prezzo_unitario_eur: 99 }, { descrizione: "Silicone", quantita: 4, unita_misura: "pz" }],
  }));
  expect(screen.getByRole("link", { name: "1847/2026" })).toHaveAttribute("href", expect.stringContaining("ddt_documento=j1"));
  expect(screen.getByText("Edilmix Forniture")).toBeInTheDocument();
  expect(screen.getByText(/20 sacchi/)).toHaveTextContent(/4 pz/);
  expect(screen.getByRole("link", { name: "ORD-2026-001" })).toBeInTheDocument();
  expect(screen.getByText(/WhatsApp · Mario Rossi/)).toBeInTheDocument();
  expect(screen.queryByText("Da riconoscere")).not.toBeInTheDocument();
  // Il prezzo d'acquisto non finisce in tabella.
  expect(screen.queryByText(/99/)).not.toBeInTheDocument();
});

it("dice quando la foto non è una bolla, ma non se ci sono numero o merce", () => {
  const vuota: Record<string, unknown> = { numero: null, data: null, fornitore: null, corriere: null, ordine: null, tipo: "altro", righe: [] };
  disegna(letturaIngresso(vuota));
  expect(screen.getByRole("link", { name: "Non sembra una bolla" })).toHaveAttribute("title", expect.stringContaining("scartala"));
  expect(letturaIngresso({ ...vuota, numero: "12" }).nonBolla).toBe(false);
  expect(letturaIngresso({ ...vuota, righe: [{ descrizione: "Sabbia" }] }).nonBolla).toBe(false);
});

it("finché la lettura non c'è resta «Da riconoscere», senza il codice tecnico del file", () => {
  disegna();
  expect(screen.getByRole("link", { name: "Bolla in ingresso" })).toBeInTheDocument();
  expect(screen.getByText("Da riconoscere")).toBeInTheDocument();
  expect(screen.queryByText(/dbc79ae7/)).not.toBeInTheDocument();
});

it("non dice «In magazzino» se nessuno ha scelto la destinazione", () => {
  disegna(undefined, { ...foto, order_id: null, destinazione: null });
  expect(screen.getByText("Da associare")).toBeInTheDocument();
  expect(screen.queryByText("In magazzino")).not.toBeInTheDocument();
});
