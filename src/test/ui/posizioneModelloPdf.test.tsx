// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, expect, it, vi } from "vitest";
import NuovoTemplate from "@/pages/azienda/firma-elettronica/nuovo-template";

const db = vi.hoisted(() => ({ read: vi.fn(), write: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => ({
      eq() { return this; },
      select() { return this; },
      order: () => table === "documento_templates"
        ? { data: [{ id: "pdf", nome: "Prova", file_type: "pdf" }] }
        : db.read(),
      update: (payload: unknown) => ({
        eq() { return this; },
        select: () => db.write(payload),
      }),
    }),
  },
}));
vi.mock("@/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ effectiveCompany: { id: "test" } }) }));
vi.mock("@/lib/campo/lingua/LinguaCampo", () => ({ useT: () => (s: string) => s }));
vi.mock("@/components/ui/confirm-dialog", () => ({ useConfirm: () => vi.fn() }));
vi.mock("@/components/orders/TestataScheda", () => ({ TestataScheda: (): null => null }));
vi.mock("@/components/documenti/TemplateUploader", () => ({ TemplateUploader: (): null => null }));
vi.mock("@/components/documenti/TemplateDocumentUse", () => ({ TemplateDocumentUse: (): null => null }));
vi.mock("@/components/documenti/TemplatePdfPositions", () => ({
  TemplatePdfPositions: ({ onPosition }: { onPosition: (id: string, positions: unknown[]) => void }) =>
    <button onClick={() => onPosition("codice", [posizione(0.6)])}>Sposta codice</button>,
}));

const posizione = (x: number) => ({ pagina: 1, x, y: 0.1, larghezza: 0.2, altezza: 0.1, font_size: 9 });
const campi = (x: number) => ({
  data: [{ id: "codice", nome: "codice", etichetta: "Codice", obbligatorio: true, posizioni_pdf: [posizione(x)] }],
});
const ok = { data: [{ id: "codice" }] };
const avanti = () => screen.getByRole("button", { name: "Salva e prova compilazione" });

beforeEach(async () => {
  db.write.mockReset().mockResolvedValue(ok);
  db.read.mockReset().mockResolvedValue(campi(0.2));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  render(<QueryClientProvider client={client}>
    <MemoryRouter initialEntries={["/?templateId=pdf"]}><NuovoTemplate /></MemoryRouter>
  </QueryClientProvider>);
  await screen.findByText("Codice");
  await waitFor(() => expect(avanti()).toBeEnabled());
});

it("attende sia la scrittura sia la rilettura della nuova posizione", async () => {
  let salva!: () => void;
  let rileggi!: () => void;
  db.write.mockReturnValueOnce(new Promise(resolve => { salva = () => resolve(ok); }));
  db.read.mockReturnValueOnce(new Promise(resolve => { rileggi = () => resolve(campi(0.6)); }));
  fireEvent.click(screen.getByText("Sposta codice"));
  await waitFor(() => expect(db.write).toHaveBeenCalledOnce());
  expect(avanti()).toBeDisabled();
  fireEvent.click(avanti());
  expect(screen.queryByText("Modello salvato")).not.toBeInTheDocument();
  salva();
  await waitFor(() => expect(db.read).toHaveBeenCalledTimes(2));
  expect(avanti()).toBeDisabled();
  rileggi();
  await waitFor(() => expect(avanti()).toBeEnabled());
  fireEvent.click(avanti());
  expect(screen.getByText("Modello salvato")).toBeInTheDocument();
});

it("blocca il riepilogo dopo un errore e riprova la stessa posizione", async () => {
  db.write.mockResolvedValueOnce({ error: new Error("Scrittura rifiutata") });
  db.read.mockResolvedValue(campi(0.6));
  fireEvent.click(screen.getByText("Sposta codice"));
  await waitFor(() => expect(db.write).toHaveBeenCalledOnce());
  expect(avanti()).toBeDisabled();
  fireEvent.click(await screen.findByRole("button", { name: "Riprova il salvataggio" }));
  await waitFor(() => expect(avanti()).toBeEnabled());
  expect(db.write).toHaveBeenCalledTimes(2);
  expect(db.write.mock.calls[1]).toEqual(db.write.mock.calls[0]);
});

it("se fallisce la rilettura richiede di ricaricare senza ripetere la scrittura", async () => {
  db.read.mockRejectedValueOnce(new Error("Lettura fallita")).mockResolvedValue(campi(0.6));
  fireEvent.click(screen.getByText("Sposta codice"));
  const riprova = await screen.findByRole("button", { name: "Riprova" });
  expect(avanti()).toBeDisabled();
  fireEvent.click(riprova);
  await waitFor(() => expect(avanti()).toBeEnabled());
  expect(db.write).toHaveBeenCalledOnce();
});
