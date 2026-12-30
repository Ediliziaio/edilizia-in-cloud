/** Impostazioni → Esporta i dati → «Tutto, ma proprio tutto»: gli stati che si vedono. */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const s = vi.hoisted(() => ({ ora: null as unknown, errore: null as unknown, chiamate: [] as Array<Record<string, unknown>> }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: async (_n: string, { body }: { body: Record<string, unknown> }) => {
    s.chiamate.push(body);
    if (["annulla_verificata", "avvia_verificata"].includes(String(body.azione))
      && ((s.ora as { id: string } | null)?.id ?? null) !== body.id) {
      return { data: null, error: { context: { status: 409, json: async () => ({ error: "Archivio cambiato. Aggiorna la pagina e riprova." }) } } };
    }
    if (body.azione === "annulla_verificata") s.ora = { ...base, stato: "annullata" };
    if (s.errore) return { data: null as unknown, error: s.errore };
    if (body.azione === "link") return { data: { url: `https://x/${body.parte}` }, error: null };
    if (body.azione === "avvia_verificata") s.ora = { ...base, stato: "in_corso" };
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
const apri = (client = new QueryClient()) => render(<QueryClientProvider client={client}><ConfirmProvider><ArchivioCompleto companyId="c1" /></ConfirmProvider></QueryClientProvider>);
let click: ReturnType<typeof vi.spyOn>;
beforeEach(() => { s.ora = null; s.errore = null; s.chiamate = []; click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {}); });
afterEach(() => { cleanup(); click.mockRestore(); });

it("si avvia, dice a che punto è e che la pagina si può chiudere", async () => {
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Prepara l'archivio completo" }));
  expect(await screen.findByText("Raccolgo i dati: 250 elenchi su 1.000")).toBeTruthy();
  expect(screen.getByText(/Puoi chiudere la pagina/)).toBeTruthy();
  expect(s.chiamate.map((c) => c.azione)).toEqual(["stato", "avvia_verificata"]);
  expect(s.chiamate.at(-1)).toMatchObject({ id: null });
});

it("pronto: mostra zip, scadenza e file mancanti, e scarica con un collegamento nuovo", async () => {
  s.ora = base;
  apri();
  expect(await screen.findByText(/347\.008 righe e 9 file/)).toBeTruthy();
  expect(screen.getByText("Segnalazioni sugli allegati mancanti: 1")).toBeTruthy();
  expect(screen.getByRole("button", { name: /Scarica tutto \(2 zip, 120 MB\)/ })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Scarica File 1.zip" }));
  await waitFor(() => expect(click).toHaveBeenCalledTimes(1));
  expect(s.chiamate.at(-1)).toMatchObject({ azione: "link", id: "e1", parte: 1, azienda: "c1" });
});

it("una segnalazione cumulativa può riguardare tre file mancanti", async () => {
  s.ora = { ...base, file_fatti: 7, mancanti: [{ file: "3 file", motivo: "contati all'inizio e non più trovati" }] };
  apri();
  const titolo = await screen.findByText("Segnalazioni sugli allegati mancanti: 1");
  expect(screen.getByText("File inclusi: 7 su 10 attesi.")).toBeTruthy();
  fireEvent.click(titolo);
  expect(screen.getByText("Una segnalazione può riguardare più file.")).toBeTruthy();
  expect(screen.getByText("3 file — contati all'inizio e non più trovati")).toBeTruthy();
});

it.each([200, 201])("avvisa del limite solo quando mancano dettagli su %i segnalazioni", async (totale) => {
  const mancanti = Array.from({ length: 200 }, (_, i) => ({ file: `file-${i + 1}.pdf`, motivo: "non letto" }));
  s.ora = { ...base, file_attesi: base.file_fatti + totale, mancanti_totali: totale, mancanti };
  apri();
  fireEvent.click(await screen.findByText(`Segnalazioni sugli allegati mancanti: ${totale}`));
  expect(screen.getAllByText(/\.pdf — non letto$/)).toHaveLength(200);
  expect(screen.queryByText("Qui trovi solo i dettagli delle prime 200 segnalazioni.") !== null).toBe(totale > 200);
});

it("senza il totale atteso lascia visibile il numero di segnalazioni senza inventare un conteggio", async () => {
  s.ora = { ...base, file_attesi: null };
  apri();
  expect(await screen.findByText("Segnalazioni sugli allegati mancanti: 1")).toBeTruthy();
  expect(screen.queryByText(/File inclusi/)).toBeNull();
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
  expect(await screen.findByText(/non è più scaricabile da questa pagina/)).toBeTruthy();
  fireEvent.click(await screen.findByRole("button", { name: "Sostituisci" }));
  await waitFor(() => expect(s.chiamate.map((c) => c.azione)).toEqual(["stato", "avvia_verificata"]));
  expect(s.chiamate.at(-1)).toMatchObject({ id: base.id });
});

it("Ferma invia l’identificativo visualizzato", async () => {
  s.ora = { ...base, stato: "in_corso" };
  apri();
  fireEvent.click(await screen.findByRole("button", { name: "Ferma" }));
  expect(await screen.findByRole("button", { name: "Prepara l'archivio completo" })).toBeTruthy();
  expect(s.chiamate.at(-1)).toEqual({ azione: "annulla_verificata", id: base.id, azienda: "c1" });
});

it("dopo un conflitto aggiorna il pannello senza fermare il nuovo lavoro", async () => {
  s.ora = { ...base, stato: "in_corso" };
  apri();
  const ferma = await screen.findByRole("button", { name: "Ferma" });
  s.ora = { ...base, id: "e2", stato: "in_corso", elenchi_fatti: 42 };
  fireEvent.click(ferma);
  expect(await screen.findByText("Raccolgo i dati: 42 elenchi su 1.000")).toBeTruthy();
  expect(s.chiamate.map(c => c.azione)).toEqual(["stato", "annulla_verificata", "stato"]);
  expect(s.chiamate[1].id).toBe("e1");
});

it("Sostituisci mantiene l’ID di apertura anche se la copia cambia durante la conferma", async () => {
  s.ora = base;
  const client = new QueryClient();
  apri(client);
  fireEvent.click(await screen.findByRole("button", { name: "Preparane uno nuovo" }));
  const conferma = await screen.findByRole("button", { name: "Sostituisci" });
  s.ora = { ...base, id: "e2", righe: 38 };
  await act(async () => { client.setQueryData(["esporta-tutto", "c1"], s.ora); });
  expect(await screen.findByText(/38 righe e 9 file/)).toBeTruthy();
  fireEvent.click(conferma);
  await waitFor(() => expect(s.chiamate.map(c => c.azione)).toEqual(["stato", "avvia_verificata", "stato"]));
  expect(s.chiamate[1].id).toBe("e1");
  expect(screen.getByText(/38 righe e 9 file/)).toBeTruthy();
});
