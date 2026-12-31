import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, it, expect, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Consegna, Fascicolo } from "@/components/portali/Condivisione";
import { Lettura } from "@/components/portali/Lettura";
const rpc = vi.hoisted(() => vi.fn());
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u" } }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
afterEach(() => {
  cleanup();
  rpc.mockReset();
  vi.unstubAllGlobals();
});
function apri(c: React.ReactNode) {
  return render(<QueryClientProvider client={new QueryClient()}>{c}</QueryClientProvider>);
}
it("non mostra pulsanti inutilizzabili se il server manca", async () => {
  rpc.mockResolvedValue({ error: { code: "PGRST202" } });
  const { container } = apri(<Fascicolo studio="s" azienda="a" scrivi />);
  await waitFor(() => expect(rpc).toHaveBeenCalled());
  expect(container.textContent).toBe("");
});
it("il lettore può scaricare, senza approvare né chiedere documenti", async () => {
  rpc.mockResolvedValue({
    data: [{ id: "1", titolo: "Documento", stato: "ricevuta", scadenza: "2026-12-01", revisione: 1 }],
  });
  apri(<Fascicolo studio="s" azienda="a" />);
  fireEvent.click(await screen.findByText(/Fascicolo documenti/));
  expect(screen.getByText("Scarica PDF")).toBeTruthy();
  expect(screen.queryByText("Approva documento")).toBeNull();
  expect(screen.queryByText("Invia richiesta in app")).toBeNull();
});
it("non permette di pubblicare una modifica non salvata", async () => {
  rpc.mockResolvedValue({ data: null });
  apri(<Consegna r={{ id: "r", commento: "Salvato", salvato_il: "2026-10-10" }} modificato />);
  fireEvent.click(await screen.findByText(/Approva e programma/));
  expect((screen.getByText("Approva e pubblica in app") as HTMLButtonElement).disabled).toBe(true);
});
it("il modello può scegliere solo temi verificati e non produce importi", async () => {
  const destroy = vi.fn();
  vi.stubGlobal("LanguageModel", {
    availability: async () => "available",
    create: async () => ({ prompt: async () => "Dato inventato", destroy }),
  });
  render(<Lettura righe={[{ tema: "IVA", testo: "Dato registrato", parole: /iva/i }]} spazio={0} />);
  fireEvent.click(screen.getByText(/Interroga il report/));
  fireEvent.change(screen.getByLabelText("Domanda sul report"), { target: { value: "IVA?" } });
  fireEvent.click(screen.getByText("Cerca"));
  expect(await screen.findByText("Dato registrato")).toBeTruthy();
  expect(destroy).toHaveBeenCalledOnce();
});
