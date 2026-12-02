import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EsportaWordPos } from "@/components/sicurezza/pos/EsportaWordPos";
import { esempioPdfPos } from "../fixtures/posEsempioPdf";

const salva = vi.hoisted(() => vi.fn());
vi.mock("@/lib/mobile/salvaDocumento", () => ({ salvaDocumento: salva }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
describe("download Word della bozza", () => {
  it("consegna un DOCX con il nome della commessa e non salva il POS", async () => {
    salva.mockResolvedValue(true);
    render(<EsportaWordPos dati={esempioPdfPos()} />);
    fireEvent.click(screen.getByRole("button", { name: "Scarica bozza Word" }));
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    const [blob, nome] = salva.mock.calls[0];
    expect(blob.type).toBe("application/vnd.openxmlformats-officedocument.wordprocessingml.document");
    expect(blob.size).toBeGreaterThan(3000);
    expect(nome).toBe("POS-TEST-POS-2026-bozza.docx");
    await waitFor(() => expect(screen.getByRole("button")).toBeEnabled());
  });
  it("impedisce il doppio tocco durante il salvataggio e consente di riprovare dopo un errore", async () => {
    let reject!: (e: Error) => void;
    salva.mockReturnValueOnce(new Promise((_, no) => { reject = no; })).mockResolvedValue(true);
    render(<EsportaWordPos dati={esempioPdfPos()} />);
    const bottone = screen.getByRole("button");
    fireEvent.click(bottone); fireEvent.click(bottone);
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    expect(bottone).toBeDisabled();
    await act(async () => reject(new Error("Spazio insufficiente")));
    expect(screen.getByRole("alert")).toHaveTextContent("Riprova");
    fireEvent.click(bottone);
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("dopo il cambio documento non riporta gli errori del download precedente", async () => {
    let reject!: (e: Error) => void;
    salva.mockReturnValueOnce(new Promise((_, no) => { reject = no; }));
    const dati = esempioPdfPos();
    const r = render(<EsportaWordPos dati={dati} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(salva).toHaveBeenCalledTimes(1));
    r.rerender(<EsportaWordPos dati={{ ...dati, codiceCommessa: "NUOVA-COMMESSA" }} />);
    await act(async () => reject(new Error("Errore vecchia richiesta")));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("button")).toBeEnabled();
  });
});
