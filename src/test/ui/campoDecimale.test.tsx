import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CampoDecimale } from "@/components/ui/campo-decimale";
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
});
