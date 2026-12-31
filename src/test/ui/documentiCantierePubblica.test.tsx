import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import DocumentiCantiere from "@/pages/public/DocumentiCantiere";

vi.mock("@/components/ui/pdf-viewer", () => ({ PdfViewer: ({ nomeFile }: { nomeFile: string }) => <p>{`Visore di ${nomeFile}`}</p> }));

const TOKEN = "11111111-2222-4333-8444-555555555555";
const elenco = { codice: "C-1", documenti: [
  { id: "v", nome: "Verbale.pdf", tipo: "verbali", byte: 410_000, anteprima: true },
  { id: "p", nome: "POS.pdf", tipo: "pos", byte: 2_400_000, anteprima: true },
  { id: "d", nome: "Tavola.dwg", tipo: "tavole", byte: 7_000_000, anteprima: false },
] };
const rete = vi.fn();
const risposta = (corpo: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(corpo), { status }));

beforeEach(() => {
  vi.stubEnv("VITE_SUPABASE_URL", "https://progetto.supabase.co");
  vi.stubGlobal("fetch", rete);
  rete.mockReset();
  rete.mockImplementation((_u: string, init: RequestInit) => JSON.parse(String(init.body)).id
    ? risposta({ url: "https://progetto.supabase.co/storage/v1/object/sign/x" }) : risposta(elenco));
  window.history.replaceState(null, "", `/documenti-cantiere#${TOKEN}`);
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("raggruppa i documenti con la sicurezza per prima e apre il PDF nella pagina, senza schede nuove", async () => {
  const scheda = vi.spyOn(window, "open");
  render(<DocumentiCantiere />);
  await screen.findByText("Commessa C-1 · 3 documenti");
  expect(screen.getAllByRole("heading", { level: 2 }).map(h => h.textContent)).toEqual(["Sicurezza", "Tavole e planimetrie", "Verbali e collaudi"]);
  fireEvent.click(screen.getByRole("button", { name: "Apri POS.pdf" }));
  expect(await screen.findByText("Visore di POS.pdf")).toBeInTheDocument();
  expect(scheda).not.toHaveBeenCalled();
  // «Indietro» del telefono chiude il documento e resta sull'elenco.
  fireEvent.popState(window);
  await waitFor(() => expect(screen.queryByText("Visore di POS.pdf")).not.toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Apri POS.pdf" })).toBeInTheDocument();
});

it("scarica il file che non ha anteprima toccando la riga", async () => {
  const clic = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  render(<DocumentiCantiere />);
  fireEvent.click((await screen.findAllByRole("button", { name: "Scarica Tavola.dwg" }))[0]);
  await waitFor(() => expect(clic).toHaveBeenCalled());
  expect(JSON.parse(String(rete.mock.calls[1][1].body))).toEqual({ token: TOKEN, id: "d", azione: "scarica" });
});

it("rifiuta un indirizzo che non è del nostro archivio", async () => {
  const clic = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
  render(<DocumentiCantiere />);
  await screen.findByText("Commessa C-1 · 3 documenti");
  rete.mockImplementation(() => risposta({ url: "https://altrove.example/x" }));
  fireEvent.click(screen.getByRole("button", { name: "Scarica POS.pdf" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("Indirizzo del documento non valido.");
  expect(clic).not.toHaveBeenCalled();
});

it("dice la verità: QR revocato, rete assente, QR da inquadrare", async () => {
  rete.mockImplementation(() => risposta({}, 404));
  const primo = render(<DocumentiCantiere />);
  expect(await screen.findByText("Questo QR non è più attivo")).toBeInTheDocument();
  primo.unmount();
  rete.mockImplementation(() => Promise.reject(new TypeError("Failed to fetch")));
  const secondo = render(<DocumentiCantiere />);
  expect(await screen.findByText("Connessione assente. Controlla la rete e riprova.")).toBeInTheDocument();
  rete.mockImplementation(() => risposta(elenco));
  fireEvent.click(screen.getByRole("button", { name: "Riprova" }));
  expect(await screen.findByText("Commessa C-1 · 3 documenti")).toBeInTheDocument();
  secondo.unmount();
  window.history.replaceState(null, "", "/documenti-cantiere");
  render(<DocumentiCantiere />);
  expect(screen.getByText("Inquadra il QR")).toBeInTheDocument();
});
