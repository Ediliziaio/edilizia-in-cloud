import { useState } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RenderInquadratura3D, { type InquadraturaRender3D } from "@/components/planimetrie/tred/RenderInquadratura3D";

const motore = vi.hoisted(() => ({ render: vi.fn(), anteprima: vi.fn() }));
vi.mock("@/hooks/useEffectiveCompanyId", () => ({ useEffectiveCompanyId: () => "azienda-test" }));
vi.mock("@/lib/planimetrie/renderFotorealisticoLocale", () => ({
  renderFotorealisticoLocale: motore.render, descrizioneMotoreFotorealistico: () => "Path tracing nel browser",
}));
vi.mock("@/components/planimetrie/tred/fotogramma", () => ({ catturaVistaProgetto: motore.anteprima, descriviFotogramma: vi.fn() }));

type Lavoro = { signal: AbortSignal; avanza: (f: number) => void; completa: (blob: Blob) => void };
let lavori: Lavoro[];
const dati = {
  scena: { mesh: [], materiali: {}, limiti: { min: [0, 0, 0], max: [6, 3, 5] } },
  pianta: { locali: [], elementi: [] }, vista: "fatto", telecamera: { posizione: [1, 1.6, 1], guarda: [3, 1, 3], fov: 60 },
  proporzioni: 1.5, aspetto: { luce: "giorno", ora: 13, realistico: false }, ambiente: "interni", esterno: false,
  nome: "Soggiorno", piano: "Piano terra", pianoId: "pt", archivio: { planimetriaId: "interno-6", ambito: "fatto", versione: 1 },
} as InquadraturaRender3D;
beforeEach(() => {
  lavori = []; vi.clearAllMocks();
  motore.anteprima.mockResolvedValue(new Blob(["anteprima"], { type: "image/png" }));
  motore.render.mockImplementation((_scena, _vista, signal, _campioni, opzioni) => new Promise<Blob>(completa => {
    lavori.push({ signal, avanza: opzioni.onAvanzamento, completa });
  }));
  vi.stubGlobal("URL", class extends URL { static createObjectURL = vi.fn(() => "blob:render-test"); static revokeObjectURL = vi.fn(); });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("avanzamento del render dalla vista3D", () => {
  it("mostra il progresso effettivo e Annulla chiude la finestra e interrompe il lavoro senza pubblicare il risultato tardivo", async () => {
    const chiudi = vi.fn();
    function Prova() {
      const [aperta, setAperta] = useState(true);
      return aperta ? <RenderInquadratura3D data={dati} onChiudi={() => { chiudi(); setAperta(false); }} /> : null;
    }
    render(<MemoryRouter><Prova /></MemoryRouter>);
    await waitFor(() => expect(lavori).toHaveLength(1));
    act(() => lavori[0].avanza(.372));
    expect(screen.getByRole("progressbar", { name: "Avanzamento" })).toHaveAttribute("value", "37");
    expect(screen.getByText("37%")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(chiudi).toHaveBeenCalledOnce(); expect(lavori[0].signal.aborted).toBe(true);
    await act(async () => { lavori[0].avanza(1); lavori[0].completa(new Blob(["tardivo"])); });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Scarica render/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Includi nel PDF" })).not.toBeInTheDocument();
  });

  it("un'altra inquadratura riparte senza progresso vecchio e soltanto il risultato attuale abilita download ePDF", async () => {
    const chiudi = vi.fn();
    const { rerender } = render(<MemoryRouter><RenderInquadratura3D data={dati} onChiudi={chiudi} /></MemoryRouter>);
    await waitFor(() => expect(lavori).toHaveLength(1)); act(() => lavori[0].avanza(.78));
    expect(screen.getByRole("progressbar")).toHaveAttribute("value", "78");
    rerender(<MemoryRouter><RenderInquadratura3D data={{ ...dati, nome: "Cucina" }} onChiudi={chiudi} /></MemoryRouter>);
    await waitFor(() => expect(lavori).toHaveLength(2));
    expect(lavori[0].signal.aborted).toBe(true); expect(screen.getByRole("progressbar")).not.toHaveAttribute("value");
    await act(async () => { lavori[0].avanza(1); lavori[0].completa(new Blob(["vecchio"])); });
    expect(screen.queryByRole("link", { name: /Scarica render/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Includi nel PDF" })).not.toBeInTheDocument();
    act(() => lavori[1].avanza(.46)); expect(screen.getByText("46%")).toBeInTheDocument();
    await act(async () => { lavori[1].completa(new Blob(["attuale"], { type: "image/png" })); });
    expect(screen.getByRole("link", { name: "Scarica render Cucina" })).toHaveAttribute("download", expect.stringMatching(/-render\.png$/));
    expect(screen.getByRole("button", { name: "Includi nel PDF" })).toBeEnabled();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument(); expect(chiudi).not.toHaveBeenCalled();
  });
});
