import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ConflittoSalvataggioFattura } from "@/components/fatturazione/ConflittoSalvataggioFattura";
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
it("espone il conflitto, conserva la bozza e richiede una scelta esplicita per ricaricare", async () => {
  const ricarica = vi.fn().mockResolvedValue(undefined);
  render(<ConflittoSalvataggioFattura bozza={{ note: "Bozza" }} ricarica={ricarica} />);
  expect(screen.getByRole("alert")).toHaveTextContent("Le tue modifiche sono ancora qui");
  fireEvent.click(screen.getByRole("button", { name: "Ricarica versione online" }));
  expect(ricarica).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Resta sulle mie modifiche" }));
  expect(ricarica).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Ricarica versione online" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e ricarica" }));
  await waitFor(() => expect(ricarica).toHaveBeenCalledOnce());
});
it("un errore di rilettura non chiude l'avviso e permette di riprovare", async () => {
  render(<ConflittoSalvataggioFattura bozza={{}} ricarica={vi.fn().mockRejectedValue(new Error("Offline"))} />);
  fireEvent.click(screen.getByRole("button", { name: "Ricarica versione online" }));
  fireEvent.click(screen.getByRole("button", { name: "Conferma e ricarica" }));
  expect(await screen.findByText("Lettura non riuscita. Le tue modifiche restano qui.")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Scarica copia delle mie modifiche" })).toBeEnabled();
});
it("scarica una copia locale delle modifiche senza scrivere sul server", async () => {
  const crea = vi.fn().mockReturnValue("blob:copia-locale");
  vi.stubGlobal("URL", { createObjectURL: crea, revokeObjectURL: vi.fn() });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  const ricarica = vi.fn();
  render(<ConflittoSalvataggioFattura bozza={{ note_interne: "Da conservare" }} ricarica={ricarica} />);
  fireEvent.click(screen.getByRole("button", { name: "Scarica copia delle mie modifiche" }));
  expect(crea.mock.calls[0][0]).toBeInstanceOf(Blob);
  const contenuto = await new Promise<string>(resolve => { const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.readAsText(crea.mock.calls[0][0]); });
  expect(JSON.parse(contenuto)).toEqual({ note_interne: "Da conservare" });
  expect(click).toHaveBeenCalledOnce(); expect(ricarica).not.toHaveBeenCalled();
});
