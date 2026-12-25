import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampoDecimale } from "@/components/ui/campo-decimale";
import { numeroScritto } from "@/lib/parseDecimalIT";
import { battiTasti, NUMERI_BATTUTI, riscrivi } from "@/test/helpers/battiTasti";

/**
 * Il campo dei numeri nei preventivatori edili: superfici, misure, quantità, prezzi e costi.
 *
 * Si batte un tasto alla volta. Fino al 22/12/2026 il testo restava, ma il numero si leggeva con
 * `Number(testo.replace(",", "."))`: «1.020» valeva 1,02 e «1.020,5» spariva uscendo dal campo.
 */

afterEach(cleanup);

type Commit = (valore: number | null, illeggibile: boolean) => void;

/** Chi usa il campo tiene il numero; `traduci` è quello che ne fa (un minimo, il vuoto che diventa zero…). */
function Prova({ iniziale = null, onCommit = () => {}, traduci = (n) => n }: {
  iniziale?: number | null; onCommit?: Commit; traduci?: (n: number | null) => number | null;
}) {
  const [valore, setValore] = useState(iniziale);
  return (
    <>
      <CampoDecimale aria-label="Misura" value={valore}
        onCommit={(n: number | null, illeggibile: boolean) => { setValore(traduci(n)); onCommit(n, illeggibile); }} />
      <button type="button" onClick={() => setValore(36)}>Usa come quantità</button>
    </>
  );
}
const campo = () => screen.getByLabelText("Misura") as HTMLInputElement;

/**
 * Chi tiene solo il numero (la griglia del listino, le righe di un'analisi) segna con `NaN` quello che non
 * si legge: così basta guardare i numeri per sapere se si può salvare.
 */
function ProvaConNaN({ iniziale = null, onCommit = () => {} }: { iniziale?: number | null; onCommit?: (n: number | null) => void }) {
  const [valore, setValore] = useState(iniziale);
  const [montato, setMontato] = useState(true);
  return (
    <>
      {montato && (
        <CampoDecimale aria-label="Misura" value={valore} leggi={numeroScritto}
          onCommit={(n, illeggibile) => { const scritto = illeggibile ? Number.NaN : n; setValore(scritto); onCommit(scritto); }} />
      )}
      <button type="button" disabled={Number.isNaN(valore)}>Salva</button>
      <button type="button" onClick={() => setValore(null)}>Svuota</button>
      <button type="button" onClick={() => setMontato((m) => !m)}>Cambia scheda</button>
    </>
  );
}

