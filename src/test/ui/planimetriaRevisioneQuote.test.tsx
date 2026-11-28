import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AnalisiTavolaImportata } from "@/components/planimetrie/AnalisiTavolaImportata";
import type { LetturaTavolaTecnica } from "@/lib/planimetrie/analisiTavola";
import { MASSIMO_QUOTE_OCR } from "../../../shared/planimetrie/quoteOcr";
import { RevisioneQuotaTavola } from "@/components/planimetrie/RevisioneQuotaTavola";
import { posizionaQuoteOcr } from "@/lib/planimetrie/quoteApertureTavola";

const tavola = { src: "/pianta.jpg", larghezza: 1165, altezza: 1648 };
afterEach(cleanup);

describe("revisione delle quote sul foglio", () => {
  it("aggiunge la porta interna scelta sul JPG e la riporta sull'immagine quadrata inviata", () => {
    const salva = vi.fn();
    render(<RevisioneQuotaTavola {...tavola} onSalva={salva} />);
    fireEvent.click(screen.getByRole("button", { name: "Aggiungi quota" }));
    const conferma = screen.getByRole("button", { name: "Conferma quota" });
    expect(conferma).toBeDisabled();
    const posizione = screen.getByRole("button", { name: "Posizione della quota sulla tavola" });
    vi.spyOn(posizione, "getBoundingClientRect").mockReturnValue(new DOMRect(10, 20, 582.5, 824));
    fireEvent.click(posizione, { detail: 1, clientX: 10 + 713 / 2, clientY: 20 + 1181 / 2 });
    expect(screen.getByRole("img", { name: "Dettaglio ingrandito della scritta" })).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Larghezza (cm)"), { target: { value: "80" } });
    fireEvent.change(screen.getByLabelText("Altezza (cm)"), { target: { value: "1000" } });
    expect(conferma).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Altezza (cm)"), { target: { value: "210" } });
    fireEvent.click(conferma);
    expect(salva).toHaveBeenCalledTimes(1);
    const foglio = { x: 0, y: 0, larghezza: 1165, altezza: 1648 };
    expect(posizionaQuoteOcr([salva.mock.calls[0][0]], { larghezza: 1165, altezza: 1648, foglio },
      { larghezza: 1648, altezza: 1648, foglio: { ...foglio, x: 241 } })).toEqual([{ cm: "80/210", x: 579, y: 717 }]);
  });

  it.each([33, 100, MASSIMO_QUOTE_OCR, MASSIMO_QUOTE_OCR + 1])("con %i letture limita le nuove, segnala le escluse e permette di correggere", (n) => {
    const quoteVani = Array.from({ length: n }, (_, i) => ({
      testo: "80/210", zona: { x: i / (n + 1), y: 0.5, larghezza: 0.01, altezza: 0.01 },
    }));
    const lettura = { tavola: { tipo: "architettonica" }, righe: [], etichetteLette: true, quoteVani } as unknown as LetturaTavolaTecnica;
    render(<AnalisiTavolaImportata lettura={lettura} ritaglioApplicato={false} puoRitagliare={false} evidenza={quoteVani[4].zona}
      onEvidenza={vi.fn()} onRitaglia={vi.fn()} onOriginale={vi.fn()} revisione={{ ...tavola, onSalva: vi.fn() }} />);
    expect(screen.getAllByRole("button", { name: "80/210 cm" })).toHaveLength(24);
    const avanti = screen.getByRole("button", { name: "Successiva" });
    while (!(avanti as HTMLButtonElement).disabled) fireEvent.click(avanti);
    expect(screen.queryAllByText("Solo tavola")).toHaveLength(Math.max(0, n - MASSIMO_QUOTE_OCR));
    expect(!!screen.queryByText(`Limite di ${MASSIMO_QUOTE_OCR} quote raggiunto.`)).toBe(n >= MASSIMO_QUOTE_OCR);
    expect(!!screen.queryByRole("button", { name: "Aggiungi quota" })).toBe(n < MASSIMO_QUOTE_OCR);
    expect(screen.getByRole("button", { name: "Correggi quota" })).toBeEnabled();
  });

  it("precompila la lettura selezionata, annulla la bozza e consente la correzione da tastiera", () => {
    const salva = vi.fn();
    const quota = { testo: "210/80", zona: { x: 0.48, y: 0.6, larghezza: 0.04, altezza: 0.02 } };
    render(<RevisioneQuotaTavola {...tavola} quota={quota} onSalva={salva} />);
    const apri = screen.getByRole("button", { name: "Correggi quota" });
    fireEvent.click(apri);
    const cambia = (nome: string, value: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value } });
    cambia("Larghezza (cm)", "80");
    fireEvent.click(screen.getByRole("button", { name: "Reimposta" }));
    expect(screen.getByLabelText("Larghezza (cm)")).toHaveValue(210);
    cambia("Larghezza (cm)", "80");
    fireEvent.click(screen.getByRole("button", { name: "Annulla" }));
    expect(salva).not.toHaveBeenCalled();
    fireEvent.click(apri);
    expect(screen.getByLabelText("Larghezza (cm)")).toHaveValue(210);
    cambia("Larghezza (cm)", "80");
    cambia("Altezza (cm)", "210");
    fireEvent.keyDown(screen.getByRole("button", { name: "Posizione della quota sulla tavola" }), { key: "ArrowRight" });
    fireEvent.click(screen.getByRole("button", { name: "Conferma quota" }));
    const q = salva.mock.calls[0][0];
    expect(q.testo).toBe("80/210");
    expect(q.zona.x + q.zona.larghezza / 2).toBeCloseTo(0.503, 6);
  });
});
