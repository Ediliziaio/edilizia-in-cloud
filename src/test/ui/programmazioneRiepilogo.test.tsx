import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { FoglioStampa, MessaggiSenzaApp, RiepilogoGiornata } from "@/components/programmazione/DialoghiProgrammazione";
import type { Giornata, PersonaGiorno } from "@/lib/programmazione/giornata";
const m = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), copy: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: m.success, error: m.error } }));
const p: PersonaGiorno = { id: "p", nome: "Anna", cognome: "Bianchi", colore: null, mansione: null, operaio: true, ruolo: "operaio", squadraId: null, previstoOrderId: null, assenza: null, haApp: true, telefono: "3390000000" };
const giornata: Giornata = { giorno: "2026-12-04", interventi: [{ id: "i", tipo: "commessa", orderId: "o", codice: "C-01", titolo: "Posa pannelli", indirizzo: "Via di prova", faseId: null, inizio: "08:00", fine: "10:00", persone: ["p"], capoId: "p", mezzi: [], note: "Portare i campioni" }] };
const dati = { giornata, titolo: "venerdì 4 dicembre", personaDi: new Map([[p.id, p]]), mezzoDi: new Map(), coseDaFare: new Map([["i", ["Verificare le misure"]]]) };
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const originalCreateUrl = Object.getOwnPropertyDescriptor(URL, "createObjectURL"), originalRevokeUrl = Object.getOwnPropertyDescriptor(URL, "revokeObjectURL");
beforeEach(() => { vi.clearAllMocks(); m.copy.mockResolvedValue(undefined); Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: m.copy } }); });
afterEach(async () => {
  cleanup(); if (vi.isFakeTimers()) { await act(async () => { vi.runOnlyPendingTimers(); }); }
  vi.useRealTimers(); await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); }); vi.restoreAllMocks();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard); else Reflect.deleteProperty(navigator, "clipboard");
  if (originalCreateUrl) Object.defineProperty(URL, "createObjectURL", originalCreateUrl); else Reflect.deleteProperty(URL, "createObjectURL");
  if (originalRevokeUrl) Object.defineProperty(URL, "revokeObjectURL", originalRevokeUrl); else Reflect.deleteProperty(URL, "revokeObjectURL");
});

it("copia solo dopo la conferma del clipboard e comprende note, indicazioni e data assoluta", async () => {
  let resolve!: () => void; m.copy.mockReturnValue(new Promise<void>(r => { resolve = r; }));
  render(<RiepilogoGiornata {...dati} aperto onChiudi={vi.fn()} onStampa={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Copia tutto" }));
  expect(m.success).not.toHaveBeenCalled(); expect(screen.getByRole("button", { name: "Copia in corso…" })).toBeDisabled();
  expect(m.copy.mock.calls[0][0]).toContain("Portare i campioni"); expect(m.copy.mock.calls[0][0]).toContain("Verificare le misure"); expect(m.copy.mock.calls[0][0]).toContain("2026-12-04");
  await act(async () => resolve()); await waitFor(() => expect(m.success).toHaveBeenCalledWith("Testo copiato"));
});
it("un clipboard negato mostra un errore e mantiene il testo selezionabile senza falso successo", async () => {
  m.copy.mockRejectedValue(new Error("denied"));
  render(<RiepilogoGiornata {...dati} aperto onChiudi={vi.fn()} onStampa={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Copia tutto" })); await waitFor(() => expect(m.error).toHaveBeenCalled()); expect(m.success).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Testo del messaggio", { exact: true })); expect(screen.getByRole("textbox", { name: "Testo completo da copiare" })).toHaveProperty("value", expect.stringContaining("Posa pannelli"));
});
it("scarica un file locale e libera l'URL temporanea senza navigare verso provider", async () => {
  vi.useFakeTimers(); const create = vi.fn(() => "blob:programma"), revoke = vi.fn();
  Object.defineProperty(URL, "createObjectURL", { configurable: true, value: create }); Object.defineProperty(URL, "revokeObjectURL", { configurable: true, value: revoke });
  const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function(this: HTMLAnchorElement) { expect(this.download).toBe("programma-2026-12-04.txt"); expect(this.href).toBe("blob:programma"); });
  render(<RiepilogoGiornata {...dati} aperto onChiudi={vi.fn()} onStampa={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Scarica TXT" })); expect(create).toHaveBeenCalledWith(expect.any(Blob)); expect(click).toHaveBeenCalledOnce();
  await act(async () => { vi.advanceTimersByTime(1000); }); expect(revoke).toHaveBeenCalledWith("blob:programma");
});
it("prepara stampa e messaggi tramite i percorsi esistenti senza invio automatico", () => {
  const stampa = vi.fn(), messaggi = vi.fn();
  render(<RiepilogoGiornata {...dati} aperto onChiudi={vi.fn()} onStampa={stampa} onMessaggi={messaggi} />);
  fireEvent.click(screen.getByRole("button", { name: "Stampa / PDF" })); fireEvent.click(screen.getByRole("button", { name: "Un messaggio a ciascuno" }));
  expect(stampa).toHaveBeenCalledOnce(); expect(messaggi).toHaveBeenCalledOnce(); expect(m.copy).not.toHaveBeenCalled(); expect(screen.queryByRole("link")).toBeNull();
});
it("stampa e messaggio individuale conservano indicazioni e avviso delle fonti", async () => {
  const avvisoFonti = "Cose da fare da verificare: fonti non disponibili.";
  const print = render(<FoglioStampa {...dati} avvisoFonti={avvisoFonti} />);
  expect(print.container).toHaveTextContent("Verificare le misure"); expect(print.container).toHaveTextContent(avvisoFonti); expect(print.container).toHaveTextContent("04/12/2026"); print.unmount();
  render(<MessaggiSenzaApp {...dati} aperto tutti soloTesto giornoTesto="venerdì" onChiudi={vi.fn()} avvisoFonti={avvisoFonti} />);
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Copia"})); await waitFor(() => expect(m.copy).toHaveBeenCalled());
  const testo = m.copy.mock.calls[0][0]; expect(testo).toContain("Verificare le misure"); expect(testo).toContain("Portare i campioni"); expect(testo).toContain(avvisoFonti); expect(testo).toContain("2026-12-04");
});

it("limita anteprima e link WhatsApp a tutte le fasi dello stesso cantiere", () => {
  const prima = giornata.interventi[0];
  const interventi = [prima, {...prima,id:"j",titolo:"Collaudo"}, {...prima,id:"k",orderId:"altra",titolo:"Altro cliente",note:"Nota riservata"}];
  render(<RiepilogoGiornata {...dati} giornata={{...giornata,interventi}} aperto onChiudi={vi.fn()} onStampa={vi.fn()} />);
  fireEvent.mouseDown(screen.getByRole("tab",{name:/Gruppo/}),{button:0});
  fireEvent.change(screen.getByRole("combobox"),{target:{value:"c:o"}});
  const anteprima = screen.getByLabelText("Messaggio per il gruppo").textContent;
  expect(anteprima).toContain("Posa pannelli");
  expect(anteprima).toContain("Collaudo");
  expect(anteprima).not.toContain("Altro cliente");
  expect(anteprima).not.toContain("Nota riservata");
  const link=screen.getByRole("link",{name:/Apri in WhatsApp/}) as HTMLAnchorElement;
  expect(new URL(link.href).searchParams.get("text")).toBe(anteprima);
  expect(m.copy).not.toHaveBeenCalled();
});