describe("CampoDecimale", () => {
  it.each([...NUMERI_BATTUTI, ["12.5", 12.5], ["1.234.567", 1234567]] as Array<[string, number]>)(
    "battendo «%s» si vede quello che si scrive e si legge %d", (scritto, letto) => {
      const onCommit = vi.fn<Commit>();
      render(<Prova onCommit={onCommit} />);
      battiTasti(campo(), scritto);
      expect(campo()).toHaveValue(scritto);
      expect(onCommit).toHaveBeenLastCalledWith(letto, false);
      // Uscendo si vede il numero com'è stato capito: chi voleva 1,02 se ne accorge subito.
      fireEvent.blur(campo());
      expect(campo()).toHaveValue(String(letto).replace(".", ","));
      expect(screen.queryByRole("alert")).toBeNull();
    });

  it("un valore già salvato con tre decimali si ritocca senza cambiare grandezza", () => {
    const onCommit = vi.fn<Commit>();
    render(<Prova iniziale={1.025} onCommit={onCommit} />);
    expect(campo()).toHaveValue("1,025");
    fireEvent.change(campo(), { target: { value: campo().value.slice(0, -1) } });
    battiTasti(campo(), "5");
    expect(onCommit).toHaveBeenLastCalledWith(1.025, false);
  });

  it("un testo che non si legge resta nel campo col motivo, anche uscendo, e non diventa un numero", () => {
    const onCommit = vi.fn<Commit>();
    render(<Prova onCommit={onCommit} />);
    battiTasti(campo(), "12,5x");
    fireEvent.blur(campo());
    expect(campo()).toHaveValue("12,5x");
    expect(campo()).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");
    expect(campo()).toHaveAccessibleDescription("Numero non valido");
    expect(onCommit).toHaveBeenLastCalledWith(null, true);

    fireEvent.change(campo(), { target: { value: "12,5" } });
    expect(onCommit).toHaveBeenLastCalledWith(12.5, false);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(campo()).not.toHaveAttribute("aria-invalid");
  });

  it("il campo vuoto comunica null, non 0", () => {
    const onCommit = vi.fn<Commit>();
    render(<Prova iniziale={5} onCommit={onCommit} />);
    fireEvent.change(campo(), { target: { value: "" } });
    expect(onCommit).toHaveBeenLastCalledWith(null, false);
    expect(campo()).toHaveValue("");
  });

  it("dove il vuoto vale zero, svuotare per riscrivere non infila uno 0 davanti", () => {
    const onCommit = vi.fn<Commit>();
    render(<Prova iniziale={5} onCommit={onCommit} traduci={(n) => n ?? 0} />);
    riscrivi(campo(), "8");
    expect(campo()).toHaveValue("8");
    fireEvent.change(campo(), { target: { value: "" } });
    fireEvent.blur(campo());
    expect(campo()).toHaveValue("0");
  });

  it("un negativo si scrive senza errori: nei computi è una detrazione", () => {
    const onCommit = vi.fn<Commit>();
    render(<Prova onCommit={onCommit} />);
    battiTasti(campo(), "-");
    expect(screen.queryByRole("alert")).toBeNull();
    battiTasti(campo(), "1.200,5");
    expect(onCommit).toHaveBeenLastCalledWith(-1200.5, false);
    expect(onCommit.mock.calls.every(([, illeggibile]) => !illeggibile)).toBe(true);
  });

  it("se il valore cambia da fuori mentre si scrive, vince il valore", () => {
    render(<Prova />);
    battiTasti(campo(), "12,5x");
    fireEvent.click(screen.getByRole("button", { name: "Usa come quantità" }));
    expect(campo()).toHaveValue("36");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("un massimo applicato da chi usa il campo si vede subito", () => {
    render(<Prova traduci={(n) => Math.min(80, n ?? 0)} />);
    battiTasti(campo(), "95");
    expect(campo()).toHaveValue("80");
  });

  it("dove il campo parte da 0, «1.250» battuto dopo lo zero vale 1250", () => {
    const onCommit = vi.fn<Commit>();
    render(<Prova iniziale={0} onCommit={onCommit} />);
    battiTasti(campo(), "1.250");
    expect(onCommit).toHaveBeenLastCalledWith(1250, false);
    fireEvent.blur(campo());
    expect(campo()).toHaveValue("1250");
  });
});

describe("CampoDecimale, dove il numero illeggibile è NaN", () => {
  const salva = () => screen.getByRole("button", { name: "Salva" });

  it("il testo resta nel campo col motivo, anche uscendo, e chi salva lo vede dal numero", () => {
    render(<ProvaConNaN iniziale={12} />);
    riscrivi(campo(), "12o");
    fireEvent.blur(campo());
    expect(campo()).toHaveValue("12o");
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");
    expect(salva()).toBeDisabled();

    riscrivi(campo(), "12,5");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(salva()).toBeEnabled();
  });

  it("svuotando il valore da fuori sparisce anche il testo che non si leggeva", () => {
    render(<ProvaConNaN />);
    battiTasti(campo(), "12o");
    fireEvent.click(screen.getByRole("button", { name: "Svuota" }));
    expect(campo()).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(salva()).toBeEnabled();
  });

  it("tornando alla scheda il testo non c'è più, ma il campo dice ancora che lì manca un numero", () => {
    render(<ProvaConNaN />);
    battiTasti(campo(), "12o");
    fireEvent.click(screen.getByRole("button", { name: "Cambia scheda" }));
    fireEvent.click(screen.getByRole("button", { name: "Cambia scheda" }));
    expect(campo()).toHaveValue("");
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");
    expect(salva()).toBeDisabled();
    battiTasti(campo(), "7");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(salva()).toBeEnabled();
  });

  it("con un lettore senza segno un negativo non è un prezzo", () => {
    const onCommit = vi.fn();
    render(<ProvaConNaN onCommit={onCommit} />);
    battiTasti(campo(), "-5");
    expect(onCommit).toHaveBeenLastCalledWith(Number.NaN);
    expect(screen.getByRole("alert")).toHaveTextContent("Numero non valido");
  });
});

describe("decimaliMinimi: un prezzo a riposo si legge coi centesimi", () => {
  it("mostra 18,30 senza toccare il numero, e mentre si scrive lascia il testo com'è", () => {
    const onCommit = vi.fn();
    const { rerender } = render(<CampoDecimale aria-label="Prezzo" decimaliMinimi={2} value={18.3} onCommit={onCommit} />);
    const campo = screen.getByLabelText("Prezzo");
    expect(campo).toHaveValue("18,30");
    fireEvent.change(campo, { target: { value: "7,5" } });
    expect(onCommit).toHaveBeenLastCalledWith(7.5, false);
    expect(campo).toHaveValue("7,5");
    rerender(<CampoDecimale aria-label="Prezzo" decimaliMinimi={2} value={7.5} onCommit={onCommit} />);
    expect(campo).toHaveValue("7,5");
    fireEvent.blur(campo);
    expect(campo).toHaveValue("7,50");
    rerender(<CampoDecimale aria-label="Prezzo" decimaliMinimi={2} value={1.2345} onCommit={onCommit} />);
    expect(campo).toHaveValue("1,2345");
    rerender(<CampoDecimale aria-label="Prezzo" decimaliMinimi={2} value={null} onCommit={onCommit} />);
    expect(campo).toHaveValue("");
  });
});
