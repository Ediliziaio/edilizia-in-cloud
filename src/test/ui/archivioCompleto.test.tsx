/** Impostazioni → Esporta i dati → «Tutto, ma proprio tutto»: gli stati che si vedono. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const s = vi.hoisted(() => ({ ora: null as unknown, errore: null as unknown, chiamate: [] as Array<Record<string, unknown>> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: async (_n: string, { body }: { body: Record<string, unknown> }) => {
    s.chiamate.push(body);
    if (s.errore) return { data: null as unknown, error: s.errore };
    if (body.azione === "link") return { data: { url: `https://x/${body.parte}` }, error: null };
    if (body.azione === "avvia") s.ora = { ...base, stato: "in_corso" };
    return { data: { esportazione: s.ora }, error: null };
  } } },
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
import { ConfirmProvider } from "@/components/ui/confirm-dialog";
import ArchivioCompleto from "@/components/settings/ArchivioCompleto";

const base = {
  id: "e1", stato: "pronta", creata_il: "2026-12-22T10:00:00Z", scade_il: "2026-12-29T10:00:00Z", fase: "dati", elenchi: 1000, elenchi_fatti: 250,
  righe: 347008, elenchi_incompleti: 0, file_attesi: 10, file_fatti: 9, mancanti_totali: 1, mancanti: [{ file: "documenti/x.pdf", motivo: "non letto (404)" }],
  parti: [{ nome: "Dati 1.zip", byte: 30_000_000, tipo: "dati" }, { nome: "File 1.zip", byte: 90_000_000, tipo: "file" }],
};
const apri = () => render(<QueryClientProvider client={new QueryClient()}><ConfirmProvider><ArchivioCompleto companyId="c1" /></ConfirmProvider></QueryClientProvider>);
let click: ReturnType<typeof vi.spyOn>;
beforeEach(() => { s.ora = null; s.errore = null; s.chiamate = []; click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {}); });
afterEach(() => { cleanup(); click.mockRestore(); });

it("si avvia, dice a che punto è e che la pagina si può chiudere", async () => {
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Prepara l'archivio completo" }));
  expect(await screen.findByText("Raccolgo i dati: 250 elenchi su 1.000")).toBeTruthy();
  expect(screen.getByText(/Puoi chiudere la pagina/)).toBeTruthy();
  expect(s.chiamate.map((c) => c.azione)).toEqual(["stato", "avvia"]);
});

it("pronto: mostra zip, scadenza e file mancanti, e scarica con un collegamento nuovo", async () => {
  s.ora = base;
  apri();
  expect(await screen.findByText(/347\.008 righe e 9 file/)).toBeTruthy();
  expect(screen.getByText("File non letti: 1")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Scarica tutto \(2 zip, 120 MB\)/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Scarica File 1.zip" }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(s.chiamate.at(-1)).toMatchObject({ azione: "link", id: "e1", parte: 1, azienda: "c1" });
});

it("servizio assente: lo dice in italiano e non offre di preparare", async () => {
  s.errore = new Error("Failed to send a request to the Edge Function");
  apri();
  expect(await screen.findByText(/Il servizio che prepara l'archivio non risponde/)).toBeTruthy();
  expect(screen.queryByRole("button", { name: "Prepara l'archivio completo" })).toBeNull();
});

it("un archivio pronto non si sostituisce senza conferma", async () => {
  s.ora = base;
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Preparane uno nuovo" }));
  expect(await screen.findByText("Sostituire l'archivio pronto?")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
  await waitFor(() => expect(screen.queryByText("Sostituire l'archivio pronto?")).toBeNull());
  expect(s.chiamate.map((c) => c.azione)).toEqual(["stato"]);
  fireEvent.click(screen.getByRole("button", { name: "Preparane uno nuovo" }));
  fireEvent.click(await screen.findByRole("button", { name: "Sostituisci" }));
  await waitFor(() => expect(s.chiamate.map((c) => c.azione)).toEqual(["stato", "avvia"]));
});
